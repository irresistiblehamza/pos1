# Database Tables

## Table Count: 68 tables

| # | Module | Table | Purpose |
|---|--------|-------|---------|
| A| Authentication & Users | users | Core identity and credentials |
| A| Authentication & Users | user_sessions | Active session tracking |
| A| Authentication & Users | password_reset_tokens | Forgot password workflow |
| A| Authentication & Users | login_history | Security audit trail |
| B| Company Management | companies | Company master records |
| B| Company Management | financial_years | Company-specific fiscal periods |
| B| Company Management | user_companies | User-company membership and roles |
| B| Company Management | company_settings | Company preferences and flags |
| B| Company Management | roles | System/company roles |
| B| Company Management | permissions | Granular permission definitions |
| B| Company Management | role_permissions | Role-permission mappings |
| C| Warehouses | warehouses | Inventory storage locations |
| D| Party Master | party_groups | Party categorization |
| D| Party Master | parties | Customers and suppliers |
| D| Party Master | party_addresses | Multiple addresses per party |
| D| Party Master | party_contacts | Party contact details |
| E| Item Master | item_groups | Item category hierarchy |
| E| Item Master | units | Measurement units |
| E| Item Master | unit_conversions | Unit conversion ratios |
| E| Item Master | tax_rates | Tax definitions and percentages |
| E| Item Master | tax_groups | Tax category groupings |
| E| Item Master | tax_group_rates | Tax group-item associations |
| E| Item Master | brands | Product manufacturer data |
| E| Item Master | items | Product catalog |
| E| Item Master | item_price_lists | Pricing categories |
| E| Item Master | item_prices | Price list entries |
| F| Accounting Masters | account_groups | Chart of accounts hierarchy |
| F| Accounting Masters | ledgers | Actual financial accounts |
| F| Accounting Masters | bank_accounts | Bank account assignments |
| F| Accounting Masters | payment_modes | Payment type configurations |
| H-N| Transactions | vouchers | Transaction headers |
| H-N| Transactions | voucher_lines | Transaction line items |
| H-N| Transactions | voucher_taxes | Tax calculations per voucher |
| H-N| Transactions | voucher_charges | Additional charges/deductions |
| M| Accounting | journal_entries | Double-entry accounting records |
| N| Payment & Receipt | payments | Payment vouchers |
| N| Payment & Receipt | payment_allocations | Payment invoice allocations |
| N| Payment & Receipt | receipts | Receipt vouchers |
| N| Payment & Receipt | receipt_allocations | Receipt invoice allocations |
| L| Inventory | stock_ledger | Auditable stock movements |
| L| Inventory | stock_balances | Current stock snapshots |
| L| Inventory | stock_transfers | Inter-warehouse transfers |
| L| Inventory | stock_transfer_lines | Transfer item details |
| L| Inventory | stock_adjustments | Manual stock adjustments |
| L| Inventory | stock_adjustment_lines | Adjustment line items |
| L| Inventory | stock_counting | Physical count records |
| L| Inventory | stock_counting_lines | Counted quantity entries |
| O| Approval | approval_workflows | Approval routing per voucher type |
| O| Approval | approval_steps | Approval sequence steps |
| O| Approval | approval_requests | Approval request status |
| O| Approval | approval_actions | Approval decisions per step |
| P| Expense | expense_categories | Expense category hierarchy |
| P| Expense | expense_vouchers | Expense transaction headers |
| Q| Reversal & Audit | voucher_reversals | Voucher reversal records |
| S| Audit | audit_logs | Entity-level change logs |
| S| Audit | system_events | System-level events |
| T| Notifications | notifications | User alerts and reminders |

Indexes: 64 (core performance indexes only, plus PKs and FKs are automatically created)
Constraints: 180+ (PK, FK, UNIQUE, CHECK constraints)
Triggers: 11 (updated_at automations)