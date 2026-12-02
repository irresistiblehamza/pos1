# Entity Relationships

## Core Relationships

```
users (1)
  └── user_companies (N)
        └── roles (1)

users (1)
  └── user_sessions (N)

parties (1)
  └── party_addresses (N)
  └── party_contacts (N)
  └── voucher (Lines) (1)

companies (1)
  └── financial_years (N)
  └── warehouses (N)
  └── parties (N)
  └── account_groups (1)
  └── ledgers (N)
  └── voucher_types (N)
  └── vouchers (N)

item_groups (1)
  └── items (N)

items (1)
  └── voucher_lines (N)
  └── stock_ledger (N)
  └── stock_balances (1)

warehouse (1)
  └── stock_ledger (N)
  └── stock_balances (N)
  └── stock_transfers (1)
  └── stock_adjustments (1)
  └── stock_counting (1)

voucher_types (1)
  └── vouchers (N)

vouchers (1)
  └── voucher_lines (N)
  └── voucher_taxes (N)
  └── voucher_charges (N)
  └── journal_entries (N)
  └── stock_ledger (N)
  └── payment (N)
  └── receipt (N)
  └── approval_requests (1)
  └── voucher_reversals (1)

payment_modes (1)
  └── payments (N)
  └── receipts (N)

bank_accounts (1)
  └── payments (N)
  └── receipts (N)

receipt_allocations (M)
  └── voucher (allocations)

approval_workflows (1)
  └── approval_requests (N)
  └── approval_steps (N)