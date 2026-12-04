# Database Documentation

**Project:** POS System (pos1)
**Database:** PostgreSQL with Prisma ORM (v7+ with `partialIndexes` preview feature)
**Generated:** 2026-12-04
**Source:** `prisma/schema.prisma`, `prisma/seed.ts`, `prisma/migrations/*.sql`

---

## 1. Database Overview

### 1.1 Database Engine & Version
- **Engine:** PostgreSQL
- **ORM:** Prisma ORM v7+ with `partialIndexes` preview feature enabled
- **UUID Extension:** `uuid-ossp`; `uuid_generate_v4()` supplies defaults for UUID `id` primary keys. Four junction models use composite primary keys without generated UUID IDs (see §5.1).

### 1.2 Core Design Principles
- **Multi-tenant architecture:** Company relations and route-level tenant enforcement are separate concerns. The Prisma schema declares Company relations on many tenant models, but a relation does not prove that every backend query is company-scoped. Delete behavior is relation-specific: many Company relations use CASCADE (including `Role`, `UserCompany`, and `Notification`); optional `AuditLog.company_id` and `SystemEvent.company_id` relations use SET NULL in the baseline SQL. Check each schema relation and migration definition separately; live database behavior is unverified.
- **Company relations not declared directly:** `User`, `Permission`, `UserSession`, `PasswordResetToken`, `LoginHistory`, and `RolePermission` have no direct Company relation. `UserRole` reaches the company through its composite relation to `UserCompany`; `UserCompany` itself has a direct Company relation. Backend route scoping must be verified in route code.
- **Financial year association:** Transaction models use foreign-key relations, not PostgreSQL table partitioning. Delete actions vary by relation: transaction records generally RESTRICT deletion, while `DocumentSequence` uses CASCADE (see §7.1 and the individual Prisma relations).
- **Soft-delete patterns:** `is_active` boolean flags on most master tables; `status` fields on transaction tables
- **Audit trail:** `audit_logs` provides schema fields for audit records, including JSON old/new values. No audit-log create/update calls were found in the inspected backend routes; comprehensive audit coverage is not established.
- **UUID primary keys:** Most tables use UUID (`uuid_generate_v4()`) as primary key; 4 tables use composite primary keys (see §5.1)

### 1.3 Naming Conventions
| Element | Convention | Example |
|---------|------------|---------|
| Tables | snake_case, plural | `voucher_lines`, `stock_balances` |
| Columns | snake_case | `voucher_number`, `created_at` |
| Primary Keys | UUID `id` where defined; some junction models use composite keys | `id UUID DEFAULT uuid_generate_v4()` |
| Foreign Keys | `<table>_id` | `company_id`, `voucher_type_id` |
| Indexes | `idx_<table>_<column(s)>` | `idx_vouchers_company`, `idx_stock_ledger_item` |
| Unique Constraints | `<table>_<columns>_key` | `vouchers_company_id_financial_year_id_voucher_type_id_vouch_key` |

---

## 2. Schema Diagram (Text-Based)

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                              CORE TENANCY                                        │
├─────────────────────────────────────────────────────────────────────────────────┤
│  users ◄──────────► user_companies ◄──────────► companies                       │
│       │                    │                          │                         │
│       │                    ▼                          ▼                         │
│       │             user_roles ◄────────────── roles                         │
│       │                    │                          │                         │
│       │                    ▼                          ▼                         │
│       │             role_permissions ──► permissions                          │
│       │                                                                      │
│       └──────────────────► user_sessions, login_history, password_reset_tokens │
└─────────────────────────────────────────────────────────────────────────────────┘
                                        │
                                        ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                           COMPANY SETTINGS                                       │
├─────────────────────────────────────────────────────────────────────────────────┤
│  company_settings (1:1)                                                         │
│  financial_years (1:N) ──► document_sequences (N:1 financial_year, N:1 voucher_type)  │
│  voucher_types (1:N) ◄──── approval_workflows (1:N) ◄── approval_steps (N:1 role)│
│  warehouses (1:N)                                                               │
└─────────────────────────────────────────────────────────────────────────────────┘
                                        │
         ┌──────────────────────────────┼──────────────────────────────┐
         ▼                              ▼                              ▼
┌────────────────────────┐   ┌────────────────────────┐   ┌────────────────────────┐
│    MASTER DATA         │   │   ACCOUNTING           │   │   INVENTORY            │
├────────────────────────┤   ├────────────────────────┤   ├────────────────────────┤
│ parties ◄─── party_groups │ account_groups (tree)  │   │ items ◄─── item_groups │
│     │                  │     │                         │   │     │                │
│     ├── party_addresses│     ├── ledgers ◄───────────┘   ├── units ◄─── unit_conversions│
│     ├── party_contacts │     │     │                    │     │                │
│     └── price_category_id │     │     │                    ├── brands         │
│                            │     │     │                    ├── tax_groups ◄── tax_rates│
│                            │     │     │                    │       ▲         │
│                            │     │     │                    └───────┼─────────┘
│                            │     │     │                            │
│                            │     │     │                    tax_group_rates (junction)
│                            │     │     │
│                            │     │     ├── payment_modes
│                            │     │     ├── bank_accounts ◄── ledgers (is_bank)
│                            │     │     ├── voucher_charges ◄── ledgers
│                            │     │     └── expense_categories ◄── ledgers
└────────────────────────────┘     └────────────────────────┘   └────────────────────────┘
         │                              │                              │
         │                              │                              │
         ▼                              ▼                              ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                           TRANSACTIONAL LAYER                                    │
├─────────────────────────────────────────────────────────────────────────────────┤
│  vouchers (core) ◄──────────────────────────────────────────────────────────┐  │
│     │                                                                       │  │
│     ├── voucher_lines (item OR ledger)                                      │  │
│     ├── voucher_taxes (tax_rate breakdown)                                  │  │
│     ├── voucher_charges (additional ledger charges)                         │  │
│     ├── journal_entries (double-entry from voucher)                         │  │
│     ├── payments / receipts (cash/bank) ◄──── payment_allocations          │  │
│     │      │                                                                │  │
│     │      └── expense_vouchers (via voucher)                               │  │
│     │                                                                       │  │
│     ├── approval_requests ◄──── approval_workflows                         │  │
│     │      └── approval_actions (per step)                                  │  │
│     │                                                                       │  │
│     └── voucher_reversals (reversal_voucher_id)                             │  │
└─────────────────────────────────────────────────────────────────────────────────┘
         │                              │                              │
         ▼                              ▼                              ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                           INVENTORY OPERATIONS                                   │
├─────────────────────────────────────────────────────────────────────────────────┤
│  stock_ledger ◄──── vouchers (via voucher_id, voucher_line_id)                 │
│     │                                                                           │
│     └──► stock_balances (running aggregate per item/warehouse/batch/expiry)    │
│                                                                                  │
│  stock_transfers ◄──── vouchers                                                │
│     └── stock_transfer_lines (sent/received qty tracking)                      │
│                                                                                  │
│  stock_adjustments ◄──── vouchers                                              │
│     └── stock_adjustment_lines (system vs physical qty)                        │
│                                                                                  │
│  stock_counting ◄──── vouchers                                                 │
│     └── stock_counting_lines (system vs counted qty)                           │
└─────────────────────────────────────────────────────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                           CROSS-CUTTING                                          │
├─────────────────────────────────────────────────────────────────────────────────┤
│  audit_logs (write coverage unverified)   system_events   notifications        │
│  item_price_lists ◄── item_prices ◄── parties (price_category_id)              │
└─────────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Table Catalog (60 Prisma Models Total)

### 3.1 Core Tenancy & Authentication (7 tables)

| Table | Purpose | Key Columns |
|-------|---------|-------------|
| `users` | System users (super_admin + regular) | `id`, `email` (unique), `full_name`, `password_hash`, `is_super_admin`, `is_active` |
| `user_sessions` | JWT/session tracking | `id`, `user_id`, `token_hash`, `expires_at`, `ip_address` |
| `password_reset_tokens` | Password reset flow | `id`, `user_id`, `token_hash`, `expires_at`, `used_at` |
| `login_history` | Audit login attempts | `id`, `user_id`, `success`, `failure_reason`, `ip_address` |
| `companies` | Tenant root entity | `id`, `name`, `legal_name`, `gstin`, `pan`, `currency_code`, `is_active` |
| `company_settings` | Per-tenant configuration (1:1) | `company_id` (unique), `allow_negative_stock`, `auto_create_ledgers`, `voucher_numbering_scheme`, `decimal_precision` |
| `warehouses` | Company warehouses/locations | `id`, `company_id`, `code` (unique per company), `name`, `address`, `is_default`, `is_active` |

### 3.2 Authorization & RBAC (5 tables)

| Table | Purpose | Key Columns |
|-------|---------|-------------|
| `roles` | Company-scoped roles | `id`, `company_id`, `name` (unique per company), `is_system` |
| `permissions` | Global permission catalog | `id`, `code` (unique), `name`, `module`, `description` |
| `role_permissions` | Role↔Permission mapping (M:N) | `role_id`, `permission_id` (PK) |
| `user_companies` | User↔Company assignment | `user_id`, `company_id` (PK), `role_id`, `is_default` |
| `user_roles` | User↔Company↔Role (3-way, M:N) | `user_id`, `company_id`, `role_id` (PK) |

> **Note:** `user_roles` was added via migration `create-user-role-table` to normalize the `role_id` from `user_companies` into a proper many-to-many. The migration backfills existing assignments.

### 3.3 Master Data - Parties (4 tables)

| Table | Purpose | Key Columns |
|-------|---------|-------------|
| `party_groups` | Hierarchical party categorization | `id`, `company_id`, `name`, `parent_id` (self-ref), `nature` (SUNDRY_DEBTORS, SUNDRY_CREDITORS, etc.), `is_system` |
| `parties` | Customer, supplier, employee, and other party records | `id`, `company_id`, `group_id`, `name`, `type` (String; route accepts CUSTOMER, SUPPLIER, BOTH, EMPLOYEE, OTHER), `gstin`, `pan`, `credit_limit`, `opening_balance`, `price_category_id` (FK→item_price_lists) |
| `party_addresses` | Multiple addresses per party | `id`, `party_id`, `address_type` (BILLING, SHIPPING, etc.), `is_default` |
| `party_contacts` | Contact persons per party | `id`, `party_id`, `name`, `designation`, `phone`, `mobile`, `email`, `is_primary` |

### 3.4 Master Data - Items & Inventory (8 tables)

| Table | Purpose | Key Columns |
|-------|---------|-------------|
| `item_groups` | Hierarchical item categorization | `id`, `company_id`, `name`, `parent_id` (self-ref), `is_system` |
| `units` | Units of measure | `id`, `company_id`, `code` (unique per company), `name`, `symbol`, `is_base` |
| `unit_conversions` | Conversion factors between units | `id`, `company_id`, `from_unit_id`, `to_unit_id`, `multiplier` (unique per company/from/to) |
| `tax_rates` | Individual tax rates with HSN/SAC | `id`, `company_id`, `name`, `rate` (decimal), `tax_type` (CGST, SGST, IGST, CESS), `hsn_sac_code`, `effective_from`, `effective_to` |
| `tax_groups` | Composite tax groups | `id`, `company_id`, `name`, `is_active` |
| `tax_group_rates` | Junction: tax_group ↔ tax_rate (M:N) | `tax_group_id`, `tax_rate_id` (PK) |
| `brands` | Brand master | `id`, `company_id`, `name` (unique per company), `is_active` |
| `items` | Core item master | `id`, `company_id`, `group_id`, `unit_id`, `alternate_unit_id`, `tax_group_id`, `brand_id`, `code` (unique per company), `name`, `item_type` (STOCK, NON_STOCK, SERVICE), `is_batch_tracked`, `is_serial_tracked`, `has_expiry`, `reorder_level`, `standard_rate`, `opening_stock` |

> **Migration Note:** `f-normalize-item-types` migration normalized legacy `item_type` values: `PRODUCT`, `RAW_MATERIAL`, `FINISHED_GOOD`, `NULL` → `STOCK`; `SERVICE` unchanged. Default set to `STOCK`.

### 3.5 Master Data - Pricing (2 tables)

| Table | Purpose | Key Columns |
|-------|---------|-------------|
| `item_price_lists` | Price list definitions | `id`, `company_id`, `name`, `price_type` (SALES, PURCHASE), `is_default`, `category_code` (A-Z, unique per company) |
| `item_prices` | Item rates per price list with date effectivity | `id`, `company_id`, `price_list_id`, `item_id`, `rate`, `effective_from`, `effective_to` (unique per price_list/item/effective_from) |

> **Migration Note:** `e-add-price-category-code` added `category_code` CHAR(1) with default 'A' and unique constraint `(company_id, category_code)` on `item_price_lists`. Also added FK from `parties.price_category_id`.
>
> **Constraint Discrepancy:** Migration SQL specifies `ON DELETE SET NULL` for `parties.price_category_id` → `item_price_lists.id`, but `schema.prisma` declares `onDelete: NoAction` (no referential action). The live database constraint is **not verified**.

### 3.6 Accounting - Chart of Accounts (3 tables)

| Table | Purpose | Key Columns |
|-------|---------|-------------|
| `account_groups` | Hierarchical account groups | `id`, `company_id`, `name`, `parent_id` (self-ref), `nature` (ASSET, LIABILITY, INCOME, EXPENSE, EQUITY), `affects_gross_profit`, `is_system`, `sort_order` |
| `ledgers` | Individual ledger accounts | `id`, `company_id`, `group_id`, `name` (unique per company), `alias`, `opening_balance`, `opening_balance_type` (DR/CR), `gstin`, `pan`, `is_bank`, `is_cash`, `is_system`, `is_active` |
| `payment_modes` | Payment method definitions | `id`, `company_id`, `name`, `code` (unique per company), `requires_reference`, `requires_bank_account`, `is_default`, `sort_order` |

### 3.7 Accounting - Banking (1 table)

| Table | Purpose | Key Columns |
|-------|---------|-------------|
| `bank_accounts` | Bank account details linked to bank ledgers | `id`, `company_id`, `ledger_id` (unique), `bank_name`, `branch`, `account_number`, `ifsc_code`, `account_type`, `upi_id`, `is_default` |

### 3.8 Voucher System (Core Transactional) (9 tables)

| Table | Purpose | Key Columns |
|-------|---------|-------------|
| `voucher_types` | Voucher type definitions | `id`, `company_id`, `code` (unique per company), `name`, `category` (SALES, PURCHASE, STOCK, JOURNAL, etc.), `requires_approval`, `affects_stock`, `affects_accounts`, `default_narration` |
| `document_sequences` | Auto-numbering per voucher type per FY | `id`, `company_id`, `financial_year_id`, `voucher_type`, `prefix`, `suffix`, `current_number`, `padding_length`, `reset_yearly` |
| `vouchers` | Core transaction header | `id`, `company_id`, `financial_year_id`, `voucher_type_id`, `voucher_number` (unique per company/FY/type), `date`, `party_id`, `warehouse_id`, `reference_number`, `narration`, `total_amount`, `discount_amount`, `tax_amount`, `rounding_amount`, `status` (DRAFT, POSTED, CANCELLED), `approval_workflow_id`, `current_approval_step`, `created_by`, `approved_by`, `posted_by`, `cancelled_by`, `reversed_voucher_id`, `is_opening_entry` |
| `voucher_lines` | Line items (item OR ledger) | `id`, `voucher_id`, `line_number` (unique per voucher), `item_id`, `ledger_id`, `description`, `quantity`, `unit_id`, `rate`, `discount_percent`, `discount_amount`, `taxable_amount`, `tax_group_id`, `tax_amount`, `amount`, `warehouse_id`, `batch_number`, `expiry_date`, `serial_numbers` (JSONB) |
| `voucher_taxes` | Tax breakdown per voucher | `id`, `voucher_id`, `tax_rate_id`, `taxable_amount`, `tax_amount` |
| `voucher_charges` | Additional charges (freight, packing, etc.) | `id`, `voucher_id`, `ledger_id`, `description`, `amount`, `is_deduction` |
| `journal_entries` | Double-entry GL postings | `id`, `company_id`, `financial_year_id`, `voucher_id`, `ledger_id`, `debit`, `credit`, `entry_date`, `narration`, `is_opening_entry` |
| `approval_workflows` | Approval workflow definitions | `id`, `company_id`, `name`, `voucher_type_id`, `condition_expression`, `is_active` |
| `approval_steps` | Steps within workflow | `id`, `workflow_id`, `step_order` (unique per workflow), `role_id`, `can_skip` |

### 3.9 Payments & Receipts (6 tables)

| Table | Purpose | Key Columns |
|-------|---------|-------------|
| `payments` | Outgoing payments | `id`, `company_id`, `financial_year_id`, `voucher_id`, `payment_mode_id`, `bank_account_id`, `party_id`, `amount`, `reference_number`, `reference_date`, `narration`, `is_advance`, `allocated_amount`, `status` (PENDING, CLEARED, BOUNCED) |
| `payment_allocations` | Payment → voucher allocation | `id`, `payment_id`, `against_voucher_id`, `allocated_amount`, `allocation_date` |
| `receipts` | Incoming receipts | `id`, `company_id`, `financial_year_id`, `voucher_id`, `payment_mode_id`, `bank_account_id`, `party_id`, `amount`, `reference_number`, `reference_date`, `narration`, `is_advance`, `allocated_amount`, `status` |
| `receipt_allocations` | Receipt → voucher allocation | `id`, `receipt_id`, `against_voucher_id`, `allocated_amount`, `allocation_date` |
| `expense_categories` | Expense categorization | `id`, `company_id`, `name`, `parent_id` (self-ref), `ledger_id`, `is_active` |
| `expense_vouchers` | Expense recording via vouchers | `id`, `company_id`, `financial_year_id`, `voucher_id` (unique), `expense_category_id`, `party_id`, `amount`, `tax_amount`, `payment_mode_id`, `bank_account_id`, `reference_number`, `reference_date`, `narration` |

### 3.10 Inventory Operations (8 tables)

| Table | Purpose | Key Columns |
|-------|---------|-------------|
| `stock_ledger` | Stock movement records; route write coverage varies | `id`, `company_id`, `financial_year_id`, `voucher_id`, `voucher_line_id`, `item_id`, `warehouse_id`, `batch_number`, `expiry_date`, `transaction_type` (String; route-generated values in §6.10), `direction` (String), `quantity`, `rate`, `amount`, `running_balance`, `valuation_rate`, `valuation_amount`, `narration` |
| `stock_balances` | Current stock position (aggregate) | `id`, `company_id`, `item_id`, `warehouse_id`, `batch_number`, `expiry_date`, `quantity`, `valuation_rate`, `valuation_amount`, `last_transaction_date` (unique per company/item/warehouse/batch/expiry) |
| `stock_transfers` | Inter-warehouse transfers | `id`, `company_id`, `financial_year_id`, `voucher_id`, `from_warehouse_id`, `to_warehouse_id`, `transfer_date`, `status` (DRAFT, IN_TRANSIT, RECEIVED, CANCELLED) |
| `stock_transfer_lines` | Transfer line details | `id`, `transfer_id`, `item_id`, `quantity`, `batch_number`, `serial_numbers` (JSONB), `sent_quantity`, `received_quantity` |
| `stock_adjustments` | Stock adjustments (write-off, etc.) | `id`, `company_id`, `financial_year_id`, `voucher_id`, `warehouse_id`, `adjustment_date`, `reason`, `created_by` |
| `stock_adjustment_lines` | Adjustment line details | `id`, `adjustment_id`, `item_id`, `batch_number`, `expiry_date`, `system_quantity`, `physical_quantity`, `difference_quantity` (computed), `valuation_rate`, `difference_amount` (computed) |
| `stock_counting` | Physical stock counting | `id`, `company_id`, `financial_year_id`, `warehouse_id`, `counting_date`, `status` (DRAFT, IN_PROGRESS, COMPLETED) |
| `stock_counting_lines` | Counting line details | `id`, `counting_id`, `item_id`, `batch_number`, `expiry_date`, `system_quantity`, `counted_quantity`, `difference_quantity`, `valuation_rate` |

### 3.11 Approval & Audit (6 tables)

| Table | Purpose | Key Columns |
|-------|---------|-------------|
| `approval_requests` | Active approval instances | `id`, `company_id`, `workflow_id`, `voucher_id`, `current_step`, `status` (PENDING, APPROVED, REJECTED), `requested_by`, `requested_at`, `completed_at` |
| `approval_actions` | Individual step actions | `id`, `request_id`, `step_order`, `role_id`, `action_by`, `action` (APPROVE, REJECT, SKIP), `remarks`, `acted_at` (unique per request/step) |
| `voucher_reversals` | Voucher reversal audit | `id`, `company_id`, `original_voucher_id`, `reversal_voucher_id`, `reason`, `reversed_by`, `reversed_at` |
| `audit_logs` | Audit-log storage; backend write coverage unverified | `id`, `company_id`, `user_id`, `entity_type`, `entity_id`, `action` (String), `old_values` (JSONB), `new_values` (JSONB), `ip_address`, `user_agent`, `request_id` |
| `system_events` | System-level events | `id`, `company_id`, `event_type`, `event_data` (JSONB), `severity` (INFO, WARNING, ERROR, CRITICAL) |
| `notifications` | User notifications | `id`, `company_id`, `user_id`, `type`, `title`, `message`, `entity_type`, `entity_id`, `is_read`, `read_at` |

### 3.12 Financial Years (1 table)

| Table | Purpose | Key Columns |
|-------|---------|-------------|
| `financial_years` | Fiscal year definitions | `id`, `company_id`, `name` (unique per company), `start_date`, `end_date`, `is_closed`, `is_default` (partial unique index per company) |

---

## 4. Key Relationships & Cardinalities

### 4.1 Core Tenancy
```
companies (1) ◄──── (N) financial_years
companies (1) ◄──── (1) company_settings
companies (1) ◄──── (N) roles
companies (1) ◄──── (N) voucher_types
companies (1) ◄──── (N) document_sequences
companies (1) ◄──── (N) warehouses
companies (1) ◄──── (N) party_groups
companies (1) ◄──── (N) parties
companies (1) ◄──── (N) item_groups
companies (1) ◄──── (N) units
companies (1) ◄──── (N) unit_conversions
companies (1) ◄──── (N) tax_rates
companies (1) ◄──── (N) tax_groups
companies (1) ◄──── (N) brands
companies (1) ◄──── (N) items
companies (1) ◄──── (N) item_price_lists
companies (1) ◄──── (N) item_prices
companies (1) ◄──── (N) account_groups
companies (1) ◄──── (N) ledgers
companies (1) ◄──── (N) payment_modes
companies (1) ◄──── (N) bank_accounts
companies (1) ◄──── (N) vouchers
companies (1) ◄──── (N) journal_entries
companies (1) ◄──── (N) payments/receipts
companies (1) ◄──── (N) stock_*
companies (1) ◄──── (N) expense_categories
companies (1) ◄──── (N) expense_vouchers
companies (1) ◄──── (N) approval_workflows
companies (1) ◄──── (N) approval_requests
companies (1) ◄──── (N) voucher_reversals
companies (1) ◄──── (N) audit_logs (SET NULL on company delete)
companies (1) ◄──── (N) system_events (SET NULL)
companies (1) ◄──── (N) notifications (CASCADE)
```

### 4.2 User & Authorization
```
users (1) ◄──── (N) user_sessions (CASCADE)
users (1) ◄──── (N) password_reset_tokens (CASCADE)
users (1) ◄──── (N) login_history (CASCADE)
users (1) ◄──── (N) user_companies (CASCADE)
companies (1) -> user_companies (N), direct Company foreign key
roles (1) ◄──── (N) role_permissions (CASCADE)
permissions (1) ◄──── (N) role_permissions (CASCADE)
user_companies (1) ◄──── (N) user_roles (CASCADE)
roles (1) ◄──── (N) user_roles (CASCADE)
roles (1) ◄──── (N) approval_steps (CASCADE)
```

### 4.3 Party Hierarchy
```
party_groups (1) ◄──── (N) party_groups (self-ref, parent_id, NO ACTION)
party_groups (1) ◄──── (N) parties (NO ACTION)
parties (1) ◄──── (N) party_addresses (CASCADE)
parties (1) ◄──── (N) party_contacts (CASCADE)
parties (N) ◄──── (1) item_price_lists (price_category_id, onDelete: NoAction in schema; migration SQL has ON DELETE SET NULL — LIVE BEHAVIOR UNVERIFIED)
```

> **Price Category Details (ItemPriceLists to Parties):**
> - **Schema field:** `category_code` is `CHAR(1)` NOT NULL DEFAULT `A`, unique per company. There is no database CHECK constraint for A-Z.
> - **Route behavior:** Party creation accepts a price-list ID, defaults to the company price list with code `A` when omitted, and checks that a supplied list belongs to the authenticated company. The route does not validate a supplied code against A-Z; the seed creates the intended A-Z lists.
> - **Constraint discrepancy:** Migration `e-add-price-category-code` SQL specifies `ON DELETE SET NULL` for `parties.price_category_id` → `item_price_lists.id`, but `schema.prisma` declares `onDelete: NoAction` (no referential action). The live database constraint is **UNVERIFIED**.

### 4.4 Item Hierarchy
```
item_groups (1) ◄──── (N) item_groups (self-ref, parent_id, NO ACTION)
item_groups (1) ◄──── (N) items (NO ACTION)
units (1) ◄──── (N) items (unit_id, NO ACTION)
units (1) ◄──── (N) items (alternate_unit_id, NO ACTION)
units (1) ◄──── (N) unit_conversions (from_unit_id, CASCADE)
units (1) ◄──── (N) unit_conversions (to_unit_id, CASCADE)
tax_groups (1) ◄──── (N) items (tax_group_id, NO ACTION)
tax_groups (1) ◄──── (N) tax_group_rates (CASCADE)
tax_rates (1) ◄──── (N) tax_group_rates (CASCADE)
brands (1) ◄──── (N) items (brand_id, NO ACTION)
```

### 4.5 Accounting
```
account_groups (1) ◄──── (N) account_groups (self-ref, parent_id, NO ACTION)
account_groups (1) ◄──── (N) ledgers (RESTRICT)
ledgers (1) ◄──── (N) bank_accounts (ledger_id unique, CASCADE)
ledgers (1) ◄──── (N) voucher_lines (NO ACTION)
ledgers (1) ◄──── (N) journal_entries (RESTRICT)
ledgers (1) ◄──── (N) voucher_charges (RESTRICT)
ledgers (1) ◄──── (N) expense_categories (ledger_id, SET NULL)
```

### 4.6 Voucher Flow
```
voucher_types (1) ◄──── (N) vouchers (RESTRICT)
voucher_types (1) ◄──── (N) approval_workflows (CASCADE)
financial_years (1) ◄──── (N) vouchers (RESTRICT)
financial_years (1) ◄──── (N) journal_entries (RESTRICT)
financial_years (1) ◄──── (N) payments/receipts (RESTRICT)
financial_years (1) ◄──── (N) stock_* (RESTRICT)
parties (1) ◄──── (N) vouchers (NO ACTION)
parties (1) ◄──── (N) payments/receipts (NO ACTION)
warehouses (1) ◄──── (N) vouchers (NO ACTION)
warehouses (1) ◄──── (N) stock_ledger (RESTRICT)
warehouses (1) ◄──── (N) stock_transfers (from/to, RESTRICT)
warehouses (1) ◄──── (N) stock_adjustments (RESTRICT)
warehouses (1) ◄──── (N) stock_counting (RESTRICT)

vouchers (1) ◄──── (N) voucher_lines (CASCADE)
vouchers (1) ◄──── (N) voucher_taxes (CASCADE)
vouchers (1) ◄──── (N) voucher_charges (CASCADE)
vouchers (1) ◄──── (N) journal_entries (CASCADE)
vouchers (1) ◄──── (N) payments (CASCADE)
vouchers (1) ◄──── (N) receipts (CASCADE)
vouchers (1) ◄──── (N) expense_vouchers (voucher_id unique, CASCADE)
vouchers (1) ◄──── (N) stock_ledger (CASCADE)
vouchers (1) ◄──── (N) stock_transfers (CASCADE)
vouchers (1) ◄──── (N) stock_adjustments (CASCADE)
vouchers (1) ◄──── (N) approval_requests (CASCADE)
vouchers (1) ◄──── (N) voucher_reversals (original, RESTRICT; reversal, RESTRICT)

voucher_lines (1) ◄──── (N) stock_ledger (voucher_line_id, CASCADE)
items (1) ◄──── (N) voucher_lines (NO ACTION)
items (1) ◄──── (N) item_prices (CASCADE)
```

### 4.7 Stock Operations
```
stock_transfers (1) ◄──── (N) stock_transfer_lines (CASCADE)
stock_transfer_lines items (1) ◄──── (N) stock_transfer_lines (RESTRICT)

stock_adjustments (1) ◄──── (N) stock_adjustment_lines (CASCADE)
stock_adjustment_lines items (1) ◄──── (N) stock_adjustment_lines (RESTRICT)

stock_counting (1) ◄──── (N) stock_counting_lines (CASCADE)
stock_counting_lines items (1) ◄──── (N) stock_counting_lines (RESTRICT)

stock_ledger items (1) ◄──── (N) stock_ledger (RESTRICT)
stock_balances items (1) ◄──── (N) stock_balances (CASCADE)
stock_balances warehouses (1) ◄──── (N) stock_balances (CASCADE)
```

### 4.8 Approval Flow
```
approval_workflows (1) ◄──── (N) approval_requests (RESTRICT)
approval_requests (1) ◄──── (N) approval_actions (CASCADE)
roles (1) ◄──── (N) approval_actions (RESTRICT)
```

### 4.9 Payment Allocation
```
payments (1) ◄──── (N) payment_allocations (CASCADE)
payment_allocations (N) ◄──── (1) vouchers (against_voucher_id, CASCADE)

receipts (1) ◄──── (N) receipt_allocations (CASCADE)
receipt_allocations (N) ◄──── (1) vouchers (against_voucher_id, CASCADE)
```

---

## 5. Indexes & Constraints

### 5.1 Primary Keys
All tables use `id UUID DEFAULT uuid_generate_v4() PRIMARY KEY` except the following **composite primary keys** (4 tables):

| Table | Primary Key |
|-------|-------------|
| `role_permissions` | `(role_id, permission_id)` |
| `tax_group_rates` | `(tax_group_id, tax_rate_id)` |
| `user_companies` | `(user_id, company_id)` |
| `user_roles` | `(user_id, company_id, role_id)` |

The following tables have a single-column `id` PK **plus** a unique constraint that acts as a natural key (not a composite PK):
- `approval_steps`: `(workflow_id, step_order)` unique
- `approval_actions`: `(request_id, step_order)` unique
- `voucher_lines`: `(voucher_id, line_number)` unique
- `stock_balances`: `(company_id, item_id, warehouse_id, batch_number, expiry_date)` unique
- `expense_vouchers`: `voucher_id` unique

### 5.2 Key Unique Constraints

**Counting method:** 24 `@@unique` (model-level) + 6 `@unique` (field-level) = **30 unique constraints** declared in `schema.prisma`. Of these, 1 is a partial field-level unique declaration (WHERE clause). Primary keys are not included. This inventory counts Prisma schema declarations, not live database objects; migration SQL can define separate SQL indexes or constraints, and migration files do not prove application.

| Table | Constraint | Columns | Type | Purpose |
|-------|------------|---------|------|---------|
| `users` | `users_email_key` | `email` | `@unique` (field) | Global unique email |
| `financial_years` | `financial_years_company_id_name_key` | `company_id`, `name` | `@@unique` | Unique FY name per company |
| `financial_years` | `idx_financial_years_one_default_per_company` | `company_id` WHERE `is_default` | Partial `@unique` (field) | Only one default FY per company |
| `company_settings` | `company_settings_company_id_key` | `company_id` | `@unique` (field) | 1:1 with company |
| `roles` | `roles_company_id_name_key` | `company_id`, `name` | `@@unique` | Unique role name per company |
| `permissions` | `permissions_code_key` | `code` | `@unique` (field) | Global unique permission code |
| `document_sequences` | `document_sequences_company_id_financial_year_id_voucher_typ_key` | `company_id`, `financial_year_id`, `voucher_type` | `@@unique` | One sequence per type per FY |
| `voucher_types` | `voucher_types_company_id_code_key` | `company_id`, `code` | `@@unique` | Unique voucher type code per company |
| `warehouses` | `warehouses_company_id_code_key` | `company_id`, `code` | `@@unique` | Unique warehouse code per company |
| `party_groups` | `party_groups_company_id_name_key` | `company_id`, `name` | `@@unique` | Unique group name per company |
| `items` | `items_company_id_code_key` | `company_id`, `code` | `@@unique` | Unique item code per company |
| `item_groups` | `item_groups_company_id_name_key` | `company_id`, `name` | `@@unique` | Unique item group name per company |
| `item_price_lists` | `item_price_lists_company_id_name_key` | `company_id`, `name` | `@@unique` | Unique price list name per company |
| `item_price_lists` | `item_price_lists_company_id_category_code_key` | `company_id`, `category_code` | `@@unique` | A-Z category code unique per company |
| `item_prices` | `item_prices_price_list_id_item_id_effective_from_key` | `price_list_id`, `item_id`, `effective_from` | `@@unique` | One rate per item per effective date |
| `account_groups` | `account_groups_company_id_name_key` | `company_id`, `name` | `@@unique` | Unique group name per company |
| `ledgers` | `ledgers_company_id_name_key` | `company_id`, `name` | `@@unique` | Unique ledger name per company |
| `payment_modes` | `payment_modes_company_id_code_key` | `company_id`, `code` | `@@unique` | Unique payment mode code per company |
| `bank_accounts` | `bank_accounts_ledger_id_key` | `ledger_id` | `@unique` (field) | 1:1 ledger ↔ bank account |
| `vouchers` | `vouchers_company_id_financial_year_id_voucher_type_id_vouch_key` | `company_id`, `financial_year_id`, `voucher_type_id`, `voucher_number` | `@@unique` | Unique voucher number per type per FY |
| `tax_groups` | `tax_groups_company_id_name_key` | `company_id`, `name` | `@@unique` | Unique tax group name per company |
| `brands` | `brands_company_id_name_key` | `company_id`, `name` | `@@unique` | Unique brand name per company |
| `units` | `units_company_id_code_key` | `company_id`, `code` | `@@unique` | Unique unit code per company |
| `unit_conversions` | `unit_conversions_company_id_from_unit_id_to_unit_id_key` | `company_id`, `from_unit_id`, `to_unit_id` | `@@unique` | One conversion per pair |
| `expense_categories` | `expense_categories_company_id_name_key` | `company_id`, `name` | `@@unique` | Unique category name per company |
| `approval_steps` | `approval_steps_workflow_id_step_order_key` | `workflow_id`, `step_order` | `@@unique` | One step per order per workflow |
| `approval_actions` | `approval_actions_request_id_step_order_key` | `request_id`, `step_order` | `@@unique` | One action per step per request |
| `voucher_lines` | `voucher_lines_voucher_id_line_number_key` | `voucher_id`, `line_number` | `@@unique` | One line per number per voucher |
| `stock_balances` | `stock_balances_company_id_item_id_warehouse_id_batch_number_e_key` | `company_id`, `item_id`, `warehouse_id`, `batch_number`, `expiry_date` | `@@unique` | One balance per item/warehouse/batch/expiry |
| `expense_vouchers` | `expense_vouchers_voucher_id_key` | `voucher_id` | `@unique` (field) | 1:1 voucher ↔ expense voucher |

### 5.3 Key Indexes (Performance)

**Total `@@index` declarations in `schema.prisma`: 55** (including partial, non-unique indexes). The table below contains only those 55 schema declarations, each once. Unique indexes are listed separately in §5.2; migration-defined SQL indexes are not included in this count.

| Table | Index | Columns | Type |
|-------|-------|---------|------|
| `users` | `idx_users_email` | `email` | BTREE |
| `user_sessions` | `idx_user_sessions_token` | `token_hash` | BTREE |
| `user_sessions` | `idx_user_sessions_user` | `user_id` | BTREE |
| `financial_years` | `idx_financial_years_company` | `company_id` | BTREE |
| `financial_years` | `idx_financial_years_default` | `company_id` WHERE `is_default` | Partial |
| `roles` | `idx_roles_company` | `company_id` | BTREE |
| `user_companies` | `idx_user_companies_company` | `company_id` | BTREE |
| `user_companies` | `idx_user_companies_user` | `user_id` | BTREE |
| `user_roles` | `idx_user_roles_user` | `user_id` | BTREE |
| `user_roles` | `idx_user_roles_company` | `company_id` | BTREE |
| `user_roles` | `idx_user_roles_role` | `role_id` | BTREE |
| `warehouses` | `idx_warehouses_company` | `company_id` | BTREE |
| `parties` | `idx_parties_company` | `company_id` | BTREE |
| `parties` | `idx_parties_group` | `group_id` | BTREE |
| `parties` | `idx_parties_gstin` | `gstin` | BTREE |
| `parties` | `idx_parties_type` | `type` | BTREE |
| `party_addresses` | `idx_party_addresses_party` | `party_id` | BTREE |
| `items` | `idx_items_active` | `company_id` WHERE `is_active` | Partial |
| `items` | `idx_items_code` | `company_id`, `code` | BTREE |
| `items` | `idx_items_company` | `company_id` | BTREE |
| `items` | `idx_items_group` | `group_id` | BTREE |
| `vouchers` | `idx_vouchers_company` | `company_id` | BTREE |
| `vouchers` | `idx_vouchers_created_by` | `created_by` | BTREE |
| `vouchers` | `idx_vouchers_date` | `date` | BTREE |
| `vouchers` | `idx_vouchers_fy` | `financial_year_id` | BTREE |
| `vouchers` | `idx_vouchers_number` | `company_id`, `financial_year_id`, `voucher_type_id`, `voucher_number` | BTREE |
| `vouchers` | `idx_vouchers_party` | `party_id` | BTREE |
| `vouchers` | `idx_vouchers_status` | `status` | BTREE |
| `vouchers` | `idx_vouchers_type` | `voucher_type_id` | BTREE |
| `voucher_lines` | `idx_voucher_lines_item` | `item_id` | BTREE |
| `voucher_lines` | `idx_voucher_lines_ledger` | `ledger_id` | BTREE |
| `voucher_lines` | `idx_voucher_lines_voucher` | `voucher_id` | BTREE |
| `journal_entries` | `idx_journal_entries_company` | `company_id` | BTREE |
| `journal_entries` | `idx_journal_entries_date` | `entry_date` | BTREE |
| `journal_entries` | `idx_journal_entries_fy` | `financial_year_id` | BTREE |
| `journal_entries` | `idx_journal_entries_ledger` | `ledger_id` | BTREE |
| `journal_entries` | `idx_journal_entries_voucher` | `voucher_id` | BTREE |
| `stock_ledger` | `idx_stock_ledger_date` | `created_at` | BTREE |
| `stock_ledger` | `idx_stock_ledger_item` | `item_id` | BTREE |
| `stock_ledger` | `idx_stock_ledger_voucher` | `voucher_id` | BTREE |
| `stock_ledger` | `idx_stock_ledger_warehouse` | `warehouse_id` | BTREE |
| `stock_balances` | `idx_stock_balances_company` | `company_id` | BTREE |
| `stock_balances` | `idx_stock_balances_item_wh` | `item_id`, `warehouse_id` | BTREE |
| `approval_requests` | `idx_approval_requests_status` | `status` | BTREE |
| `approval_requests` | `idx_approval_requests_voucher` | `voucher_id` | BTREE |
| `audit_logs` | `idx_audit_logs_company` | `company_id` | BTREE |
| `audit_logs` | `idx_audit_logs_created` | `created_at` | BTREE |
| `audit_logs` | `idx_audit_logs_entity` | `entity_type`, `entity_id` | BTREE |
| `audit_logs` | `idx_audit_logs_user` | `user_id` | BTREE |
| `notifications` | `idx_notifications_read` | `is_read` WHERE `NOT is_read` | Partial |
| `notifications` | `idx_notifications_user` | `user_id` | BTREE |
| `payments` | `idx_payments_party` | `party_id` | BTREE |
| `payments` | `idx_payments_voucher` | `voucher_id` | BTREE |
| `payment_allocations` | `idx_payment_allocations_payment` | `payment_id` | BTREE |
| `payment_allocations` | `idx_payment_allocations_voucher` | `against_voucher_id` | BTREE |

---

## 6. String-Based Controlled Values

**Prisma enum declarations in schema: 0** — These fields are plain strings, not Prisma enum types. Application validation varies by route; some string values are not constrained by the inspected APIs. Values below are sourced from `prisma/seed.ts` and backend route handlers; live database values are not verified.

### 6.1 Party Types (`parties.type`)
**Prisma schema:** `type String` — no enum constraint; application-level validation only.

**Route-supported values** (from `packages/backend/src/routes/parties.ts`):
- `CUSTOMER` — Sales parties
- `SUPPLIER` — Purchase parties
- `BOTH` — Customer and supplier
- `EMPLOYEE` — Employee parties
- `OTHER` — Miscellaneous

> **Note:** `VENDOR` and `AGENT` are not accepted by the current route validation.

### 6.2 Party Group Natures (`party_groups.nature`)
- `SUNDRY_DEBTORS` — Customer groups
- `SUNDRY_CREDITORS` — Vendor groups
- `CASH` — Cash accounts
- `BANK` — Bank accounts
- `ASSET` — Asset groups
- `LIABILITY` — Liability groups
- `INCOME` — Income groups
- `EXPENSE` — Expense groups

### 6.3 Account Group Natures (`account_groups.nature`)
- `ASSET` — Assets (current, fixed)
- `LIABILITY` — Liabilities (current, long-term)
- `EQUITY` — Capital, reserves
- `INCOME` — Revenue accounts
- `EXPENSE` — Expense accounts
- `COST_OF_GOODS_SOLD` — COGS (affects gross profit)

### 6.4 Item Types (`items.item_type`)
- `STOCK` — Trackable inventory (default, includes legacy PRODUCT, RAW_MATERIAL, FINISHED_GOOD)
- `NON_STOCK` — Non-inventory items
- `SERVICE` — Services

> **Migration:** `f-normalize-item-types` consolidated legacy values to STOCK.

### 6.5 Voucher Categories (`voucher_types.category`)
`category` is a plain String. The seed assigns these values to its 10 voucher types: `JOURNAL`, `PAYMENT`, `RECEIPT`, `STOCK`, `PURCHASE`, and `SALES` (Expense uses `JOURNAL`). These are seed values, not a database enum or an exhaustive API constraint.

### 6.6 Voucher Status (`vouchers.status`)
- `DRAFT` — Not yet posted
- `POSTED` — Posted to ledgers & stock
- `CANCELLED` — Cancelled (with reason)
- `PENDING_APPROVAL` — Awaiting approval workflow

### 6.7 Approval Actions (`approval_actions.action`)
- `APPROVE` — Step approved
- `REJECT` — Step rejected (terminates workflow)
- `SKIP` — Step skipped (if `can_skip=true`)

### 6.8 Approval Request Status (`approval_requests.status`)
- `PENDING` — In progress
- `APPROVED` — All steps approved
- `REJECTED` — Rejected at any step
- `CANCELLED` — Request cancelled

### 6.9 Tax Types (`tax_rates.tax_type`)
- `CGST` — Central GST
- `SGST` — State GST
- `IGST` — Integrated GST
- `CESS` — Compensation cess

### 6.10 Stock Transaction Types (`stock_ledger.transaction_type`)
`transaction_type` is a plain String, not an enum. Inspected voucher and stock routes generate these values:
- Voucher posting: `PURCHASE`, `SALE`, `DELIVERY`, `RECEIPT`, `STOCK_JOURNAL`
- Stock transfer: `TRANSFER_OUT`, `TRANSFER_IN`
- Stock adjustment: `ADJUST_<adjustment_type>` (including `ADJUST_DECREASE` and `ADJUST_INCREASE`)
- Voucher reversal: `<original_transaction_type>_REVERSAL`

No stock-counting route was found; `OPENING` and `COUNTING` are not established as generated values by the inspected routes.

### 6.11 Stock Direction (`stock_ledger.direction`)
- `IN` — Stock increase
- `OUT` — Stock decrease

### 6.12 Payment/Receipt Status
- `PENDING` — Initiated
- `CLEARED` — Bank cleared
- `BOUNCED` — Payment failed
- `CANCELLED` — Cancelled

### 6.13 Stock Transfer Status
- `DRAFT` — Created
- `IN_TRANSIT` — Dispatched
- `RECEIVED` — Fully received
- `PARTIALLY_RECEIVED` — Partial receipt
- `CANCELLED` — Cancelled

### 6.14 Stock Adjustment/Counting Status
- `DRAFT` — In preparation
- `IN_PROGRESS` — Counting underway
- `COMPLETED` — Finalized
- `CANCELLED` — Cancelled

### 6.15 Price Types (`item_price_lists.price_type`)
- `SALES` — Sales price lists
- `PURCHASE` — Purchase price lists

### 6.16 System Event Severity (`system_events.severity`)
- `INFO` — Informational
- `WARNING` — Warning
- `ERROR` — Error
- `CRITICAL` — Critical system issue

---

## 7. Financial Year & Voucher Numbering

### 7.1 Financial Year Model
- **Table:** `financial_years`
- **Fields:** `id`, `company_id`, `name`, `start_date`, `end_date`, `is_closed`, `is_default`
- **Constraint:** Partial unique index on `(company_id)` WHERE `is_default = true` — only one default FY per company
- **Constraint:** Unique on `(company_id, name)` — FY name unique per company
- **FK:** `company_id` → `companies` (CASCADE)
- **Usage:** Financial-year association is relational through foreign keys, not PostgreSQL table partitioning. Delete behavior varies by relation:
  - **RESTRICT:** `vouchers`, `journal_entries`, `payments`, `receipts`, `stock_ledger`, `stock_transfers`, `stock_adjustments`, `stock_counting`, and `expense_vouchers`
  - **CASCADE:** `document_sequences` (deleting a financial year cascades to its sequences)
  - See Section 4 for relation-specific delete behavior on each child table.

### 7.2 Document Sequences (Voucher Numbering)
- **Table:** `document_sequences`
- **Fields:** `id`, `company_id`, `financial_year_id`, `voucher_type` (code), `prefix`, `suffix`, `current_number`, `padding_length`, `reset_yearly`, `is_active`
- **Unique Constraint:** `(company_id, financial_year_id, voucher_type)` — one sequence per voucher type per FY
- **Configured Format (schema):** `{prefix}{number:0{padding_length}}{suffix}`
  - Example: `INV-000001-2024` (prefix=INV-, padding=6, suffix=-2024)
- **Reset flag:** `reset_yearly` defaults to `true` in the schema. The current generator does not read or apply this flag (see §7.3).
- **Voucher Link:** `vouchers.voucher_number` populated from sequence; unique constraint on `(company_id, financial_year_id, voucher_type_id, voucher_number)`

### 7.3 Actual Voucher Number Generation Behavior (Backend)
**Source:** `packages/backend/src/routes/vouchers.ts` → `generateVoucherNumber()` (lines 472-532)

| Aspect | Behavior |
|--------|----------|
| **Financial Year Lookup** | Directly queries `financial_years` by `company_id` and voucher `date` (not via `financialYearService`) |
| **Sequence Lookup** | Queries `document_sequences` by `company_id`, `voucher_type` code, and `financial_year_id` |
| **Number Increment** | Reads `current_number`, increments in JavaScript, updates row (read-then-update, **not atomic**) |
| **Output Format** | `${voucherType.code}-${year}-${month}-${six-digit-number}` — **hard-coded 6-digit zero padding** |
| **Year/Month Source** | Uses **voucher date's year/month** (e.g., `2024-01`), not financial year boundaries |
| **Configured Fields NOT Used** | `prefix`, `suffix`, `padding_length`, `reset_yearly` — these are stored but **not used** for formatting |

> **Note:** The generator does not use the schema-configured format `{prefix}{number:0{padding_length}}{suffix}`. Prefix/suffix from the sequence are ignored. The hard-coded 6-digit padding is a known deviation from the schema configuration. The read-then-update pattern is not atomic.

### 7.4 Voucher Type Configuration
- **Table:** `voucher_types`
- **Fields:** `code` (unique per company), `name`, `category`, `requires_approval`, `affects_stock`, `affects_accounts`, `default_narration`
- **Seeded types (10):** Journal, Payment, Receipt, Stock Transfer, Stock Adjustment, Stock Counting, Expense, Purchase, Receipt Note, and Sales. These are seed-script operations, not live row counts.
- **Approval:** `requires_approval` links to `approval_workflows` via `voucher_type_id`

---

## 8. Stock Management Design

### 8.1 Core Philosophy
- **Append-Only Ledger:** `stock_ledger` is an immutable log by application convention (no database triggers or constraints enforce immutability — no DB triggers found in migrations)
- **Running Balance:** Each `stock_ledger` entry stores `running_balance` for that item/warehouse/batch/expiry (computed by application logic)
- **Aggregate View:** `stock_balances` stores current position. Inspected voucher and stock routes update balances and create corresponding ledger rows in application transactions; no database trigger was found.
- **Batch/Expiry Tracking:** Optional per-item (`is_batch_tracked`, `is_serial_tracked`, `has_expiry`) — schema provides storage, not enforcement
- **Quantity Sign:** Quantity sign is route-dependent. Voucher posting stores absolute movement quantities where applicable; stock-adjustment decreases and transfer-out operations write negative ledger quantities. PostgreSQL does not enforce non-negative stock; application validation reads `company_settings.allow_negative_stock`.

### 8.2 Stock Ledger (`stock_ledger`)
| Field | Purpose |
|-------|---------|
| `transaction_type` | Plain String; route-generated examples are listed in §6.10 |
| `direction` | Movement direction such as IN or OUT; routes do not represent movement sign uniformly |
| `quantity` | Signed in some adjustment/transfer paths; voucher-posting paths store absolute movement quantities where applicable |
| `rate` | Transaction rate |
| `amount` | Stored amount; some voucher-posting paths calculate it from movement quantity and rate. The schema does not enforce this formula |
| `running_balance` | Balance AFTER this transaction (application-computed) |
| `valuation_rate` | Application-computed valuation rate (stored, not enforced) |
| `valuation_amount` | running_balance × valuation_rate |
| `voucher_id` / `voucher_line_id` | Traceability to source voucher |

### 8.3 Stock Balances (`stock_balances`)
- **Unique Key:** `(company_id, item_id, warehouse_id, batch_number, expiry_date)`
- **Updated by:** Application logic on every `stock_ledger` insert (no database triggers found)
- **Fields:** `quantity`, `valuation_rate`, `valuation_amount`, `last_transaction_date`

### 8.4 Stock Operations
| Operation | Tables Involved | Flow |
|-----------|----------------|------|
| **Purchase Receipt** | `vouchers` (PURCHASE) → `voucher_lines` → `stock_ledger` (PURCHASE, IN) → `stock_balances` | Increases stock |
| **Sales Delivery** | `vouchers` (SALES) → `voucher_lines` → `stock_ledger` (SALE, OUT) → `stock_balances` | Decreases stock |
| **Inter-Warehouse Transfer** | `stock.ts` creates `stock_transfers` and `stock_transfer_lines`, then writes `TRANSFER_OUT`/`TRANSFER_IN` ledger rows and updates balances; this route does not create a Voucher | Moves stock between warehouses |
| **Stock Adjustment** | `stock.ts` writes `ADJUST_<adjustment_type>` ledger rows and updates `stock_balances`; it does not create a `stock_adjustments` header/line record | Corrects quantities |
| **Stock Counting** | Schema models exist; voucher routes report the stock-counting API is not implemented | No implemented stock-counting movement flow was found |

> **Note:** The seed populates `items.opening_stock`, `opening_warehouse_id`, and `opening_rate` as Item fields. It does not create `stock_ledger` OPENING entries or initialize `stock_balances` from those fields. No automated opening-stock voucher flow was found in the inspected routes.

### 8.5 Batch & Serial Tracking (Schema Storage, Not Enforcement)
- **Batch:** `batch_number` on `stock_ledger`, `stock_balances`, `voucher_lines`, `stock_transfer_lines`, `stock_adjustment_lines`, `stock_counting_lines`
- **Expiry:** `expiry_date` on same tables
- **Serial Numbers:** `serial_numbers` JSONB on `voucher_lines`, `stock_transfer_lines`
- **Item Flags:** `items.is_batch_tracked`, `items.is_serial_tracked`, `items.has_expiry`
> **Note:** These columns provide storage only. The inspected stock routes (`packages/backend/src/routes/stock.ts`) and voucher routes (`packages/backend/src/routes/vouchers.ts`) store batch/serial values when provided but do **not** reference `is_batch_tracked`, `is_serial_tracked`, or `has_expiry` to enforce tracking rules. No database constraints enforce batch/serial usage.

### 8.6 Valuation (Schema Fields, Not Enforced Methods)
- **Stored Fields:** `valuation_rate`, `valuation_amount` on `stock_ledger` and `stock_balances`
- **Configuration:** `company_settings.decimal_precision`, `rounding_method`

> **Note:** The seed stores `items.opening_rate` on Item records; it does not initialize stock-balance valuation from that value. Voucher posting sets valuation fields from route-level transaction values. The inspected schema, migrations, and routes do not establish FIFO or moving-average costing.

---

## 9. Migration History & Schema Evolution

### 9.1 Migration Files (Chronological)

| Order | Migration Folder | Description | Key Changes |
|-------|------------------|-------------|-------------|
| 1 | `a-baseline-before-user-roles` | Initial schema baseline | Creates **59 tables**, indexes, and FKs. Establishes UUID `id` PKs plus four composite-PK models, multi-tenancy, relational financial-year links with relation-specific delete actions, voucher system, stock management, and RBAC (without `user_roles`) |
| 2 | `create-user-role-table` | Normalize user-company-role | Adds `user_roles` table (3-way PK: user_id, company_id, role_id); FKs to `user_companies` (composite) and `roles`; indexes on each column; backfills from `user_companies.role_id` |
| 3 | `d-add-party-columns` | Extend party master | Adds `aadhaar` (VARCHAR 12), `print_name` (VARCHAR 255), `previous_year_balance` (DECIMAL 19,4 DEFAULT 0), `previous_year_balance_type` (VARCHAR 10 DEFAULT 'CR') to `parties` |
| 4 | `e-add-price-category-code` | Price list categorization | Adds `category_code` CHAR(1) NOT NULL DEFAULT 'A' to `item_price_lists`; unique constraint `(company_id, category_code)`; FK `parties.price_category_id` → `item_price_lists.id` (SET NULL) |
| 5 | `f-normalize-item-types` | Item type standardization | Updates `items.item_type`: PRODUCT, RAW_MATERIAL, FINISHED_GOOD, NULL → STOCK; sets default to 'STOCK' |

### 9.2 Evolution Summary

| Aspect | Baseline (Migration 1) | After Migrations 2-5 |
|--------|------------------------|---------------------|
| **User Roles** | Single `role_id` on `user_companies` | Normalized `user_roles` (M:N per company) |
| **Party Master** | Basic fields only | Added Aadhaar, print name, previous year balance |
| **Price Lists** | No category code | A-Z `category_code` per company; party link |
| **Item Types** | `PRODUCT`, `RAW_MATERIAL`, `FINISHED_GOOD`, `SERVICE`, nullable | Normalized to `STOCK`, `NON_STOCK`, `SERVICE`; default `STOCK` |

### 9.3 Notable Design Decisions in Migrations
1. **Company delete actions vary by relation** - Many Company relations use CASCADE (including `roles`); optional `audit_logs` and `system_events` relations use SET NULL in baseline SQL, while `notifications` uses CASCADE per Prisma schema
2. **Financial-year delete actions vary by relation** - Transaction references generally use RESTRICT; `document_sequences` uses CASCADE. Check each relation; migration files do not establish live state.
3. **Partial indexes for defaults** — `financial_years.is_default`, `items.is_active`, `notifications.is_read` use WHERE clauses
4. **Composite PK on user_roles** — Enforces one role assignment per user per company per role
5. **Backfill strategy** — Migration 2 backfills `user_roles` from `user_companies.role_id` with ON CONFLICT DO NOTHING

---

## Appendix: Seed Script Operations

The entries below describe operations in `prisma/seed.ts`, not guaranteed inserts or live database row counts. An upsert may update an existing record; conditional creates may insert zero or one record depending on existing data. The script was inspected only; it was not run.

| Entity | Script operation/target | Notes |
|--------|-------------------------|-------|
| Company | Up to 1 conditional create | Ensures `Default Company` exists |
| User | 1 upsert | Seed administrator |
| Company Settings | 1 upsert | For the selected company |
| Financial Year | 1 upsert | `FY 2025-26` |
| Permissions | 28 upserts | Permission codes defined in the seed array |
| Roles | 7 upserts | Administrator, Accountant, Sales User, Admin, Manager, Cashier, Salesman |
| Role Permissions | Upsert loops for each configured role-permission assignment | Assignments are not separate live-row counts |
| User Company | 1 upsert | No direct `UserRole` seed operation; role backfill is defined in migration 2 |
| Voucher Types | 10 upserts | Journal, Payment, Receipt, Stock Transfer, Stock Adjustment, Stock Counting, Expense, Purchase, Receipt Note, Sales |
| Document Sequences | 10 upserts | One configured sequence for each seeded voucher type |
| Approval Workflow | Up to 1 conditional create | `Standard Approval` when not already present |
| Approval Step | 1 upsert | Step for the workflow |
| Warehouses | 2 upserts | Main and branch warehouses |
| Party Groups | 2 upserts | Customers and suppliers |
| Parties | Up to 2 conditional creates | One customer and one supplier |
| Party Addresses | Up to 2 conditional creates | Billing addresses for the seeded parties |
| Party Contacts | Up to 2 conditional creates | Contacts for the seeded parties |
| Item Groups | 2 upserts | Electronics and Accessories |
| Units | 3 upserts | PCS, BOX, MTR |
| Unit Conversions | 1 upsert | BOX-to-PCS conversion |
| Tax Rates | Up to 4 conditional creates | GST 5%, 12%, 18%, and 28% |
| Tax Group and Tax Group Rate | 1 upsert each | Standard GST group and its rate relation |
| Brand | 1 upsert | Demo Brand |
| Items | 2 upserts | One stock item and one service item; opening values remain Item fields |
| Price Categories | A-Z target (26 categories) | Category A is upserted; B-Z are created only when absent |
| Item Prices | 2 upserts | Explicit price records for the two seeded items |
| Account Groups | 8 upserts | Seeded chart-of-account groups |
| Ledgers | 8 upserts | Cash, bank, party, sales, purchase, and GST ledgers |
| Payment Modes | 3 upserts | Cash, Bank, UPI |
| Bank Accounts | 1 upsert | Linked bank account |
| Expense Categories | 2 upserts | Travel and office categories |

> **Not seeded:** The script does not create vouchers, voucher lines, voucher taxes/charges, journal entries, payments, receipts, stock-ledger entries, stock balances, stock transfers, stock adjustments/counts, approval requests, or approval actions. Migration-defined records and live database contents are outside this seed-script inventory.

---

*This document distinguishes Prisma schema declarations, migration SQL definitions, seed-script operations, and backend route behavior. Live database state and migration application status were not inspected.*
### Verification Status Key (Five-Tier)

| Tier | Source | Scope | Notes |
|------|--------|-------|-------|
| **A** | Prisma Schema (`schema.prisma`) | Table/column definitions, relations, indexes, constraints, enums (none), defaults | Authoritative for ORM-level structure |
| **B** | Migration SQL (`prisma/migrations/*.sql`) | DDL defined in migration files, including FK actions (CASCADE/SET NULL/RESTRICT), partial indexes, data migrations | May differ from Prisma (e.g., `onDelete: NoAction` vs `ON DELETE SET NULL`). **Migration files do not prove live execution.** |
| **C** | Seed Script (`prisma/seed.ts`) | Seed operations, defaults, sample values, controlled-value examples | Operations are not guaranteed inserts or live DB row counts |
| **D** | Backend Routes (e.g., `packages/backend/src/routes/vouchers.ts`) | Runtime behavior: voucher numbering, approval flows, stock updates, validation logic | May deviate from schema config (e.g., hard-coded 6-digit padding) |
| **E** | Live Database (PostgreSQL) | Actual constraints, data, trigger functions, partitioning, extensions | **Not verified** in this documentation — no live DB connection |

**Rule:** Every claim in this document should be traceable to A–D. Tier E is explicitly out of scope.
