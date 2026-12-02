-- ============================================================
-- POS DATABASE SCHEMA - Production Grade
-- PostgreSQL 14+ | UUID PKs | Multi-tenant | Double-Entry Accounting
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================
-- MODULE A: AUTHENTICATION & USERS
-- ============================================================

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) UNIQUE NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    password_hash TEXT NOT NULL,
    phone VARCHAR(20),
    avatar_url TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    is_super_admin BOOLEAN DEFAULT FALSE,
    last_login_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE user_sessions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL,
    ip_address INET,
    user_agent TEXT,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE password_reset_tokens (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE login_history (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    ip_address INET,
    user_agent TEXT,
    success BOOLEAN NOT NULL,
    failure_reason VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- MODULE B: COMPANY MANAGEMENT
-- ============================================================

CREATE TABLE companies (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    legal_name VARCHAR(255),
    trade_name VARCHAR(255),
    address TEXT,
    city VARCHAR(100),
    state VARCHAR(100),
    pincode VARCHAR(10),
    country_code VARCHAR(2) DEFAULT 'IN',
    phone VARCHAR(20),
    email VARCHAR(255),
    gstin VARCHAR(15),
    pan VARCHAR(10),
    business_type VARCHAR(50),
    currency_code VARCHAR(3) DEFAULT 'INR',
    logo_url TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE financial_years (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    is_closed BOOLEAN DEFAULT FALSE,
    is_default BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (company_id, name)
);

-- Partial unique index: only one default financial year per company
CREATE UNIQUE INDEX idx_financial_years_one_default_per_company ON financial_years (company_id) WHERE is_default = TRUE;

CREATE TABLE company_settings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE UNIQUE,
    allow_negative_stock BOOLEAN DEFAULT FALSE,
    auto_create_ledgers BOOLEAN DEFAULT TRUE,
    default_warehouse_id UUID,
    default_cash_ledger_id UUID,
    default_bank_ledger_id UUID,
    invoice_prefix VARCHAR(20),
    voucher_numbering_scheme VARCHAR(50) DEFAULT 'MANUAL', -- MANUAL, AUTO_SEQUENCE
    decimal_precision INTEGER DEFAULT 2,
    rounding_method VARCHAR(20) DEFAULT 'NORMAL',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE roles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    is_system BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (company_id, name)
);

CREATE TABLE permissions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code VARCHAR(100) UNIQUE NOT NULL,
    name VARCHAR(255) NOT NULL,
    module VARCHAR(50) NOT NULL,
    description TEXT
);

CREATE TABLE role_permissions (
    role_id UUID REFERENCES roles(id) ON DELETE CASCADE,
    permission_id UUID REFERENCES permissions(id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE user_companies (
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    role_id UUID REFERENCES roles(id),
    is_default BOOLEAN DEFAULT FALSE,
    PRIMARY KEY (user_id, company_id)
);

-- ============================================================
-- MODULE C: COMPANY SETUP & CONFIGURATION
-- ============================================================

CREATE TABLE document_sequences (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    financial_year_id UUID REFERENCES financial_years(id) ON DELETE CASCADE,
    voucher_type VARCHAR(50) NOT NULL,
    prefix VARCHAR(20),
    suffix VARCHAR(20),
    current_number INTEGER DEFAULT 0,
    padding_length INTEGER DEFAULT 6,
    reset_yearly BOOLEAN DEFAULT TRUE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (company_id, financial_year_id, voucher_type)
);

CREATE TABLE voucher_types (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(100) NOT NULL,
    category VARCHAR(50) NOT NULL, -- SALES, PURCHASE, RECEIPT, PAYMENT, JOURNAL, CONTRA, STOCK
    is_active BOOLEAN DEFAULT TRUE,
    requires_approval BOOLEAN DEFAULT FALSE,
    affects_stock BOOLEAN DEFAULT FALSE,
    affects_accounts BOOLEAN DEFAULT TRUE,
    default_narration TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (company_id, code)
);

CREATE TABLE approval_workflows (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    voucher_type_id UUID REFERENCES voucher_types(id) ON DELETE CASCADE,
    condition_expression TEXT, -- JSON expression for when workflow applies
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE approval_steps (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    workflow_id UUID REFERENCES approval_workflows(id) ON DELETE CASCADE,
    step_order INTEGER NOT NULL,
    role_id UUID REFERENCES roles(id) ON DELETE CASCADE,
    can_skip BOOLEAN DEFAULT FALSE,
    UNIQUE (workflow_id, step_order)
);

-- ============================================================
-- MODULE D: WAREHOUSES
-- ============================================================

CREATE TABLE warehouses (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(255) NOT NULL,
    address TEXT,
    city VARCHAR(100),
    state VARCHAR(100),
    pincode VARCHAR(10),
    contact_person VARCHAR(255),
    contact_phone VARCHAR(20),
    contact_email VARCHAR(255),
    is_default BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (company_id, code)
);

-- ============================================================
-- MODULE E: PARTY MASTER
-- ============================================================

CREATE TABLE party_groups (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    parent_id UUID REFERENCES party_groups(id),
    nature VARCHAR(50) NOT NULL, -- CUSTOMER, SUPPLIER, BOTH
    is_system BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (company_id, name)
);

CREATE TABLE parties (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    group_id UUID REFERENCES party_groups(id),
    name VARCHAR(255) NOT NULL,
    alias VARCHAR(255),
    type VARCHAR(20) NOT NULL, -- CUSTOMER, SUPPLIER, BOTH
    gstin VARCHAR(15),
    pan VARCHAR(10),
    address TEXT,
    city VARCHAR(100),
    state VARCHAR(100),
    pincode VARCHAR(10),
    country_code VARCHAR(2) DEFAULT 'IN',
    phone VARCHAR(20),
    mobile VARCHAR(20),
    email VARCHAR(255),
    contact_person VARCHAR(255),
    credit_limit NUMERIC(19, 4) DEFAULT 0,
    credit_days INTEGER DEFAULT 0,
    opening_balance NUMERIC(19, 4) DEFAULT 0,
    opening_balance_type VARCHAR(10) DEFAULT 'DR', -- DR, CR
    price_category_id UUID,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE party_addresses (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    party_id UUID REFERENCES parties(id) ON DELETE CASCADE,
    address_type VARCHAR(20) NOT NULL, -- BILLING, SHIPPING, OTHER
    name VARCHAR(255),
    address TEXT NOT NULL,
    city VARCHAR(100),
    state VARCHAR(100),
    pincode VARCHAR(10),
    country_code VARCHAR(2) DEFAULT 'IN',
    phone VARCHAR(20),
    contact_person VARCHAR(255),
    is_default BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE party_contacts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    party_id UUID REFERENCES parties(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    designation VARCHAR(100),
    phone VARCHAR(20),
    mobile VARCHAR(20),
    email VARCHAR(255),
    is_primary BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- MODULE F: ITEM MASTER
-- ============================================================

CREATE TABLE item_groups (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    parent_id UUID REFERENCES item_groups(id),
    description TEXT,
    is_system BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (company_id, name)
);

CREATE TABLE units (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    code VARCHAR(20) NOT NULL,
    name VARCHAR(100) NOT NULL,
    symbol VARCHAR(10),
    is_base BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (company_id, code)
);

CREATE TABLE unit_conversions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    from_unit_id UUID REFERENCES units(id) ON DELETE CASCADE,
    to_unit_id UUID REFERENCES units(id) ON DELETE CASCADE,
    multiplier NUMERIC(19, 6) NOT NULL, -- from_unit * multiplier = to_unit
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (company_id, from_unit_id, to_unit_id)
);

CREATE TABLE tax_rates (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    rate NUMERIC(5, 2) NOT NULL, -- percentage
    tax_type VARCHAR(20) NOT NULL, -- CGST, SGST, IGST, CESS
    hsn_sac_code VARCHAR(20),
    description TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    effective_from DATE DEFAULT CURRENT_DATE,
    effective_to DATE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE tax_groups (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (company_id, name)
);

CREATE TABLE tax_group_rates (
    tax_group_id UUID REFERENCES tax_groups(id) ON DELETE CASCADE,
    tax_rate_id UUID REFERENCES tax_rates(id) ON DELETE CASCADE,
    PRIMARY KEY (tax_group_id, tax_rate_id)
);

CREATE TABLE brands (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (company_id, name)
);

CREATE TABLE items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    group_id UUID REFERENCES item_groups(id),
    unit_id UUID REFERENCES units(id),
    alternate_unit_id UUID REFERENCES units(id),
    tax_group_id UUID REFERENCES tax_groups(id),
    brand_id UUID REFERENCES brands(id),
    code VARCHAR(100),
    name VARCHAR(255) NOT NULL,
    alias VARCHAR(255),
    description TEXT,
    item_type VARCHAR(20) DEFAULT 'PRODUCT', -- PRODUCT, SERVICE, COMPOSITE
    is_batch_tracked BOOLEAN DEFAULT FALSE,
    is_serial_tracked BOOLEAN DEFAULT FALSE,
    has_expiry BOOLEAN DEFAULT FALSE,
    reorder_level NUMERIC(19, 4) DEFAULT 0,
    reorder_quantity NUMERIC(19, 4) DEFAULT 0,
    standard_rate NUMERIC(19, 4) DEFAULT 0,
    standard_purchase_rate NUMERIC(19, 4) DEFAULT 0,
    opening_stock NUMERIC(19, 4) DEFAULT 0,
    opening_rate NUMERIC(19, 4) DEFAULT 0,
    opening_warehouse_id UUID REFERENCES warehouses(id),
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (company_id, code)
);

CREATE TABLE item_price_lists (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    price_type VARCHAR(20) DEFAULT 'SALES', -- SALES, PURCHASE
    is_default BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (company_id, name)
);

CREATE TABLE item_prices (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    price_list_id UUID REFERENCES item_price_lists(id) ON DELETE CASCADE,
    item_id UUID REFERENCES items(id) ON DELETE CASCADE,
    rate NUMERIC(19, 4) NOT NULL,
    effective_from DATE DEFAULT CURRENT_DATE,
    effective_to DATE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (price_list_id, item_id, effective_from)
);

-- ============================================================
-- MODULE G: ACCOUNTING MASTERS
-- ============================================================

CREATE TABLE account_groups (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    parent_id UUID REFERENCES account_groups(id),
    nature VARCHAR(50) NOT NULL, -- ASSET, LIABILITY, EQUITY, REVENUE, EXPENSE
    affects_gross_profit BOOLEAN DEFAULT FALSE,
    is_system BOOLEAN DEFAULT FALSE,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (company_id, name)
);

CREATE TABLE ledgers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    group_id UUID REFERENCES account_groups(id) ON DELETE RESTRICT,
    name VARCHAR(255) NOT NULL,
    alias VARCHAR(255),
    opening_balance NUMERIC(19, 4) DEFAULT 0,
    opening_balance_type VARCHAR(10) DEFAULT 'DR', -- DR, CR
    gstin VARCHAR(15),
    pan VARCHAR(10),
    address TEXT,
    city VARCHAR(100),
    state VARCHAR(100),
    pincode VARCHAR(10),
    phone VARCHAR(20),
    email VARCHAR(255),
    contact_person VARCHAR(255),
    credit_limit NUMERIC(19, 4) DEFAULT 0,
    credit_days INTEGER DEFAULT 0,
    is_bank BOOLEAN DEFAULT FALSE,
    is_cash BOOLEAN DEFAULT FALSE,
    is_system BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (company_id, name)
);

CREATE TABLE payment_modes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    code VARCHAR(50) NOT NULL, -- CASH, BANK, UPI, CARD, CHEQUE, ONLINE
    requires_reference BOOLEAN DEFAULT FALSE,
    requires_bank_account BOOLEAN DEFAULT FALSE,
    is_default BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (company_id, code)
);

CREATE TABLE bank_accounts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    ledger_id UUID REFERENCES ledgers(id) ON DELETE CASCADE UNIQUE,
    bank_name VARCHAR(255) NOT NULL,
    branch VARCHAR(255),
    account_number VARCHAR(50) NOT NULL,
    ifsc_code VARCHAR(20),
    account_type VARCHAR(20) DEFAULT 'CURRENT', -- CURRENT, SAVINGS, CC, OD
    upi_id VARCHAR(100),
    is_default BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- MODULE H-N: TRANSACTIONS (VOUCHERS & LINES)
-- ============================================================

CREATE TABLE vouchers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    financial_year_id UUID REFERENCES financial_years(id) ON DELETE RESTRICT,
    voucher_type_id UUID REFERENCES voucher_types(id) ON DELETE RESTRICT,
    voucher_number VARCHAR(50) NOT NULL,
    date DATE NOT NULL,
    party_id UUID REFERENCES parties(id),
    warehouse_id UUID REFERENCES warehouses(id),
    reference_number VARCHAR(100),
    reference_date DATE,
    narration TEXT,
    total_amount NUMERIC(19, 4) NOT NULL DEFAULT 0,
    discount_amount NUMERIC(19, 4) DEFAULT 0,
    tax_amount NUMERIC(19, 4) DEFAULT 0,
    rounding_amount NUMERIC(19, 4) DEFAULT 0,
    status VARCHAR(20) DEFAULT 'DRAFT', -- DRAFT, PENDING, APPROVED, POSTED, CANCELLED, REVERSED
    approval_workflow_id UUID REFERENCES approval_workflows(id),
    current_approval_step INTEGER DEFAULT 0,
    created_by UUID REFERENCES users(id),
    approved_by UUID REFERENCES users(id),
    approved_at TIMESTAMP WITH TIME ZONE,
    posted_by UUID REFERENCES users(id),
    posted_at TIMESTAMP WITH TIME ZONE,
    cancelled_by UUID REFERENCES users(id),
    cancelled_at TIMESTAMP WITH TIME ZONE,
    cancellation_reason TEXT,
    reversed_voucher_id UUID REFERENCES vouchers(id),
    is_opening_entry BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (company_id, financial_year_id, voucher_type_id, voucher_number)
);

CREATE TABLE voucher_lines (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    voucher_id UUID REFERENCES vouchers(id) ON DELETE CASCADE,
    line_number INTEGER NOT NULL,
    item_id UUID REFERENCES items(id),
    ledger_id UUID REFERENCES ledgers(id), -- For direct ledger entries
    description VARCHAR(500),
    quantity NUMERIC(19, 4) DEFAULT 1,
    unit_id UUID REFERENCES units(id),
    rate NUMERIC(19, 4) NOT NULL DEFAULT 0,
    discount_percent NUMERIC(5, 2) DEFAULT 0,
    discount_amount NUMERIC(19, 4) DEFAULT 0,
    taxable_amount NUMERIC(19, 4) NOT NULL DEFAULT 0,
    tax_group_id UUID REFERENCES tax_groups(id),
    tax_amount NUMERIC(19, 4) DEFAULT 0,
    amount NUMERIC(19, 4) NOT NULL DEFAULT 0,
    warehouse_id UUID REFERENCES warehouses(id),
    batch_number VARCHAR(100),
    expiry_date DATE,
    serial_numbers JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (voucher_id, line_number)
);

CREATE TABLE voucher_taxes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    voucher_id UUID REFERENCES vouchers(id) ON DELETE CASCADE,
    tax_rate_id UUID REFERENCES tax_rates(id),
    taxable_amount NUMERIC(19, 4) NOT NULL DEFAULT 0,
    tax_amount NUMERIC(19, 4) NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE voucher_charges (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    voucher_id UUID REFERENCES vouchers(id) ON DELETE CASCADE,
    ledger_id UUID REFERENCES ledgers(id) ON DELETE RESTRICT,
    description VARCHAR(255),
    amount NUMERIC(19, 4) NOT NULL,
    is_deduction BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- MODULE M: DOUBLE-ENTRY ACCOUNTING (JOURNAL ENTRIES)
-- ============================================================

CREATE TABLE journal_entries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    financial_year_id UUID REFERENCES financial_years(id) ON DELETE RESTRICT,
    voucher_id UUID REFERENCES vouchers(id) ON DELETE CASCADE,
    ledger_id UUID REFERENCES ledgers(id) ON DELETE RESTRICT,
    debit NUMERIC(19, 4) DEFAULT 0 CHECK (debit >= 0),
    credit NUMERIC(19, 4) DEFAULT 0 CHECK (credit >= 0),
    entry_date DATE NOT NULL,
    narration TEXT,
    is_opening_entry BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CHECK (debit = 0 OR credit = 0) -- Either debit or credit, not both
);

-- View for verifying voucher balance (application must ensure balance)
-- Actual balance enforcement done in application layer during posting

-- ============================================================
-- MODULE N: PAYMENTS & RECEIPTS
-- ============================================================

CREATE TABLE payments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    financial_year_id UUID REFERENCES financial_years(id) ON DELETE RESTRICT,
    voucher_id UUID REFERENCES vouchers(id) ON DELETE CASCADE,
    payment_mode_id UUID REFERENCES payment_modes(id) ON DELETE RESTRICT,
    bank_account_id UUID REFERENCES bank_accounts(id),
    party_id UUID REFERENCES parties(id),
    amount NUMERIC(19, 4) NOT NULL,
    reference_number VARCHAR(100),
    reference_date DATE,
    narration TEXT,
    is_advance BOOLEAN DEFAULT FALSE,
    allocated_amount NUMERIC(19, 4) DEFAULT 0,
    status VARCHAR(20) DEFAULT 'PENDING', -- PENDING, CLEARED, BOUNCED, CANCELLED
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE payment_allocations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    payment_id UUID REFERENCES payments(id) ON DELETE CASCADE,
    against_voucher_id UUID REFERENCES vouchers(id) ON DELETE CASCADE,
    allocated_amount NUMERIC(19, 4) NOT NULL,
    allocation_date DATE DEFAULT CURRENT_DATE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE receipts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    financial_year_id UUID REFERENCES financial_years(id) ON DELETE RESTRICT,
    voucher_id UUID REFERENCES vouchers(id) ON DELETE CASCADE,
    payment_mode_id UUID REFERENCES payment_modes(id) ON DELETE RESTRICT,
    bank_account_id UUID REFERENCES bank_accounts(id),
    party_id UUID REFERENCES parties(id),
    amount NUMERIC(19, 4) NOT NULL,
    reference_number VARCHAR(100),
    reference_date DATE,
    narration TEXT,
    is_advance BOOLEAN DEFAULT FALSE,
    allocated_amount NUMERIC(19, 4) DEFAULT 0,
    status VARCHAR(20) DEFAULT 'PENDING',
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE receipt_allocations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    receipt_id UUID REFERENCES receipts(id) ON DELETE CASCADE,
    against_voucher_id UUID REFERENCES vouchers(id) ON DELETE CASCADE,
    allocated_amount NUMERIC(19, 4) NOT NULL,
    allocation_date DATE DEFAULT CURRENT_DATE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- MODULE L: INVENTORY (STOCK LEDGER & BALANCES)
-- ============================================================

CREATE TABLE stock_ledger (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    financial_year_id UUID REFERENCES financial_years(id) ON DELETE RESTRICT,
    voucher_id UUID REFERENCES vouchers(id) ON DELETE CASCADE,
    voucher_line_id UUID REFERENCES voucher_lines(id) ON DELETE CASCADE,
    item_id UUID REFERENCES items(id) ON DELETE RESTRICT,
    warehouse_id UUID REFERENCES warehouses(id) ON DELETE RESTRICT,
    batch_number VARCHAR(100),
    expiry_date DATE,
    transaction_type VARCHAR(50) NOT NULL, -- SALES, PURCHASE, SALES_RETURN, PURCHASE_RETURN, TRANSFER_IN, TRANSFER_OUT, ADJUSTMENT, OPENING, DAMAGE, LOSS
    direction VARCHAR(10) NOT NULL, -- IN, OUT
    quantity NUMERIC(19, 4) NOT NULL,
    rate NUMERIC(19, 4) DEFAULT 0,
    amount NUMERIC(19, 4) DEFAULT 0,
    running_balance NUMERIC(19, 4) NOT NULL,
    valuation_rate NUMERIC(19, 4) DEFAULT 0, -- Weighted average rate
    valuation_amount NUMERIC(19, 4) DEFAULT 0,
    narration TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE stock_balances (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    item_id UUID REFERENCES items(id) ON DELETE CASCADE,
    warehouse_id UUID REFERENCES warehouses(id) ON DELETE CASCADE,
    batch_number VARCHAR(100),
    expiry_date DATE,
    quantity NUMERIC(19, 4) NOT NULL DEFAULT 0,
    valuation_rate NUMERIC(19, 4) DEFAULT 0,
    valuation_amount NUMERIC(19, 4) DEFAULT 0,
    last_transaction_date TIMESTAMP WITH TIME ZONE,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (company_id, item_id, warehouse_id, batch_number, expiry_date)
);

CREATE TABLE stock_transfers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    financial_year_id UUID REFERENCES financial_years(id) ON DELETE RESTRICT,
    voucher_id UUID REFERENCES vouchers(id) ON DELETE CASCADE,
    from_warehouse_id UUID REFERENCES warehouses(id) ON DELETE RESTRICT,
    to_warehouse_id UUID REFERENCES warehouses(id) ON DELETE RESTRICT,
    transfer_date DATE NOT NULL,
    status VARCHAR(20) DEFAULT 'DRAFT', -- DRAFT, IN_TRANSIT, RECEIVED, CANCELLED
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE stock_transfer_lines (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    transfer_id UUID REFERENCES stock_transfers(id) ON DELETE CASCADE,
    item_id UUID REFERENCES items(id) ON DELETE RESTRICT,
    quantity NUMERIC(19, 4) NOT NULL,
    batch_number VARCHAR(100),
    serial_numbers JSONB,
    sent_quantity NUMERIC(19, 4) DEFAULT 0,
    received_quantity NUMERIC(19, 4) DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE stock_adjustments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    financial_year_id UUID REFERENCES financial_years(id) ON DELETE RESTRICT,
    voucher_id UUID REFERENCES vouchers(id) ON DELETE CASCADE,
    warehouse_id UUID REFERENCES warehouses(id) ON DELETE RESTRICT,
    adjustment_date DATE NOT NULL,
    reason VARCHAR(255) NOT NULL,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE stock_adjustment_lines (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    adjustment_id UUID REFERENCES stock_adjustments(id) ON DELETE CASCADE,
    item_id UUID REFERENCES items(id) ON DELETE RESTRICT,
    batch_number VARCHAR(100),
    expiry_date DATE,
    system_quantity NUMERIC(19, 4) NOT NULL,
    physical_quantity NUMERIC(19, 4) NOT NULL,
    difference_quantity NUMERIC(19, 4) GENERATED ALWAYS AS (physical_quantity - system_quantity) STORED,
    valuation_rate NUMERIC(19, 4),
    difference_amount NUMERIC(19, 4) GENERATED ALWAYS AS ((physical_quantity - system_quantity) * COALESCE(valuation_rate, 0)) STORED,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE stock_counting (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    financial_year_id UUID REFERENCES financial_years(id) ON DELETE RESTRICT,
    warehouse_id UUID REFERENCES warehouses(id) ON DELETE RESTRICT,
    counting_date DATE NOT NULL,
    status VARCHAR(20) DEFAULT 'DRAFT',
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE stock_counting_lines (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    counting_id UUID REFERENCES stock_counting(id) ON DELETE CASCADE,
    item_id UUID REFERENCES items(id) ON DELETE RESTRICT,
    batch_number VARCHAR(100),
    expiry_date DATE,
    system_quantity NUMERIC(19, 4) NOT NULL,
    counted_quantity NUMERIC(19, 4) NOT NULL,
    difference_quantity NUMERIC(19, 4) GENERATED ALWAYS AS (counted_quantity - system_quantity) STORED,
    valuation_rate NUMERIC(19, 4),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- MODULE P: EXPENSE MANAGEMENT
-- ============================================================

CREATE TABLE expense_categories (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    parent_id UUID REFERENCES expense_categories(id),
    ledger_id UUID REFERENCES ledgers(id) ON DELETE SET NULL,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (company_id, name)
);

CREATE TABLE expense_vouchers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    financial_year_id UUID REFERENCES financial_years(id) ON DELETE RESTRICT,
    voucher_id UUID REFERENCES vouchers(id) ON DELETE CASCADE UNIQUE,
    expense_category_id UUID REFERENCES expense_categories(id) ON DELETE RESTRICT,
    party_id UUID REFERENCES parties(id),
    amount NUMERIC(19, 4) NOT NULL,
    tax_amount NUMERIC(19, 4) DEFAULT 0,
    payment_mode_id UUID REFERENCES payment_modes(id),
    bank_account_id UUID REFERENCES bank_accounts(id),
    reference_number VARCHAR(100),
    reference_date DATE,
    narration TEXT,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- MODULE O: APPROVAL WORKFLOW TRACKING
-- ============================================================

CREATE TABLE approval_requests (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    workflow_id UUID REFERENCES approval_workflows(id) ON DELETE RESTRICT,
    voucher_id UUID REFERENCES vouchers(id) ON DELETE CASCADE,
    current_step INTEGER DEFAULT 0,
    status VARCHAR(20) DEFAULT 'PENDING', -- PENDING, APPROVED, REJECTED, CANCELLED
    requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
    requested_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMP WITH TIME ZONE
);

CREATE TABLE approval_actions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    request_id UUID REFERENCES approval_requests(id) ON DELETE CASCADE,
    step_order INTEGER NOT NULL,
    role_id UUID REFERENCES roles(id) ON DELETE RESTRICT,
    action_by UUID REFERENCES users(id) ON DELETE SET NULL,
    action VARCHAR(20) NOT NULL, -- APPROVE, REJECT, SKIP
    remarks TEXT,
    acted_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (request_id, step_order)
);

-- ============================================================
-- MODULE Q: VOUCHER REVERSAL & AUDIT
-- ============================================================

CREATE TABLE voucher_reversals (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    original_voucher_id UUID REFERENCES vouchers(id) ON DELETE RESTRICT,
    reversal_voucher_id UUID REFERENCES vouchers(id) ON DELETE RESTRICT,
    reason VARCHAR(500) NOT NULL,
    reversed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    reversed_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- MODULE S: AUDIT & SYSTEM LOGS
-- ============================================================

CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE SET NULL,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    entity_type VARCHAR(100) NOT NULL,
    entity_id UUID,
    action VARCHAR(50) NOT NULL, -- CREATE, UPDATE, DELETE, POST, CANCEL, REVERSE, APPROVE, REJECT
    old_values JSONB,
    new_values JSONB,
    ip_address INET,
    user_agent TEXT,
    request_id UUID,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE system_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE SET NULL,
    event_type VARCHAR(100) NOT NULL,
    event_data JSONB,
    severity VARCHAR(20) DEFAULT 'INFO', -- INFO, WARNING, ERROR, CRITICAL
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- MODULE T: NOTIFICATIONS
-- ============================================================

CREATE TABLE notifications (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    type VARCHAR(50) NOT NULL, -- APPROVAL_REQUEST, APPROVAL_RESULT, LOW_STOCK, SYSTEM_ALERT
    title VARCHAR(255) NOT NULL,
    message TEXT,
    entity_type VARCHAR(100),
    entity_id UUID,
    is_read BOOLEAN DEFAULT FALSE,
    read_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- INDEXES FOR PERFORMANCE
-- ============================================================

-- Company & User
CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_user_sessions_user ON user_sessions(user_id);
CREATE INDEX idx_user_sessions_token ON user_sessions(token_hash);
CREATE INDEX idx_user_companies_user ON user_companies(user_id);
CREATE INDEX idx_user_companies_company ON user_companies(company_id);
CREATE INDEX idx_roles_company ON roles(company_id);

-- Financial Years
CREATE INDEX idx_financial_years_company ON financial_years(company_id);
CREATE INDEX idx_financial_years_default ON financial_years(company_id) WHERE is_default = TRUE;

-- Parties
CREATE INDEX idx_parties_company ON parties(company_id);
CREATE INDEX idx_parties_group ON parties(group_id);
CREATE INDEX idx_parties_type ON parties(type);
CREATE INDEX idx_parties_gstin ON parties(gstin);
CREATE INDEX idx_party_addresses_party ON party_addresses(party_id);

-- Items
CREATE INDEX idx_items_company ON items(company_id);
CREATE INDEX idx_items_group ON items(group_id);
CREATE INDEX idx_items_code ON items(company_id, code);
CREATE INDEX idx_items_active ON items(company_id) WHERE is_active;

-- Warehouses
CREATE INDEX idx_warehouses_company ON warehouses(company_id);

-- Vouchers (Core Transaction Table)
CREATE INDEX idx_vouchers_company ON vouchers(company_id);
CREATE INDEX idx_vouchers_fy ON vouchers(financial_year_id);
CREATE INDEX idx_vouchers_type ON vouchers(voucher_type_id);
CREATE INDEX idx_vouchers_party ON vouchers(party_id);
CREATE INDEX idx_vouchers_date ON vouchers(date);
CREATE INDEX idx_vouchers_status ON vouchers(status);
CREATE INDEX idx_vouchers_created_by ON vouchers(created_by);
CREATE INDEX idx_vouchers_number ON vouchers(company_id, financial_year_id, voucher_type_id, voucher_number);

-- Voucher Lines
CREATE INDEX idx_voucher_lines_voucher ON voucher_lines(voucher_id);
CREATE INDEX idx_voucher_lines_item ON voucher_lines(item_id);
CREATE INDEX idx_voucher_lines_ledger ON voucher_lines(ledger_id);

-- Journal Entries (Accounting)
CREATE INDEX idx_journal_entries_voucher ON journal_entries(voucher_id);
CREATE INDEX idx_journal_entries_ledger ON journal_entries(ledger_id);
CREATE INDEX idx_journal_entries_date ON journal_entries(entry_date);
CREATE INDEX idx_journal_entries_company ON journal_entries(company_id);
CREATE INDEX idx_journal_entries_fy ON journal_entries(financial_year_id);

-- Stock
CREATE INDEX idx_stock_ledger_voucher ON stock_ledger(voucher_id);
CREATE INDEX idx_stock_ledger_item ON stock_ledger(item_id);
CREATE INDEX idx_stock_ledger_warehouse ON stock_ledger(warehouse_id);
CREATE INDEX idx_stock_ledger_date ON stock_ledger(created_at);
CREATE INDEX idx_stock_balances_item_wh ON stock_balances(item_id, warehouse_id);
CREATE INDEX idx_stock_balances_company ON stock_balances(company_id);

-- Payments & Receipts
CREATE INDEX idx_payments_voucher ON payments(voucher_id);
CREATE INDEX idx_payments_party ON payments(party_id);
CREATE INDEX idx_payment_allocations_payment ON payment_allocations(payment_id);
CREATE INDEX idx_payment_allocations_voucher ON payment_allocations(against_voucher_id);

-- Approvals
CREATE INDEX idx_approval_requests_voucher ON approval_requests(voucher_id);
CREATE INDEX idx_approval_requests_status ON approval_requests(status);

-- Audit
CREATE INDEX idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
CREATE INDEX idx_audit_logs_user ON audit_logs(user_id);
CREATE INDEX idx_audit_logs_company ON audit_logs(company_id);
CREATE INDEX idx_audit_logs_created ON audit_logs(created_at);

-- Notifications
CREATE INDEX idx_notifications_user ON notifications(user_id);
CREATE INDEX idx_notifications_read ON notifications(is_read) WHERE NOT is_read;

-- ============================================================
-- FUNCTIONS & TRIGGERS
-- ============================================================

-- Updated at trigger function
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Apply updated_at triggers
CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_companies_updated_at BEFORE UPDATE ON companies
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_company_settings_updated_at BEFORE UPDATE ON company_settings
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_warehouses_updated_at BEFORE UPDATE ON warehouses
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_parties_updated_at BEFORE UPDATE ON parties
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_items_updated_at BEFORE UPDATE ON items
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_ledgers_updated_at BEFORE UPDATE ON ledgers
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_vouchers_updated_at BEFORE UPDATE ON vouchers
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_payments_updated_at BEFORE UPDATE ON payments
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_receipts_updated_at BEFORE UPDATE ON receipts
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_stock_balances_updated_at BEFORE UPDATE ON stock_balances
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();