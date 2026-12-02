# Database Architecture

## Overview
Production-grade PostgreSQL database for a multi-tenant, cloud-based POS, billing, inventory, and double-entry accounting system.

## Design Philosophy
- **Company‑Based Isolation**: `company_id` on all business tables.
- **UUID Primary Keys**: Global uniqueness via `uuid-ossp`.
- **Financial Precision**: `NUMERIC(19,4)` for all monetary data.
- **Atomic Posting**: All financial posting happens in PostgreSQL transactions.
- **Audit Trails**: Granular `audit_logs` for every entity action.

## Multi-Tenancy Model
- **Table‑Level Isolation**: Every business table contains `company_id`.
- **Access Control**: `user_companies` join table enforces role/permission separation per tenant.
- **Aggregate Safeguards**: Unique constraints use `company_id` (e.g., `vouchers`).
- **Application Layer**: All queries read `WHERE company_id = ?` for strict data separation.

## System Modules
1. **Authentication & Users** – Sessions, passwords, login history.
2. **Company Management** – Companies, financial years, user members, roles, permissions.
3. **Company Setup** – Voucher types, approval workflows, settings.
4. **Warehouses** – Locations, access, references.
5. **Party Master** – Customers, suppliers, addresses, contacts.
6. **Item Master** – Products, services, units, tax groups, pricing.
7. **Accounting Masters** – Chart of Accounts, ledgers (bank/cash), payment modes.
8. **Vouchers** – Sales, Purchase, Receipt, Payment, Journal, Contra, Stock operations.
9. **Inventory** – Stock ledger, balances, transfers, adjustments, counting, loss/damage.
10. **Double‑Entry Accounting** – Journal entries, debits/credits, GL retrieval.
11. **Payment & Receipt** – Allocation, advances, outstanding reconciliation.
12. **Approval Workflow** – Step‑based approvals per voucher type.
13. **Expense Management** – Categories, vouchers.
14. **Reversal & Audit** – Voucher reversal, system events.
15. **Notifications** – Alerts for approvals, low stock, system events.

## Transactional Posting
Voucher posting (the core business transaction) runs in a single PostgreSQL transaction:
1. Lock target rows (`SELECT FOR UPDATE` on `journal_entries`, `stock_balances`, etc.).
2. Insert voucher lines and taxes.
3. Generate `journal_entries` (optional for inventory-only vouchers).
4. Insert `journal_entries` with ledger entries.
5. Insert `stock_ledger` and update `stock_balances` for inventory items.
6. Log to `audit_logs`.

If any step fails, the whole batch rolls back – no inconsistent state is possible.

## Bootstrap & Initialization
Company creation runs within one transaction:
1. Insert `companies`.
2. Create default `roles` and `permissions` (if not system-managed).
3. Create `financial_years` default FY.
4. Create `company_settings`.
5. Create `default_warehouse`.
6. Create system `bank_ledgers` and `cash_ledgers`.
7. Link creator to company via `user_companies`.