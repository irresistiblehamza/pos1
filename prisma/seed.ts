import "dotenv/config";
import { PrismaClient, Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL not set");
}

const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log("🌱 Starting database seed...");

  // ============================================================
  // MODULE A: AUTHENTICATION & USERS
  // ============================================================

  // Users - using upsert on email (unique)
  const adminUser = await prisma.user.upsert({
    where: { email: "admin@example.com" },
    update: {},
    create: {
      email: "admin@example.com",
      full_name: "System Administrator",
      password_hash: "5e884898da28047151d0e56f8dc6292773603d0d6aabbdd62a11ef721d1542d8",
      phone: null,
      avatar_url: null,
      is_active: true,
      is_super_admin: true,
    },
  });
  console.log("✅ User seeded:", adminUser.email);

  // ============================================================
  // MODULE B: COMPANY MANAGEMENT
  // ============================================================

  // Company - upsert on name (not unique, but we use first)
  let company = await prisma.company.findFirst({ where: { name: "Default Company" } });
  if (!company) {
    company = await prisma.company.create({
      data: {
        name: "Default Company",
        legal_name: "Default Company Pvt Ltd",
        trade_name: "Default Co",
        address: "123 Main Street",
        city: "Mumbai",
        state: "Maharashtra",
        pincode: "400001",
        country_code: "IN",
        phone: "+91-22-12345678",
        email: "contact@defaultco.com",
        gstin: "27AAAAA0000A1Z5",
        pan: "AAAAA0000A",
        business_type: "Retail",
        currency_code: "INR",
        logo_url: null,
        is_active: true,
      },
    });
  }
  console.log("✅ Company seeded:", company.name);

  // Financial Year - upsert on companyId + name
  const fy = await prisma.financialYear.upsert({
    where: { company_id_name: { company_id: company.id, name: "FY 2025-26" } },
    update: {},
    create: {
      company_id: company.id,
      name: "FY 2025-26",
      start_date: new Date("2025-04-01"),
      end_date: new Date("2026-03-31"),
      is_default: true,
      is_closed: false,
    },
  });
  console.log("✅ FinancialYear seeded:", fy.name);

  // CompanySettings - upsert on companyId (one-to-one)
  await prisma.companySettings.upsert({
    where: { company_id: company.id },
    update: {},
    create: {
      company_id: company.id,
      allow_negative_stock: false,
      auto_create_ledgers: true,
      default_warehouse_id: null,
      default_cash_ledger_id: null,
      default_bank_ledger_id: null,
      invoice_prefix: null,
      voucher_numbering_scheme: "MANUAL",
      decimal_precision: 2,
      rounding_method: "NORMAL",
    },
  });
  console.log("✅ CompanySettings seeded");

  // ============================================================
  // MODULE C: ROLES & PERMISSIONS
  // ============================================================

  // Permissions
  const permissions = [
    { code: "voucher.create", name: "Create Voucher", module: "Voucher", description: "Create new vouchers" },
    { code: "voucher.read", name: "Read Voucher", module: "Voucher", description: "View vouchers" },
    { code: "voucher.update", name: "Update Voucher", module: "Voucher", description: "Edit vouchers" },
    { code: "voucher.delete", name: "Delete Voucher", module: "Voucher", description: "Delete vouchers" },
    { code: "voucher.post", name: "Post Voucher", module: "Voucher", description: "Post vouchers to ledger" },
    { code: "voucher.approve", name: "Approve Voucher", module: "Voucher", description: "Approve vouchers" },
    { code: "party.create", name: "Create Party", module: "Party", description: "Create customers/suppliers" },
    { code: "party.read", name: "Read Party", module: "Party", description: "View parties" },
    { code: "party.update", name: "Update Party", module: "Party", description: "Edit parties" },
    { code: "item.create", name: "Create Item", module: "Item", description: "Create items" },
    { code: "item.read", name: "Read Item", module: "Item", description: "View items" },
    { code: "item.update", name: "Update Item", module: "Item", description: "Edit items" },
    { code: "payment.create", name: "Create Payment", module: "Payment", description: "Record payments" },
    { code: "payment.read", name: "Read Payment", module: "Payment", description: "View payments" },
    { code: "report.view", name: "View Reports", module: "Report", description: "Access reports" },
    { code: "admin.access", name: "Admin Access", module: "Admin", description: "Admin panel access" },
    { code: "company.settings", name: "Company Settings", module: "Company", description: "Manage company settings" },
    // Additional POS permissions for standard roles
    { code: "purchase.create", name: "Create Purchase", module: "Purchase", description: "Create purchase vouchers" },
    { code: "purchase.read", name: "Read Purchase", module: "Purchase", description: "View purchase vouchers" },
    { code: "purchase.update", name: "Update Purchase", module: "Purchase", description: "Edit purchase vouchers" },
    { code: "stock.transfer", name: "Stock Transfer", module: "Stock", description: "Transfer stock between warehouses" },
    { code: "stock.adjustment", name: "Stock Adjustment", module: "Stock", description: "Adjust stock quantities" },
    { code: "stock.counting", name: "Stock Counting", module: "Stock", description: "Perform stock counting" },
    { code: "quotation.create", name: "Create Quotation", module: "Quotation", description: "Create quotations" },
    { code: "quotation.read", name: "Read Quotation", module: "Quotation", description: "View quotations" },
    { code: "salesorder.create", name: "Create Sales Order", module: "SalesOrder", description: "Create sales orders" },
    { code: "salesorder.read", name: "Read Sales Order", module: "SalesOrder", description: "View sales orders" },
    { code: "cash.register", name: "Cash Register", module: "CashRegister", description: "Operate cash register" },
  ];

  const createdPermissions: Record<string, string> = {};
  for (const perm of permissions) {
    const p = await prisma.permission.upsert({
      where: { code: perm.code },
      update: {},
      create: perm,
    });
    createdPermissions[perm.code] = p.id;
  }
  console.log("✅ Permissions seeded:", permissions.length);

  // Roles
  const adminRole = await prisma.role.upsert({
    where: { company_id_name: { company_id: company.id, name: "Administrator" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Administrator",
      description: "Full system access",
      is_system: true,
    },
  });

  const accountantRole = await prisma.role.upsert({
    where: { company_id_name: { company_id: company.id, name: "Accountant" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Accountant",
      description: "Accounting operations",
      is_system: true,
    },
  });

  const salesRole = await prisma.role.upsert({
    where: { company_id_name: { company_id: company.id, name: "Sales User" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Sales User",
      description: "Sales operations",
      is_system: true,
    },
  });

  // Standard POS Roles
  const adminRolePOS = await prisma.role.upsert({
    where: { company_id_name: { company_id: company.id, name: "Admin" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Admin",
      description: "Full system access - all permissions",
      is_system: true,
    },
  });

  const managerRole = await prisma.role.upsert({
    where: { company_id_name: { company_id: company.id, name: "Manager" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Manager",
      description: "Purchase/Sales operations, voucher approval/posting, stock transfer/adjustment/loss, masters and reports. No user/role/company settings management",
      is_system: true,
    },
  });

  const cashierRole = await prisma.role.upsert({
    where: { company_id_name: { company_id: company.id, name: "Cashier" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Cashier",
      description: "Sales billing/posting, receipts/payments, party/item viewing, own cash-register operations. No Purchase, stock adjustment, approvals, user management",
      is_system: true,
    },
  });

  const salesmanRole = await prisma.role.upsert({
    where: { company_id_name: { company_id: company.id, name: "Salesman" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Salesman",
      description: "Item/stock viewing, quotations, sales orders, draft Sales creation. No posting, approval, payment collection, stock modification",
      is_system: true,
    },
  });
  console.log("✅ Roles seeded: 7");

  // RolePermissions - assign all permissions to admin
  for (const permId of Object.values(createdPermissions)) {
    await prisma.rolePermission.upsert({
      where: { role_id_permission_id: { role_id: adminRole.id, permission_id: permId } },
      update: {},
      create: { role_id: adminRole.id, permission_id: permId },
    });
  }
  // Accountant gets financial permissions
  for (const code of ["voucher.create", "voucher.read", "voucher.update", "voucher.post", "party.read", "item.read", "payment.create", "payment.read", "report.view"]) {
    await prisma.rolePermission.upsert({
      where: { role_id_permission_id: { role_id: accountantRole.id, permission_id: createdPermissions[code] } },
      update: {},
      create: { role_id: accountantRole.id, permission_id: createdPermissions[code] },
    });
  }
  // Sales gets sales permissions
  for (const code of ["voucher.create", "voucher.read", "party.create", "party.read", "party.update", "item.read", "payment.create", "payment.read"]) {
    await prisma.rolePermission.upsert({
      where: { role_id_permission_id: { role_id: salesRole.id, permission_id: createdPermissions[code] } },
      update: {},
      create: { role_id: salesRole.id, permission_id: createdPermissions[code] },
    });
  }

  // Admin (POS) - All permissions
  for (const permId of Object.values(createdPermissions)) {
    await prisma.rolePermission.upsert({
      where: { role_id_permission_id: { role_id: adminRolePOS.id, permission_id: permId } },
      update: {},
      create: { role_id: adminRolePOS.id, permission_id: permId },
    });
  }

  // Manager - Purchase/Sales operations, voucher approval/posting, stock transfer/adjustment/loss, masters and reports
  // No user/role/company settings management (no admin.access)
  const managerPermissions = [
    "voucher.create", "voucher.read", "voucher.update", "voucher.delete", "voucher.post", "voucher.approve",
    "purchase.create", "purchase.read", "purchase.update",
    "party.create", "party.read", "party.update",
    "item.create", "item.read", "item.update",
    "payment.create", "payment.read",
    "stock.transfer", "stock.adjustment", "stock.counting",
    "quotation.create", "quotation.read",
    "salesorder.create", "salesorder.read",
    "report.view",
  ];
  for (const code of managerPermissions) {
    await prisma.rolePermission.upsert({
      where: { role_id_permission_id: { role_id: managerRole.id, permission_id: createdPermissions[code] } },
      update: {},
      create: { role_id: managerRole.id, permission_id: createdPermissions[code] },
    });
  }

  // Cashier - Sales billing/posting, receipts/payments, party/item viewing, own cash-register operations
  // No Purchase, stock adjustment, approvals, user management
  const cashierPermissions = [
    "voucher.create", "voucher.read", "voucher.post",
    "party.read", "party.update",
    "item.read",
    "payment.create", "payment.read",
    "salesorder.read",
    "cash.register",
    "report.view",
  ];
  for (const code of cashierPermissions) {
    await prisma.rolePermission.upsert({
      where: { role_id_permission_id: { role_id: cashierRole.id, permission_id: createdPermissions[code] } },
      update: {},
      create: { role_id: cashierRole.id, permission_id: createdPermissions[code] },
    });
  }

  // Salesman - Item/stock viewing, quotations, sales orders, draft Sales creation
  // No posting, approval, payment collection, stock modification
  const salesmanPermissions = [
    "voucher.create", "voucher.read",
    "party.read",
    "item.read",
    "quotation.create", "quotation.read",
    "salesorder.create", "salesorder.read",
  ];
  for (const code of salesmanPermissions) {
    await prisma.rolePermission.upsert({
      where: { role_id_permission_id: { role_id: salesmanRole.id, permission_id: createdPermissions[code] } },
      update: {},
      create: { role_id: salesmanRole.id, permission_id: createdPermissions[code] },
    });
  }

  console.log("✅ RolePermissions seeded");

  // UserCompanies - link admin to company with admin role
  await prisma.userCompany.upsert({
    where: { user_id_company_id: { user_id: adminUser.id, company_id: company.id } },
    update: {},
    create: {
      user_id: adminUser.id,
      company_id: company.id,
      role_id: adminRole.id,
      is_default: true,
    },
  });
  console.log("✅ UserCompany seeded");

  // ============================================================
  // MODULE D: DOCUMENT SEQUENCES & VOUCHER TYPES
  // ============================================================

  // Voucher Types - match actual schema: code, name, category, isActive, requiresApproval, affectsStock, affectsAccounts, defaultNarration
  const voucherTypes = [
    { company_id: company.id, code: "JOURNAL", name: "Journal", category: "JOURNAL", is_active: true, requires_approval: false, affects_stock: false, affects_accounts: true, default_narration: null },
    { company_id: company.id, code: "PAYMENT", name: "Payment", category: "PAYMENT", is_active: true, requires_approval: false, affects_stock: false, affects_accounts: true, default_narration: null },
    { company_id: company.id, code: "RECEIPT", name: "Receipt", category: "RECEIPT", is_active: true, requires_approval: false, affects_stock: false, affects_accounts: true, default_narration: null },
    { company_id: company.id, code: "STOCK_TRANSFER", name: "Stock Transfer", category: "STOCK", is_active: true, requires_approval: false, affects_stock: true, affects_accounts: false, default_narration: null },
    { company_id: company.id, code: "STOCK_ADJUSTMENT", name: "Stock Adjustment", category: "STOCK", is_active: true, requires_approval: false, affects_stock: true, affects_accounts: true, default_narration: null },
    { company_id: company.id, code: "STOCK_COUNTING", name: "Stock Counting", category: "STOCK", is_active: true, requires_approval: false, affects_stock: true, affects_accounts: false, default_narration: null },
    { company_id: company.id, code: "EXPENSE", name: "Expense", category: "JOURNAL", is_active: true, requires_approval: false, affects_stock: false, affects_accounts: true, default_narration: null },
    { company_id: company.id, code: "PURCHASE", name: "Purchase", category: "PURCHASE", is_active: true, requires_approval: false, affects_stock: true, affects_accounts: true, default_narration: null },
    { company_id: company.id, code: "RECEIPT_NOTE", name: "Receipt Note", category: "PURCHASE", is_active: true, requires_approval: false, affects_stock: true, affects_accounts: true, default_narration: null },
    { company_id: company.id, code: "SALES", name: "Sales", category: "SALES", is_active: true, requires_approval: false, affects_stock: true, affects_accounts: true, default_narration: null },
  ];

  const createdVoucherTypes: Record<string, string> = {};
  for (const vt of voucherTypes) {
    const v = await prisma.voucherType.upsert({
      where: { company_id_code: { company_id: company.id, code: vt.code } },
      update: {},
      create: vt,
    });
    createdVoucherTypes[vt.code] = v.id;
  }
  console.log("✅ VoucherTypes seeded:", voucherTypes.length);

  // Document Sequences - voucherType is required (non-nullable, but it's a string field not voucherTypeId)
  const seqs = [
    { company_id: company.id, financial_year_id: fy.id, voucher_type: "JOURNAL", prefix: "JV", suffix: null, current_number: 0, padding_length: 6, reset_yearly: true, is_active: true },
    { company_id: company.id, financial_year_id: fy.id, voucher_type: "PAYMENT", prefix: "PV", suffix: null, current_number: 0, padding_length: 6, reset_yearly: true, is_active: true },
    { company_id: company.id, financial_year_id: fy.id, voucher_type: "RECEIPT", prefix: "RV", suffix: null, current_number: 0, padding_length: 6, reset_yearly: true, is_active: true },
    { company_id: company.id, financial_year_id: fy.id, voucher_type: "STOCK_TRANSFER", prefix: "ST", suffix: null, current_number: 0, padding_length: 6, reset_yearly: true, is_active: true },
    { company_id: company.id, financial_year_id: fy.id, voucher_type: "STOCK_ADJUSTMENT", prefix: "SA", suffix: null, current_number: 0, padding_length: 6, reset_yearly: true, is_active: true },
    { company_id: company.id, financial_year_id: fy.id, voucher_type: "STOCK_COUNTING", prefix: "SC", suffix: null, current_number: 0, padding_length: 6, reset_yearly: true, is_active: true },
    { company_id: company.id, financial_year_id: fy.id, voucher_type: "EXPENSE", prefix: "EV", suffix: null, current_number: 0, padding_length: 6, reset_yearly: true, is_active: true },
    { company_id: company.id, financial_year_id: fy.id, voucher_type: "PURCHASE", prefix: "PU", suffix: null, current_number: 0, padding_length: 6, reset_yearly: true, is_active: true },
    { company_id: company.id, financial_year_id: fy.id, voucher_type: "RECEIPT_NOTE", prefix: "RN", suffix: null, current_number: 0, padding_length: 6, reset_yearly: true, is_active: true },
    { company_id: company.id, financial_year_id: fy.id, voucher_type: "SALES", prefix: "SI", suffix: null, current_number: 0, padding_length: 6, reset_yearly: true, is_active: true },
  ];

  const createdSeqs: Record<string, string> = {};
  for (const seq of seqs) {
    // DocumentSequence has unique constraint on [company_id, financial_year_id, voucher_type]
    const s = await prisma.documentSequence.upsert({
      where: { company_id_financial_year_id_voucher_type: { company_id: company.id, financial_year_id: fy.id, voucher_type: seq.voucher_type } },
      update: {},
      create: seq,
    });
    createdSeqs[seq.prefix] = s.id;
  }
  console.log("✅ DocumentSequences seeded:", seqs.length);

  // ============================================================
  // MODULE E: APPROVAL WORKFLOWS
  // ============================================================

  // ApprovalWorkflow has no unique constraint on [company_id, name], use findFirst + create pattern
  let workflow = await prisma.approvalWorkflow.findFirst({
    where: { company_id: company.id, name: "Standard Approval" },
  });
  if (!workflow) {
    workflow = await prisma.approvalWorkflow.create({
      data: {
        company_id: company.id,
        name: "Standard Approval",
        voucher_type_id: createdVoucherTypes["JOURNAL"],
        condition_expression: null,
        is_active: true,
      },
    });
  }

  await prisma.approvalStep.upsert({
    where: { workflow_id_step_order: { workflow_id: workflow.id, step_order: 1 } },
    update: {},
    create: {
      workflow_id: workflow.id,
      step_order: 1,
      role_id: adminRole.id,
      can_skip: false,
    },
  });
  console.log("✅ ApprovalWorkflow seeded");

  // ============================================================
  // MODULE F: WAREHOUSES
  // ============================================================

  const mainWarehouse = await prisma.warehouse.upsert({
    where: { company_id_code: { company_id: company.id, code: "MAIN" } },
    update: {},
    create: {
      company_id: company.id,
      code: "MAIN",
      name: "Main Warehouse",
      address: "123 Storage Lane",
      city: "Mumbai",
      state: "Maharashtra",
      pincode: "400001",
      contact_person: "Warehouse Manager",
      contact_phone: "+91-22-87654321",
      contact_email: "warehouse@defaultco.com",
      is_default: true,
      is_active: true,
    },
  });

  const branchWarehouse = await prisma.warehouse.upsert({
    where: { company_id_code: { company_id: company.id, code: "BRANCH" } },
    update: {},
    create: {
      company_id: company.id,
      code: "BRANCH",
      name: "Branch Warehouse",
      address: "456 Branch Road",
      city: "Pune",
      state: "Maharashtra",
      pincode: "411001",
      contact_person: "Branch Manager",
      contact_phone: "+91-20-11223344",
      contact_email: "branch@defaultco.com",
      is_default: false,
      is_active: true,
    },
  });
  console.log("✅ Warehouses seeded: 2");

  // ============================================================
  // MODULE G: PARTIES (Customers & Suppliers)
  // ============================================================

  // Party Groups - match actual schema: name, parentId, nature, isSystem (NO code field)
  const customerGroup = await prisma.partyGroup.upsert({
    where: { company_id_name: { company_id: company.id, name: "Customers" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Customers",
      parent_id: null,
      nature: "CUSTOMER",
      is_system: false,
    },
  });

  const supplierGroup = await prisma.partyGroup.upsert({
    where: { company_id_name: { company_id: company.id, name: "Suppliers" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Suppliers",
      parent_id: null,
      nature: "SUPPLIER",
      is_system: false,
    },
  });
  console.log("✅ PartyGroups seeded: 2");

  // Parties - match actual schema: name, alias, type, groupId, gstin, pan, address, city, state, pincode, countryCode, phone, mobile, email, contactPerson, creditLimit, creditDays, openingBalance, openingBalanceType, priceCategoryId, isActive (NO code field!)
  // Party has no unique constraint on [companyId, name], use findFirst + create pattern
  let customer = await prisma.party.findFirst({
    where: { company_id: company.id, name: "ABC Enterprises" },
  });
  if (!customer) {
    customer = await prisma.party.create({
      data: {
        company_id: company.id,
        name: "ABC Enterprises",
        alias: "ABC",
        type: "CUSTOMER",
        group_id: customerGroup.id,
        gstin: "27ABCDE1234F1Z5",
        pan: "ABCDE1234F",
        address: "456 Customer Street",
        city: "Mumbai",
        state: "Maharashtra",
        pincode: "400050",
        country_code: "IN",
        phone: "+91-22-22334455",
        mobile: "+91-9876543210",
        email: "sales@abc.com",
        contact_person: "John Doe",
        credit_limit: new Prisma.Decimal(500000),
        credit_days: 30,
        opening_balance: new Prisma.Decimal(0),
        opening_balance_type: "DR",
        price_category_id: null,
        is_active: true,
      },
    });
  }

  let supplier = await prisma.party.findFirst({
    where: { company_id: company.id, name: "XYZ Suppliers Ltd" },
  });
  if (!supplier) {
    supplier = await prisma.party.create({
      data: {
        company_id: company.id,
        name: "XYZ Suppliers Ltd",
        alias: "XYZ",
        type: "SUPPLIER",
        group_id: supplierGroup.id,
        gstin: "27FGHIJ5678K2Z6",
        pan: "FGHIJ5678K",
        address: "789 Supplier Avenue",
        city: "Pune",
        state: "Maharashtra",
        pincode: "411020",
        country_code: "IN",
        phone: "+91-20-33445566",
        mobile: "+91-9988776655",
        email: "orders@xyz.com",
        contact_person: "Jane Smith",
        credit_limit: new Prisma.Decimal(200000),
        credit_days: 45,
        opening_balance: new Prisma.Decimal(0),
        opening_balance_type: "CR",
        price_category_id: null,
        is_active: true,
      },
    });
  }
  console.log("✅ Parties seeded: 2");

  // Party Addresses - match actual schema: partyId, addressType, name, address, city, state, pincode, countryCode, phone, contactPerson, isDefault (NO addressLine1, addressLine2)
  // PartyAddress has no unique constraint on [partyId, addressType], use findFirst + create pattern
  let custBillingAddr = await prisma.partyAddress.findFirst({
    where: { party_id: customer.id, address_type: "BILLING" },
  });
  if (!custBillingAddr) {
    custBillingAddr = await prisma.partyAddress.create({
      data: {
        party_id: customer.id,
        address_type: "BILLING",
        name: "Billing Address",
        address: "456 Customer Street, Business District",
        city: "Mumbai",
        state: "Maharashtra",
        pincode: "400050",
        country_code: "IN",
        phone: "+91-22-22334455",
        contact_person: "John Doe",
        is_default: true,
      },
    });
  }

  let suppBillingAddr = await prisma.partyAddress.findFirst({
    where: { party_id: supplier.id, address_type: "BILLING" },
  });
  if (!suppBillingAddr) {
    suppBillingAddr = await prisma.partyAddress.create({
      data: {
        party_id: supplier.id,
        address_type: "BILLING",
        name: "Billing Address",
        address: "789 Supplier Avenue, Industrial Area",
        city: "Pune",
        state: "Maharashtra",
        pincode: "411020",
        country_code: "IN",
        phone: "+91-20-33445566",
        contact_person: "Jane Smith",
        is_default: true,
      },
    });
  }
  console.log("✅ PartyAddresses seeded: 2");

  // Party Contacts - no unique constraint, use findFirst + create pattern
  let custContact = await prisma.partyContact.findFirst({
    where: { party_id: customer.id, email: "john@abc.com" },
  });
  if (!custContact) {
    custContact = await prisma.partyContact.create({
      data: {
        party_id: customer.id,
        name: "John Doe",
        designation: "Purchase Manager",
        phone: "+91-22-22334455",
        mobile: "+91-9876543210",
        email: "john@abc.com",
        is_primary: true,
      },
    });
  }

  let suppContact = await prisma.partyContact.findFirst({
    where: { party_id: supplier.id, email: "jane@xyz.com" },
  });
  if (!suppContact) {
    suppContact = await prisma.partyContact.create({
      data: {
        party_id: supplier.id,
        name: "Jane Smith",
        designation: "Sales Manager",
        phone: "+91-20-33445566",
        mobile: "+91-9988776655",
        email: "jane@xyz.com",
        is_primary: true,
      },
    });
  }
  console.log("✅ PartyContacts seeded: 2");

  // ============================================================
  // MODULE H: ITEMS & INVENTORY
  // ============================================================

  // Item Groups - match actual schema: name, parentId, description, isSystem (NO code field)
  const electronicsGroup = await prisma.itemGroup.upsert({
    where: { company_id_name: { company_id: company.id, name: "Electronics" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Electronics",
      parent_id: null,
      description: "Electronic items",
      is_system: false,
    },
  });

  const accessoriesGroup = await prisma.itemGroup.upsert({
    where: { company_id_name: { company_id: company.id, name: "Accessories" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Accessories",
      parent_id: electronicsGroup.id,
      description: "Accessory items",
      is_system: false,
    },
  });
  console.log("✅ ItemGroups seeded: 2");

  // Units - match actual schema: code, name, symbol, isBase (NO decimals field)
  const pcsUnit = await prisma.unit.upsert({
    where: { company_id_code: { company_id: company.id, code: "PCS" } },
    update: {},
    create: {
      company_id: company.id,
      code: "PCS",
      name: "Pieces",
      symbol: "pcs",
      is_base: true,
    },
  });

  const boxUnit = await prisma.unit.upsert({
    where: { company_id_code: { company_id: company.id, code: "BOX" } },
    update: {},
    create: {
      company_id: company.id,
      code: "BOX",
      name: "Box",
      symbol: "box",
      is_base: false,
    },
  });

  const meterUnit = await prisma.unit.upsert({
    where: { company_id_code: { company_id: company.id, code: "MTR" } },
    update: {},
    create: {
      company_id: company.id,
      code: "MTR",
      name: "Meter",
      symbol: "m",
      is_base: true,
    },
  });
  console.log("✅ Units seeded: 3");

  // Unit Conversions - match actual schema: companyId, fromUnitId, toUnitId, multiplier
  await prisma.unitConversion.upsert({
    where: { company_id_from_unit_id_to_unit_id: { company_id: company.id, from_unit_id: boxUnit.id, to_unit_id: pcsUnit.id } },
    update: {},
    create: {
      company_id: company.id,
      from_unit_id: boxUnit.id,
      to_unit_id: pcsUnit.id,
      multiplier: new Prisma.Decimal(10),
    },
  });
  console.log("✅ UnitConversions seeded: 1");

  // Tax Rates - match actual schema: name, rate, taxType, hsnSacCode, description, isActive, effectiveFrom, effectiveTo (NO code field)
  // TaxRate has no unique constraint, use findFirst + create pattern
  let gst5 = await prisma.taxRate.findFirst({
    where: { company_id: company.id, name: "GST 5%" },
  });
  if (!gst5) {
    gst5 = await prisma.taxRate.create({
      data: {
        company_id: company.id,
        name: "GST 5%",
        rate: new Prisma.Decimal(5),
        tax_type: "CGST",
        hsn_sac_code: null,
        description: "GST 5%",
        is_active: true,
        effective_from: new Date("2025-04-01"),
        effective_to: null,
      },
    });
  }

  let gst12 = await prisma.taxRate.findFirst({
    where: { company_id: company.id, name: "GST 12%" },
  });
  if (!gst12) {
    gst12 = await prisma.taxRate.create({
      data: {
        company_id: company.id,
        name: "GST 12%",
        rate: new Prisma.Decimal(12),
        tax_type: "CGST",
        hsn_sac_code: null,
        description: "GST 12%",
        is_active: true,
        effective_from: new Date("2025-04-01"),
        effective_to: null,
      },
    });
  }

  let gst18 = await prisma.taxRate.findFirst({
    where: { company_id: company.id, name: "GST 18%" },
  });
  if (!gst18) {
    gst18 = await prisma.taxRate.create({
      data: {
        company_id: company.id,
        name: "GST 18%",
        rate: new Prisma.Decimal(18),
        tax_type: "CGST",
        hsn_sac_code: null,
        description: "GST 18%",
        is_active: true,
        effective_from: new Date("2025-04-01"),
        effective_to: null,
      },
    });
  }

  let gst28 = await prisma.taxRate.findFirst({
    where: { company_id: company.id, name: "GST 28%" },
  });
  if (!gst28) {
    gst28 = await prisma.taxRate.create({
      data: {
        company_id: company.id,
        name: "GST 28%",
        rate: new Prisma.Decimal(28),
        tax_type: "CGST",
        hsn_sac_code: null,
        description: "GST 28%",
        is_active: true,
        effective_from: new Date("2025-04-01"),
        effective_to: null,
      },
    });
  }
  console.log("✅ TaxRates seeded: 4");

  // Tax Groups - match actual schema: name, description, isActive (NO code field)
  const taxGroup = await prisma.taxGroup.upsert({
    where: { company_id_name: { company_id: company.id, name: "Standard GST" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Standard GST",
      description: "Standard GST group for 18% items",
      is_active: true,
    },
  });

  await prisma.taxGroupRate.upsert({
    where: { tax_group_id_tax_rate_id: { tax_group_id: taxGroup.id, tax_rate_id: gst18.id } },
    update: {},
    create: {
      tax_group_id: taxGroup.id,
      tax_rate_id: gst18.id,
    },
  });
  console.log("✅ TaxGroups seeded: 1");

  // Brands - match actual schema: name, description, isActive (NO code field)
  const brand = await prisma.brand.upsert({
    where: { company_id_name: { company_id: company.id, name: "Demo Brand" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Demo Brand",
      description: "Demo brand for testing",
      is_active: true,
    },
  });
  console.log("✅ Brands seeded: 1");

  // Items - match actual schema: companyId, groupId, unitId, alternateUnitId, taxGroupId, brandId, code?, name, alias?, description?, itemType, isBatchTracked, isSerialTracked, hasExpiry, reorderLevel, reorderQuantity, standardRate, standardPurchaseRate, openingStock, openingRate, openingWarehouseId, isActive
  const item1 = await prisma.item.upsert({
    where: { company_id_code: { company_id: company.id, code: "ITEM001" } },
    update: {},
    create: {
      company_id: company.id,
      code: "ITEM001",
      name: "Wireless Mouse",
      alias: "WM001",
      description: "Wireless optical mouse",
      item_type: "PRODUCT",
      group_id: accessoriesGroup.id,
      unit_id: pcsUnit.id,
      alternate_unit_id: null,
      tax_group_id: taxGroup.id,
      brand_id: brand.id,
      is_batch_tracked: false,
      is_serial_tracked: false,
      has_expiry: false,
      reorder_level: new Prisma.Decimal(10),
      reorder_quantity: new Prisma.Decimal(50),
      standard_rate: new Prisma.Decimal(500),
      standard_purchase_rate: new Prisma.Decimal(300),
      opening_stock: new Prisma.Decimal(100),
      opening_rate: new Prisma.Decimal(300),
      opening_warehouse_id: mainWarehouse.id,
      is_active: true,
    },
  });

  const item2 = await prisma.item.upsert({
    where: { company_id_code: { company_id: company.id, code: "ITEM002" } },
    update: {},
    create: {
      company_id: company.id,
      code: "ITEM002",
      name: "USB Keyboard",
      alias: "KB001",
      description: "Wired USB keyboard",
      item_type: "PRODUCT",
      group_id: accessoriesGroup.id,
      unit_id: pcsUnit.id,
      alternate_unit_id: null,
      tax_group_id: taxGroup.id,
      brand_id: brand.id,
      is_batch_tracked: false,
      is_serial_tracked: false,
      has_expiry: false,
      reorder_level: new Prisma.Decimal(5),
      reorder_quantity: new Prisma.Decimal(20),
      standard_rate: new Prisma.Decimal(800),
      standard_purchase_rate: new Prisma.Decimal(500),
      opening_stock: new Prisma.Decimal(50),
      opening_rate: new Prisma.Decimal(500),
      opening_warehouse_id: mainWarehouse.id,
      is_active: true,
    },
  });
  console.log("✅ Items seeded: 2");

  // Item Price Lists - match actual schema: name, priceType, isDefault, isActive (NO code field)
  // Fixed A-Z price categories: Standard Price List = A, create B-Z per company
  const standardPriceList = await prisma.itemPriceList.upsert({
    where: { company_id_name: { company_id: company.id, name: "Standard Price List" } },
    update: {
      category_code: "A",
    },
    create: {
      company_id: company.id,
      name: "Standard Price List",
      price_type: "SALES",
      is_default: true,
      is_active: true,
      category_code: "A",
    },
  });

  // Create categories B-Z for this company (idempotent by category_code)
  const categoriesCreated: string[] = [];
  const categoriesSkipped: string[] = [];
  for (let i = 1; i < 26; i++) {
    const code = String.fromCharCode(65 + i); // B=66, C=67, ..., Z=90
    const name = `Price Category ${code}`;
    const existing = await prisma.itemPriceList.findUnique({
      where: { company_id_category_code: { company_id: company.id, category_code: code } },
    });
    if (existing) {
      categoriesSkipped.push(code);
      continue;
    }
    await prisma.itemPriceList.create({
      data: {
        company_id: company.id,
        name,
        price_type: "SALES",
        is_default: false,
        is_active: true,
        category_code: code,
      },
    });
    categoriesCreated.push(code);
  }

  const allCategories = await prisma.itemPriceList.findMany({
    where: { company_id: company.id },
    select: { category_code: true, name: true },
    orderBy: { category_code: "asc" },
  });
  console.log(`✅ ItemPriceList categories for ${company.name}: ${allCategories.length} total (created: ${categoriesCreated.length}, skipped: ${categoriesSkipped.length})`);
  console.log(`   Categories: ${allCategories.map(c => `${c.category_code}=${c.name}`).join(", ")}`);

  // Check for conflicts - if Standard Price List didn't get category A or duplicates exist
  const standardWithA = await prisma.itemPriceList.findFirst({
    where: { company_id: company.id, name: "Standard Price List", category_code: "A" },
  });
  if (!standardWithA) {
    throw new Error(`Conflict: Standard Price List not mapped to category A for company ${company.id}`);
  }

  // Item Prices - match actual schema: companyId, priceListId, itemId, rate, effectiveFrom, effectiveTo
  await prisma.itemPrice.upsert({
    where: { price_list_id_item_id_effective_from: { price_list_id: standardPriceList.id, item_id: item1.id, effective_from: new Date("2025-04-01") } },
    update: {},
    create: {
      company_id: company.id,
      price_list_id: standardPriceList.id,
      item_id: item1.id,
      rate: new Prisma.Decimal(550),
      effective_from: new Date("2025-04-01"),
      effective_to: null,
    },
  });

  await prisma.itemPrice.upsert({
    where: { price_list_id_item_id_effective_from: { price_list_id: standardPriceList.id, item_id: item2.id, effective_from: new Date("2025-04-01") } },
    update: {},
    create: {
      company_id: company.id,
      price_list_id: standardPriceList.id,
      item_id: item2.id,
      rate: new Prisma.Decimal(850),
      effective_from: new Date("2025-04-01"),
      effective_to: null,
    },
  });
  console.log("✅ ItemPrices seeded: 2");

  // ============================================================
  // MODULE I: ACCOUNTING (Chart of Accounts)
  // ============================================================

  // Account Groups - match actual schema: name, parentId, nature, affectsGrossProfit, isSystem, sortOrder (NO code field)
  const groupAssets = await prisma.accountGroup.upsert({
    where: { company_id_name: { company_id: company.id, name: "Assets" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Assets",
      parent_id: null,
      nature: "ASSET",
      affects_gross_profit: false,
      is_system: false,
      sort_order: 1,
    },
  });

  const groupLiabilities = await prisma.accountGroup.upsert({
    where: { company_id_name: { company_id: company.id, name: "Liabilities" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Liabilities",
      parent_id: null,
      nature: "LIABILITY",
      affects_gross_profit: false,
      is_system: false,
      sort_order: 2,
    },
  });

  const groupIncome = await prisma.accountGroup.upsert({
    where: { company_id_name: { company_id: company.id, name: "Income" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Income",
      parent_id: null,
      nature: "REVENUE",
      affects_gross_profit: true,
      is_system: false,
      sort_order: 3,
    },
  });

  const groupExpenses = await prisma.accountGroup.upsert({
    where: { company_id_name: { company_id: company.id, name: "Expenses" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Expenses",
      parent_id: null,
      nature: "EXPENSE",
      affects_gross_profit: true,
      is_system: false,
      sort_order: 4,
    },
  });

  const groupCurrentAssets = await prisma.accountGroup.upsert({
    where: { company_id_name: { company_id: company.id, name: "Current Assets" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Current Assets",
      parent_id: groupAssets.id,
      nature: "ASSET",
      affects_gross_profit: false,
      is_system: false,
      sort_order: 5,
    },
  });

  const groupCurrentLiabilities = await prisma.accountGroup.upsert({
    where: { company_id_name: { company_id: company.id, name: "Current Liabilities" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Current Liabilities",
      parent_id: groupLiabilities.id,
      nature: "LIABILITY",
      affects_gross_profit: false,
      is_system: false,
      sort_order: 6,
    },
  });

  const groupDirectIncome = await prisma.accountGroup.upsert({
    where: { company_id_name: { company_id: company.id, name: "Direct Income" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Direct Income",
      parent_id: groupIncome.id,
      nature: "REVENUE",
      affects_gross_profit: true,
      is_system: false,
      sort_order: 7,
    },
  });

  const groupIndirectExpenses = await prisma.accountGroup.upsert({
    where: { company_id_name: { company_id: company.id, name: "Indirect Expenses" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Indirect Expenses",
      parent_id: groupExpenses.id,
      nature: "EXPENSE",
      affects_gross_profit: true,
      is_system: false,
      sort_order: 8,
    },
  });
  console.log("✅ AccountGroups seeded: 8");

  // Ledgers - match actual schema: name, alias?, groupId, openingBalance, openingBalanceType, gstin?, pan?, address?, city?, state?, pincode?, phone?, email?, contactPerson?, creditLimit, creditDays, isBank, isCash, isSystem, isActive (NO code field!)
  const cashLedger = await prisma.ledger.upsert({
    where: { company_id_name: { company_id: company.id, name: "Cash in Hand" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Cash in Hand",
      alias: "CASH",
      group_id: groupCurrentAssets.id,
      opening_balance: new Prisma.Decimal(10000),
      opening_balance_type: "DR",
      gstin: null,
      pan: null,
      address: null,
      city: null,
      state: null,
      pincode: null,
      phone: null,
      email: null,
      contact_person: null,
      credit_limit: new Prisma.Decimal(0),
      credit_days: 0,
      is_bank: false,
      is_cash: true,
      is_system: false,
      is_active: true,
    },
  });

  const bankLedger = await prisma.ledger.upsert({
    where: { company_id_name: { company_id: company.id, name: "Bank Account" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Bank Account",
      alias: "BANK",
      group_id: groupCurrentAssets.id,
      opening_balance: new Prisma.Decimal(50000),
      opening_balance_type: "DR",
      gstin: null,
      pan: null,
      address: null,
      city: null,
      state: null,
      pincode: null,
      phone: null,
      email: null,
      contact_person: null,
      credit_limit: new Prisma.Decimal(0),
      credit_days: 0,
      is_bank: true,
      is_cash: false,
      is_system: false,
      is_active: true,
    },
  });

  const customerLedger = await prisma.ledger.upsert({
    where: { company_id_name: { company_id: company.id, name: "ABC Enterprises" } },
    update: {},
    create: {
      company_id: company.id,
      name: "ABC Enterprises",
      alias: "CUST001",
      group_id: groupCurrentAssets.id,
      opening_balance: new Prisma.Decimal(0),
      opening_balance_type: "DR",
      gstin: "27ABCDE1234F1Z5",
      pan: "ABCDE1234F",
      address: "456 Customer Street",
      city: "Mumbai",
      state: "Maharashtra",
      pincode: "400050",
      phone: "+91-22-22334455",
      email: "sales@abc.com",
      contact_person: "John Doe",
      credit_limit: new Prisma.Decimal(500000),
      credit_days: 30,
      is_bank: false,
      is_cash: false,
      is_system: false,
      is_active: true,
    },
  });

  const supplierLedger = await prisma.ledger.upsert({
    where: { company_id_name: { company_id: company.id, name: "XYZ Suppliers Ltd" } },
    update: {},
    create: {
      company_id: company.id,
      name: "XYZ Suppliers Ltd",
      alias: "SUPP001",
      group_id: groupCurrentLiabilities.id,
      opening_balance: new Prisma.Decimal(0),
      opening_balance_type: "CR",
      gstin: "27FGHIJ5678K2Z6",
      pan: "FGHIJ5678K",
      address: "789 Supplier Avenue",
      city: "Pune",
      state: "Maharashtra",
      pincode: "411020",
      phone: "+91-20-33445566",
      email: "orders@xyz.com",
      contact_person: "Jane Smith",
      credit_limit: new Prisma.Decimal(200000),
      credit_days: 45,
      is_bank: false,
      is_cash: false,
      is_system: false,
      is_active: true,
    },
  });

  const salesLedger = await prisma.ledger.upsert({
    where: { company_id_name: { company_id: company.id, name: "Sales" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Sales",
      alias: "SALES",
      group_id: groupDirectIncome.id,
      opening_balance: new Prisma.Decimal(0),
      opening_balance_type: "CR",
      gstin: null,
      pan: null,
      address: null,
      city: null,
      state: null,
      pincode: null,
      phone: null,
      email: null,
      contact_person: null,
      credit_limit: new Prisma.Decimal(0),
      credit_days: 0,
      is_bank: false,
      is_cash: false,
      is_system: false,
      is_active: true,
    },
  });

  const purchaseLedger = await prisma.ledger.upsert({
    where: { company_id_name: { company_id: company.id, name: "Purchases" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Purchases",
      alias: "PURCHASE",
      group_id: groupIndirectExpenses.id,
      opening_balance: new Prisma.Decimal(0),
      opening_balance_type: "DR",
      gstin: null,
      pan: null,
      address: null,
      city: null,
      state: null,
      pincode: null,
      phone: null,
      email: null,
      contact_person: null,
      credit_limit: new Prisma.Decimal(0),
      credit_days: 0,
      is_bank: false,
      is_cash: false,
      is_system: false,
      is_active: true,
    },
  });

  const gstOutputLedger = await prisma.ledger.upsert({
    where: { company_id_name: { company_id: company.id, name: "GST Output" } },
    update: {},
    create: {
      company_id: company.id,
      name: "GST Output",
      alias: "GST_OUTPUT",
      group_id: groupCurrentLiabilities.id,
      opening_balance: new Prisma.Decimal(0),
      opening_balance_type: "CR",
      gstin: null,
      pan: null,
      address: null,
      city: null,
      state: null,
      pincode: null,
      phone: null,
      email: null,
      contact_person: null,
      credit_limit: new Prisma.Decimal(0),
      credit_days: 0,
      is_bank: false,
      is_cash: false,
      is_system: false,
      is_active: true,
    },
  });

  const gstInputLedger = await prisma.ledger.upsert({
    where: { company_id_name: { company_id: company.id, name: "GST Input" } },
    update: {},
    create: {
      company_id: company.id,
      name: "GST Input",
      alias: "GST_INPUT",
      group_id: groupCurrentAssets.id,
      opening_balance: new Prisma.Decimal(0),
      opening_balance_type: "DR",
      gstin: null,
      pan: null,
      address: null,
      city: null,
      state: null,
      pincode: null,
      phone: null,
      email: null,
      contact_person: null,
      credit_limit: new Prisma.Decimal(0),
      credit_days: 0,
      is_bank: false,
      is_cash: false,
      is_system: false,
      is_active: true,
    },
  });
  console.log("✅ Ledgers seeded: 8");

  // ============================================================
  // MODULE J: PAYMENT MODES & BANK ACCOUNTS
  // ============================================================

  // Payment Modes - match actual schema: name, code, requiresReference, requiresBankAccount, isDefault, isActive, sortOrder
  const cashMode = await prisma.paymentMode.upsert({
    where: { company_id_code: { company_id: company.id, code: "CASH" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Cash",
      code: "CASH",
      requires_reference: false,
      requires_bank_account: false,
      is_default: true,
      is_active: true,
      sort_order: 1,
    },
  });

  const bankMode = await prisma.paymentMode.upsert({
    where: { company_id_code: { company_id: company.id, code: "BANK" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Bank Transfer",
      code: "BANK",
      requires_reference: true,
      requires_bank_account: true,
      is_default: false,
      is_active: true,
      sort_order: 2,
    },
  });

  const upiMode = await prisma.paymentMode.upsert({
    where: { company_id_code: { company_id: company.id, code: "UPI" } },
    update: {},
    create: {
      company_id: company.id,
      name: "UPI",
      code: "UPI",
      requires_reference: true,
      requires_bank_account: true,
      is_default: false,
      is_active: true,
      sort_order: 3,
    },
  });
  console.log("✅ PaymentModes seeded: 3");

  // Bank Accounts - match actual schema: ledgerId (unique), bankName, branch?, accountNumber, ifscCode?, accountType, upiId?, isDefault, isActive (NO code field!)
  const bankAccount = await prisma.bankAccount.upsert({
    where: { ledger_id: bankLedger.id },
    update: {},
    create: {
      company_id: company.id,
      ledger_id: bankLedger.id,
      bank_name: "HDFC Bank",
      branch: "Mumbai Main",
      account_number: "50200012345678",
      ifsc_code: "HDFC0000001",
      account_type: "CURRENT",
      upi_id: null,
      is_default: true,
      is_active: true,
    },
  });
  console.log("✅ BankAccounts seeded: 1");

  // ============================================================
  // MODULE K: EXPENSE CATEGORIES
  // ============================================================

  // Expense Categories - match actual schema: name, parentId, ledgerId, isActive (NO code field)
  const expCatTravel = await prisma.expenseCategory.upsert({
    where: { company_id_name: { company_id: company.id, name: "Travel Expenses" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Travel Expenses",
      parent_id: null,
      ledger_id: null,
      is_active: true,
    },
  });

  const expCatOffice = await prisma.expenseCategory.upsert({
    where: { company_id_name: { company_id: company.id, name: "Office Expenses" } },
    update: {},
    create: {
      company_id: company.id,
      name: "Office Expenses",
      parent_id: null,
      ledger_id: null,
      is_active: true,
    },
  });
  console.log("✅ ExpenseCategories seeded: 2");

  console.log("🎉 Seed completed successfully!");
}

main()
  .catch((e) => {
    console.error("❌ Seed failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });