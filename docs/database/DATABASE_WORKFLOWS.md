# Business Workflows

## 1. User Authentication & Company Selection

1. User submits credentials to `/login`.
2. System verifies credentials against `users` table.
3. Session; `user_sessions` record created with UTC expiry.
4. On success, fetch `user_companies` for logged-in user.
5. If user lacks assigned companies, prompt: "No companies assigned. Please ask administrator for access."
6. Display company list; allow Financial Year selection (if applicable).

## 2. Company Creation (Atomic)

```
BEGIN TRANSACTION;

-- Step 1: Create Company
INSERT INTO companies (name, legal_name, gstin, ...);

-- Step 2: Create Default Financial Year
INSERT INTO financial_years (company_id, name, start_date, end_date, is_default)
  VALUES (curr_id, '2025-2026', '2025-04-01', '2026-03-31', TRUE);

-- Step 3: Create Company Settings
INSERT INTO company_settings (company_id, allow_negative_stock, default_warehouse_id, ...)
  VALUES (curr_id, FALSE, default_wh_id, ...);

-- Step 4: Create Default Warehouse
INSERT INTO warehouses (company_id, code, name, is_default) VALUES (curr_id, 'WH01', 'Main Warehouse', TRUE);

-- Step 5: Create System Ledgers (Bank, Cash, Sales, Purchases)
INSERT INTO ledgers (company_id, group_id, name, is_system, is_cash/Bank) VALUES (...);
INSERT INTO bank_accounts (company_id, ledger_id, bank_name, account_number) VALUES (...);

-- Step 6: Create Role & Permission Records
INSERT INTO roles (company_id, name) VALUES (curr_id, 'ADMIN'), (curr_id, 'USER');
INSERT INTO permissions (code, name...) VALUES (...);

-- Step 7: Link Creator as Admin
INSERT INTO user_companies (user_id, company_id, role_id, is_default)
  VALUES (creator_id, company_id, admin_role_id, TRUE);

COMMIT TRANSACTION;

-- If any step fails, rollback prevents partial company creation.
```

## 3. Voucher Creation (Draft)

1. User creates voucher via UI (`vouchers.status = 'DRAFT'`).
2. `vouchers` row inserted with owner (`created_by`).
3. `voucher_lines`, `voucher_taxes`, `voucher_charges` rows inserted.
4. No journal entries created yet.
5. No stock ledger created yet.
6. User can edit/delete until choice.

## 4. Voucher Approval & Posting

**Approval flow (if enabled for voucher type):**

1. User submits voucher for approval → `approval_requests` record created.
2. Next approver receives notification (`notifications`).
3. Approver views voucher, takes action (`APPROVE` or `REJECT`).
4. If REJECTED, voucher status set to `REJECTED`, posting blocked.
5. If APPROVED, voucher status set to `PENDING_APPROVAL`.
6. When current step clears, `approval_requests.completed` set (`APPROVED`).

**Posting flow (triggered via API, not auto):**

```
BEGIN TRANSACTION;

-- 1. Lock required rows
SELECT ledger_id FROM ledger_id_positioning WHERE ... FOR UPDATE;
SELECT * FROM stock_balances WHERE ... FOR UPDATE;
SELECT * FROM document_sequences WHERE ... FOR UPDATE;

-- 2. Lock voucher itself
SELECT * FROM vouchers WHERE id = ? FOR UPDATE;

-- 3. Raise voucher against document sequence
UPDATE document_sequences SET current_number = current_number + 1
  WHERE company_id = ? AND voucher_type_id = ? RETURNING current_number;
SET voucher_number = prefix || current_number || suffix;

-- 4. Insert voucher lines & taxes
INSERT INTO voucher_lines (voucher_id, line_number, item_id, quantity, rate, ...);
INSERT INTO voucher_taxes (voucher_id, tax_rate_id, taxable_amount, tax_amount);

-- 5. Validate voucher totals
IF SUM(voucher_lines.amount) + SUM(voucher_lines.taxes) != voucher.total_amount
    THEN RAISE EXCEPTION 'Voucher totals mismatch';

-- 6. Insert Journal Entries (Double-Entry)
INSERT INTO journal_entries (voucher_id, ledger_id, debit, credit, ...);

-- 7. Validate debit vs credit
IF SUM(journal_entries.debit) != SUM(journal_entries.credit)
    THEN RAISE EXCEPTION 'Journal not balanced';

-- 8. Insert Stock Ledger & Update Balances (if items have inventory)
INSERT INTO stock_ledger (company_id, voucher_id, item_id, warehouse_id,
                          direction, quantity, rate, valuation_rate, running_balance)
  SELECT ...;
UPDATE stock_balances SET quantity = quantity - ?, valuation_rate = ...
  WHERE item_id = ? AND warehouse_id = ?;

-- 9. Log audit entries
INSERT INTO audit_logs (entity_type, entity_id, action, old_values, new_values, ...);

COMMIT TRANSACTION;

-- Voucher now has status = 'POSTED'; created_by can no longer modify.
```

Checks remaining as application logic:
- Creator cannot approve their own voucher (checked in UI or API).
- Ledger/dedicated accounts if voucher affects accounts (`affects_accounts`).
- `voucher_lines.tax_amount` aggregates to `vouchers.tax_amount`.
- `voucher_lines.discount_amount` aggregates to `vouchers.discount_amount`.

## 5. Voucher Reversal / Cancellation

1. User requests reversal (`status = CANCELLED`).
2. System creates reverting voucher(s) with same type but opposite direction (e.g., Sales return).
3. Posting reversed entries mimics orphaned entries.
4. All values in `journal_entries` negated.
5. `stock_ledger` entries reversed (`direction`, `quantity`, `running_balance`).

## 6. Payment & Receipt Allocation

**Payment to multiple invoices:**

1. Create payment voucher with `party_id`, `payment_mode_id`, `amount`.
2. Insert `payments` row with `party_id`.
3. User selects invoices to allocate (max 10 per message).
4. For each invoice, insert `payment_allocations` (`payment_id`, `against_voucher_id`, `allocated_amount`).
5. Update backing `vouchers` totals (application logic: optional, can be derived later).
6. System may auto-allocate FIFO for all due invoices.

**Receipt to multiple invoices:**

Same pattern as payments using `receipts` and `receipt_allocations`.

## 7. Inventory Transfers

1. User creates stock transfer voucher.
2. Insert `stock_transfers` with FY, from/to WH IDs.
3. Insert `stock_transfer_lines` with `item_id`, `quantity`, `batch/serial`.

When POSTED (transfer_in part only at receipt time):
- Insert `stock_ledger` for inbound checkout direction.
- Insert `stock_ledger` for outbound promo (from_from_warehouse, direction: OUT).
- Update `stock_balances` on both warehouses.

## 8. Stock Adjustments

1. User selects warehouse and reason.
2. Create adjustment voucher (`vouchers.status = 'POSTED'`).
3. Insert `stock_adjustments` + `stock_adjustment_lines`.
4. Updates:
   - Insert `stock_ledger` for:
     - Positive difference: direction IN.
     - Negative difference: direction OUT.
   - Update `stock_balances` accordingly.
5. Uses `DAMAGE`/`LOSS` transaction type for negative movements.

## 9. Low Stock Alert

Not directly in DB; `items.reorder_level` acts as a flag. UI reads `WHERE quantity <= reorder_level` and writes notifications accordingly.

## 10. Reconciliations

- Party ledger:
  - Derive by SUM(`journal_entries` WHERE `party_id` matches associated vouchers).
- Inventory at cost:
  - `stock_balances.valuation_amount` = `quantity * valuation_rate`.
- Payment uncleared:
  - `payments.allocated_amount < payments.amount` indicates partial/uncleared.