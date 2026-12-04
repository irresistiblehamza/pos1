import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { Prisma } from '@prisma/client';
import { requirePermission } from '../middleware/auth.js';

// Voucher categories that can be posted by role
const POSTABLE_CATEGORIES: Record<string, string[]> = {
  ADMIN: ['JOURNAL', 'PAYMENT', 'RECEIPT', 'STOCK', 'PURCHASE', 'EXPENSE', 'SALES'],
  MANAGER: ['PAYMENT', 'RECEIPT', 'STOCK', 'PURCHASE', 'SALES'], // Sales outflows like purchase
  CASHIER: ['PAYMENT', 'RECEIPT', 'SALES'], // Cash operations + sales invoices
  SALESMAN: [], // Cannot post vouchers
};

// Extract role from user/company (legacy UserCompany.role_id or UserCompany.user_roles)
function extractRole(userCompany: any): string | null {
  if (userCompany?.roles?.role_id) {
    return userCompany.roles.role_id;
  }
  if (userCompany?.user_roles && userCompany.user_roles.length > 0) {
    // Take first non-null legacy role if available, else first multi-role
    const legacyRole = userCompany.user_roles.find((ur: any) => ur.roles?.role_id);
    if (legacyRole?.roles?.role_id) {
      return legacyRole.roles.role_id;
    }
    const primaryRole = userCompany.user_roles[0].roles;
    if (primaryRole?.name) {
      // Map role name to standard POs role
      if (primaryRole.name === 'Admin') return 'ADMIN';
      if (primaryRole.name === 'Manager') return 'MANAGER';
      if (primaryRole.name === 'Cashier') return 'CASHIER';
      if (primaryRole.name === 'Salesman') return 'SALESMAN';
    }
  }
  return null;
}

// Authorize voucher category based on role - Promise-based for Fastify v5
async function authorizeVoucherCategory(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  const user = request.user as { id: string; companyId: string };
  if (!user?.companyId) {
    throw new Error('User company not found');
  }

  const { id } = request.params as { id: string };

  // Fetch voucher to get its category
  const voucher = await request.server.prisma.voucher.findFirst({
    where: { id, company_id: user.companyId },
    include: { voucher_types: true },
  });

  if (!voucher || !voucher.voucher_types) {
    throw new Error('Voucher not found');
  }

  const category = voucher.voucher_types.category;

  // Fetch user's active roles
  const userCompany = await request.server.prisma.userCompany.findFirst({
    where: {
      user_id: user.id,
      company_id: user.companyId,
    },
    include: {
      roles: {
        include: {
          role_permissions: { include: { permissions: true } },
        },
      },
      user_roles: {
        include: {
          roles: {
            include: {
              role_permissions: { include: { permissions: true } },
            },
          },
        },
      },
    },
  });

  if (!userCompany) {
    throw new Error('User company not found');
  }

  const role = extractRole(userCompany);
  if (!role) {
    throw new Error('No active role found');
  }

  const allowedCategories = POSTABLE_CATEGORIES[role];
  if (
    !allowedCategories ||
    allowedCategories.length === 0 ||
    !allowedCategories.includes(category)
  ) {
    throw new Error(`Role '${role}' is not authorized to POST '${category}' vouchers`);
  }
}

const voucherQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  voucher_type_id: z.string().uuid().optional(),
  party_id: z.string().uuid().optional(),
  warehouse_id: z.string().uuid().optional(),
  from_date: z.string().datetime().optional(),
  to_date: z.string().datetime().optional(),
  status: z.enum(['DRAFT', 'POSTED', 'CANCELLED']).optional(),
  search: z.string().optional(),
  sort_by: z.enum(['voucher_number', 'date', 'total_amount', 'created_at']).default('date'),
  sort_order: z.enum(['asc', 'desc']).default('desc'),
});

const voucherLineSchema = z.object({
  id: z.string().uuid().optional(), // For updates
  ledger_id: z.string().uuid().nullable(),
  debit_amount: z.string().regex(/^\d+(\.\d{1,4})?$/).default('0'),
  credit_amount: z.string().regex(/^\d+(\.\d{1,4})?$/).default('0'),
  narration: z.string().max(255).optional(),
  // Stock tracking fields
  item_id: z.string().uuid().optional(),
  warehouse_id: z.string().uuid().optional(),
  batch_id: z.string().uuid().optional(),
  quantity: z.string().regex(/^-?\d+(\.\d{1,4})?$/).optional(),
  rate: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
  // Dimension fields
  cost_center_id: z.string().uuid().optional(),
  project_id: z.string().uuid().optional(),
}).required({ debit_amount: true, credit_amount: true });

const voucherCreateSchema = z.object({
  company_id: z.string().uuid(),
  voucher_type_id: z.string().uuid(),
  date: z.string().datetime(),
  voucher_number: z.string().max(50).optional(), // Auto-generated if not provided
  party_id: z.string().uuid().optional(),
  warehouse_id: z.string().uuid().optional(),
  reference_number: z.string().max(100).optional(),
  narration: z.string().optional(),
  status: z.enum(['DRAFT', 'POSTED']).default('DRAFT'),
  lines: z.array(voucherLineSchema).min(1, 'At least one line required'),
});

const voucherUpdateSchema = voucherCreateSchema.partial().omit({ company_id: true, date: true }).extend({
  date: z.string().datetime().optional(),
  lines: z.array(voucherLineSchema).optional(),
});

const voucherLineResponseSchema = z.object({
  id: z.string().uuid(),
  voucher_id: z.string().uuid(),
  ledger_id: z.string().uuid(),
  amount: z.instanceof(Prisma.Decimal),
  narration: z.string().nullable(),
  item_id: z.string().uuid().nullable(),
  warehouse_id: z.string().uuid().nullable(),
  batch_number: z.string().nullable(),
  quantity: z.instanceof(Prisma.Decimal).nullable(),
  rate: z.instanceof(Prisma.Decimal).nullable(),
  created_at: z.date(),
  ledger: z.object({
    id: z.string().uuid(),
    code: z.string().nullable().optional(),
    name: z.string(),
    group_id: z.string().uuid().nullable(),
  }).optional(),
  item: z.object({
    id: z.string().uuid(),
    code: z.string().nullable().optional(),
    name: z.string(),
  }).nullable().optional(),
  warehouse: z.object({
    id: z.string().uuid(),
    code: z.string().nullable(),
    name: z.string(),
  }).nullable().optional(),
  batch: z.object({
    id: z.string().uuid().nullable().optional(),
    batch_number: z.string().nullable().optional(),
    expiry_date: z.date().nullable().optional(),
  }).nullable().optional(),
});

const voucherResponseSchema = z.object({
  id: z.string().uuid(),
  company_id: z.string().uuid(),
  voucher_type_id: z.string().uuid(),
  voucher_number: z.string(),
  date: z.date(),
  party_id: z.string().uuid().nullable(),
  warehouse_id: z.string().uuid().nullable(),
  reference_number: z.string().nullable(),
  narration: z.string().nullable(),
  total_amount: z.instanceof(Prisma.Decimal),
  status: z.string(),
  posted_at: z.date().nullable(),
  posted_by: z.string().uuid().nullable(),
  cancelled_at: z.date().nullable(),
  cancelled_by: z.string().uuid().nullable(),
  created_at: z.date(),
  updated_at: z.date(),
  lines: z.array(voucherLineResponseSchema),
  voucher_type: z.object({
    id: z.string().uuid(),
    code: z.string(),
    name: z.string(),
    category: z.string(),
  }).optional(),
  party: z.object({
    id: z.string().uuid(),
    name: z.string(),
    type: z.string(),
  }).nullable().optional(),
  warehouse: z.object({
    id: z.string().uuid(),
    code: z.string().nullable(),
    name: z.string(),
  }).nullable().optional(),
});

const vouchersListResponseSchema = z.object({
  data: z.array(voucherResponseSchema),
  pagination: z.object({
    page: z.number(),
    limit: z.number(),
    total: z.number(),
    totalPages: z.number(),
  }),
});

const postResponseSchema = z.object({
  message: z.string(),
  voucher: voucherResponseSchema,
});

const cancelResponseSchema = z.object({
  message: z.string(),
  voucher: voucherResponseSchema,
});

// JSON Schema versions for Fastify v5
const voucherQueryJsonSchema = zodToJsonSchema(voucherQuerySchema, { target: 'jsonSchema7' });
const voucherCreateJsonSchema = zodToJsonSchema(voucherCreateSchema, { target: 'jsonSchema7' });
const voucherUpdateJsonSchema = zodToJsonSchema(voucherUpdateSchema, { target: 'jsonSchema7' });
const voucherLineJsonSchema = zodToJsonSchema(voucherLineSchema, { target: 'jsonSchema7' });
const voucherLineResponseJsonSchema = zodToJsonSchema(voucherLineResponseSchema, { target: 'jsonSchema7' });
const voucherResponseJsonSchema = zodToJsonSchema(voucherResponseSchema, { target: 'jsonSchema7' });
const vouchersListResponseJsonSchema = zodToJsonSchema(vouchersListResponseSchema, { target: 'jsonSchema7' });
const postResponseJsonSchema = zodToJsonSchema(postResponseSchema, { target: 'jsonSchema7' });
const cancelResponseJsonSchema = zodToJsonSchema(cancelResponseSchema, { target: 'jsonSchema7' });

export async function vouchersRoutes(app: FastifyInstance): Promise<void> {
  console.log('Voucher Create Schema:', JSON.stringify(voucherCreateJsonSchema, null, 2));

  // Helper: Map Prisma voucher to response schema format
  function mapVoucher(v: any) {
    if (!v) return v;
    return {
      ...v,
      voucher_type: v.voucher_type || v.voucher_types,
      party: v.party || v.parties,
      warehouse: v.warehouse || v.warehouses,
      lines: (v.lines || v.voucher_lines || []).map((l: any) => ({
        ...l,
        amount: l.amount !== undefined && l.amount !== null ? l.amount : new Prisma.Decimal(0),
        batch_number: l.batch_number ?? l.batch_id ?? null,
        narration: l.narration ?? l.description ?? null,
        ledger: l.ledger || l.ledgers,
        item: l.item || l.items,
        warehouse: l.warehouse || l.warehouses,
        batch: l.batch || (l.batch_number ? { id: l.batch_number, batch_number: l.batch_number, expiry_date: l.expiry_date || null } : null),
      })),
    };
  }
  // Helper: Validate voucher lines balance
  function validateBalance(lines: z.infer<typeof voucherLineSchema>[]): { valid: boolean; debitTotal: Prisma.Decimal; creditTotal: Prisma.Decimal; error?: string } {
    let debitTotal = new Prisma.Decimal(0);
    let creditTotal = new Prisma.Decimal(0);

    for (const line of lines) {
      debitTotal = debitTotal.add(new Prisma.Decimal(line.debit_amount || '0'));
      creditTotal = creditTotal.add(new Prisma.Decimal(line.credit_amount || '0'));
    }

    if (!debitTotal.equals(creditTotal)) {
      return {
        valid: false,
        debitTotal,
        creditTotal,
        error: `Debit total (${debitTotal.toString()}) does not match credit total (${creditTotal.toString()})`,
      };
    }

    return { valid: true, debitTotal, creditTotal };
  }

  // Helper: Validate stock for stock voucher types
  async function validateStock(
    tx: Prisma.TransactionClient,
    companyId: string,
    lines: z.infer<typeof voucherLineSchema>[],
    voucherTypeCategory: string,
    voucherTypeNature: string = ''
  ): Promise<{ valid: boolean; error?: string }> {
    // Only validate for stock-related voucher types (category = 'STOCK', 'PURCHASE', or 'SALES')
    if (!['STOCK', 'PURCHASE', 'SALES'].includes(voucherTypeCategory)) {
      return { valid: true };
    }

    // Check company settings for allow_negative_stock
    const companySettings = await tx.companySettings.findUnique({
      where: { company_id: companyId },
      select: { allow_negative_stock: true },
    });

    const allowNegativeStock = companySettings?.allow_negative_stock ?? false;

    for (const line of lines) {
      // Whenever a line contains an item_id, resolve that item and verify it exists
      if (line.item_id) {
        const item = await tx.item.findUnique({
          where: { id: line.item_id },
          select: { item_type: true },
        });

        // Missing item record -> error (never silently skip)
        if (!item) {
          return { valid: false, error: `Item ${line.item_id} not found` };
        }

        // NON_STOCK and SERVICE skip inventory processing entirely
        if (item.item_type === 'NON_STOCK' || item.item_type === 'SERVICE') {
          continue;
        }

        // STOCK and NULL item_type -> continue to stock validation (requires warehouse_id and quantity)
        if (line.warehouse_id && line.quantity) {
          const qty = new Prisma.Decimal(line.quantity);

          // Check stock balance - use batch_number not batch_id
          const stockBalance = await tx.stockBalance.findFirst({
            where: {
              company_id: companyId,
              item_id: line.item_id,
              warehouse_id: line.warehouse_id,
              batch_number: line.batch_id || null,
            },
          });

          if (!stockBalance) {
            if (['PURCHASE', 'RECEIPT_NOTE'].includes(voucherTypeNature)) {
              continue; // Purchases/receipts increase stock, so missing balance is allowed
            }
            if (allowNegativeStock) {
              continue; // Allow negative stock, continue to next line
            }
            return { valid: false, error: `No stock found for item ${line.item_id} in warehouse ${line.warehouse_id}` };
          }

          // For sales/delivery note - check available stock (quantity)
          // Note: StockBalance doesn't have reserved_quantity, use quantity directly
          const availableQty = stockBalance.quantity;

          if (['SALES', 'DELIVERY_NOTE'].includes(voucherTypeNature) && qty.greaterThan(0)) {
            // Positive quantity means outgoing - check available
            if (availableQty.lessThan(qty)) {
              if (allowNegativeStock) {
                continue; // Allow negative stock, continue to next line
              }
              return {
                valid: false,
                error: `Insufficient stock for item ${line.item_id}. Available: ${availableQty.toString()}, Required: ${qty.toString()}`
              };
            }
          }
        }
      }
    }

    return { valid: true };
  }

  // Helper: Validate stock for stock voucher types (for database VoucherLine objects)
  async function validateStockFromDb(
    tx: Prisma.TransactionClient,
    companyId: string,
    lines: { item_id: string | null; warehouse_id: string | null; batch_number: string | null; quantity: Prisma.Decimal | null }[],
    voucherTypeCategory: string,
    voucherTypeNature: string = ''
  ): Promise<{ valid: boolean; error?: string }> {
    // Only validate for stock-related voucher types (category = 'STOCK', 'PURCHASE', or 'SALES')
    if (!['STOCK', 'PURCHASE', 'SALES'].includes(voucherTypeCategory)) {
      return { valid: true };
    }

    // Check company settings for allow_negative_stock
    const companySettings = await tx.companySettings.findUnique({
      where: { company_id: companyId },
      select: { allow_negative_stock: true },
    });

    const allowNegativeStock = companySettings?.allow_negative_stock ?? false;

    for (const line of lines) {
      // Whenever a line contains an item_id, resolve that item and verify it exists
      if (line.item_id) {
        const item = await tx.item.findUnique({
          where: { id: line.item_id },
          select: { item_type: true },
        });

        // Missing item record -> error (never silently skip)
        if (!item) {
          return { valid: false, error: `Item ${line.item_id} not found` };
        }

        // NON_STOCK and SERVICE skip inventory processing entirely
        if (item.item_type === 'NON_STOCK' || item.item_type === 'SERVICE') {
          continue;
        }

        // STOCK and NULL item_type -> continue to stock validation (requires warehouse_id and quantity)
        if (line.warehouse_id && line.quantity) {
          const qty = line.quantity;

          // Check stock balance
          const stockBalance = await tx.stockBalance.findFirst({
            where: {
              company_id: companyId,
              item_id: line.item_id,
              warehouse_id: line.warehouse_id,
              batch_number: line.batch_number,
            },
          });

          if (!stockBalance) {
            if (['PURCHASE', 'RECEIPT_NOTE'].includes(voucherTypeNature)) {
              continue; // Purchases/receipts increase stock, so missing balance is allowed
            }
            if (allowNegativeStock) {
              continue; // Allow negative stock, continue to next line
            }
            return { valid: false, error: `No stock found for item ${line.item_id} in warehouse ${line.warehouse_id}` };
          }

          const availableQty = stockBalance.quantity;

          if (['SALES', 'DELIVERY_NOTE'].includes(voucherTypeNature) && qty.greaterThan(0)) {
            if (availableQty.lessThan(qty)) {
              if (allowNegativeStock) {
                continue; // Allow negative stock, continue to next line
              }
              return {
                valid: false,
                error: `Insufficient stock for item ${line.item_id}. Available: ${availableQty.toString()}, Required: ${qty.toString()}`
              };
            }
          }
        }
      }
    }

    return { valid: true };
  }

  // Helper: Generate voucher number
  async function generateVoucherNumber(
    tx: Prisma.TransactionClient,
    companyId: string,
    voucherTypeId: string,
    voucherDate: Date
  ): Promise<string> {
    const voucherType = await tx.voucherType.findUnique({ where: { id: voucherTypeId } });
    if (!voucherType || !voucherType.code) {
      throw new Error('Voucher type not found or missing code');
    }

    const year = voucherDate.getFullYear();
    const month = String(voucherDate.getMonth() + 1).padStart(2, '0');

    // Find the financial year for this date
    const financialYear = await tx.financialYear.findFirst({
      where: {
        company_id: companyId,
        start_date: { lte: voucherDate },
        end_date: { gte: voucherDate },
      },
    });

    if (!financialYear) {
      throw new Error('No financial year found for the voucher date');
    }

    // Find the document sequence for this voucher type and period
    const sequence = await tx.documentSequence.findFirst({
      where: {
        company_id: companyId,
        voucher_type: voucherType.code,
        financial_year_id: financialYear.id,
      },
    });

    let nextNumber = 1;
    if (sequence) {
      nextNumber = (sequence.current_number || 0) + 1;
      await tx.documentSequence.update({
        where: { id: sequence.id },
        data: { current_number: nextNumber },
      });
    } else {
      // Create new sequence
      await tx.documentSequence.create({
        data: {
          company_id: companyId,
          voucher_type: voucherType.code,
          financial_year_id: financialYear.id,
          prefix: voucherType.code,
          suffix: '',
          current_number: nextNumber,
          padding_length: 6,
          reset_yearly: true,
        },
      });
    }

    return `${voucherType.code}-${year}-${month}-${String(nextNumber).padStart(6, '0')}`;
  }

  // Helper: Update stock levels on voucher post
  async function updateStockOnPost(
    tx: Prisma.TransactionClient,
    companyId: string,
    lines: z.infer<typeof voucherLineSchema>[],
    voucherTypeCategory: string,
    voucherTypeNature: string = '',
    voucherId: string,
    userId: string
  ) {
    // Only process stock for STOCK, PURCHASE, or SALES category vouchers
    if (!['STOCK', 'PURCHASE', 'SALES'].includes(voucherTypeCategory)) {
      return;
    }

    for (const line of lines) {
      // Whenever a line contains an item_id, resolve that item and verify it exists
      if (line.item_id) {
        const item = await tx.item.findUnique({
          where: { id: line.item_id },
          select: { item_type: true },
        });

        // Missing item record -> error (never silently skip)
        if (!item) {
          throw new Error(`Item ${line.item_id} not found`);
        }

        // NON_STOCK and SERVICE skip inventory processing entirely
        if (item.item_type === 'NON_STOCK' || item.item_type === 'SERVICE') {
          continue;
        }

        // STOCK and NULL item_type -> continue to stock movement (requires warehouse_id and quantity)
        if (line.warehouse_id && line.quantity) {
          const qty = new Prisma.Decimal(line.quantity);
          const rate = line.rate ? new Prisma.Decimal(line.rate) : new Prisma.Decimal(0);

          // Determine movement direction based on voucher nature and debit/credit
          // Sales/Delivery Note: Credit stock (reduce), Debit COGS
          // Purchase/Receipt Note: Debit stock (increase), Credit creditors
          // Stock Journal: Based on quantity sign (positive = IN, negative = OUT)

          let transactionType: string;
          let direction: string;
          let quantityChange: Prisma.Decimal;

          if (['SALES', 'DELIVERY_NOTE'].includes(voucherTypeNature)) {
            // Stock going out
            transactionType = voucherTypeNature === 'SALES' ? 'SALE' : 'DELIVERY';
            direction = 'OUT';
            quantityChange = qty.negated();
          } else if (['PURCHASE', 'RECEIPT_NOTE'].includes(voucherTypeNature)) {
            // Stock coming in
            transactionType = voucherTypeNature === 'PURCHASE' ? 'PURCHASE' : 'RECEIPT';
            direction = 'IN';
            quantityChange = qty;
          } else if (voucherTypeNature === 'STOCK_JOURNAL') {
            // Based on quantity sign (positive = IN, negative = OUT)
            if (qty.greaterThan(0)) {
              transactionType = 'STOCK_JOURNAL';
              direction = 'IN';
              quantityChange = qty;
            } else {
              transactionType = 'STOCK_JOURNAL';
              direction = 'OUT';
              quantityChange = qty.negated();
            }
          } else {
            continue;
          }

          // Get or create stock balance - use batch_number not batch_id
          let stockBalance = await tx.stockBalance.findFirst({
            where: {
              company_id: companyId,
              item_id: line.item_id,
              warehouse_id: line.warehouse_id,
              batch_number: line.batch_id || null,
            },
          });

        if (!stockBalance) {
          if (quantityChange.lessThan(0)) {
            throw new Error(`Cannot reduce stock - no stock balance exists for item ${line.item_id}`);
          }
          stockBalance = await tx.stockBalance.create({
            data: {
              company_id: companyId,
              item_id: line.item_id,
              warehouse_id: line.warehouse_id,
              batch_number: line.batch_id || null,
              quantity: new Prisma.Decimal(0),
              valuation_rate: new Prisma.Decimal(0),
              valuation_amount: new Prisma.Decimal(0),
            },
          });
        }

        const newQuantity = stockBalance.quantity.add(quantityChange);

        if (newQuantity.lessThan(0)) {
          throw new Error(`Stock would go negative for item ${line.item_id} in warehouse ${line.warehouse_id}`);
        }

        await tx.stockBalance.update({
          where: { id: stockBalance.id },
          data: {
            quantity: newQuantity,
            valuation_rate: rate,
            valuation_amount: newQuantity.mul(rate),
            last_transaction_date: new Date(),
            updated_at: new Date(),
          },
        });

        // Create stock ledger record - use transaction_type and direction
        const amount = quantityChange.mul(rate);
        await tx.stockLedger.create({
          data: {
            company_id: companyId,
            item_id: line.item_id,
            warehouse_id: line.warehouse_id,
            batch_number: line.batch_id || null,
            transaction_type: transactionType,
            direction: direction,
            quantity: quantityChange.abs(), // StockLedger stores positive quantity
            rate: rate,
            amount: amount,
            running_balance: newQuantity,
            valuation_rate: rate,
            valuation_amount: amount,
            narration: `Voucher ${voucherId}`,
            created_at: new Date(),
          },
        });
      }
    }
  }
}

  // Helper: Update stock levels on voucher post (for database VoucherLine objects)
  async function updateStockOnPostFromDb(
    tx: Prisma.TransactionClient,
    companyId: string,
    lines: { item_id: string | null; warehouse_id: string | null; batch_number: string | null; quantity: Prisma.Decimal | null; rate: Prisma.Decimal }[],
    voucherTypeCategory: string,
    voucherTypeNature: string = '',
    voucherId: string,
    userId: string
  ) {
    // Only process stock for STOCK, PURCHASE, or SALES category vouchers
    if (!['STOCK', 'PURCHASE', 'SALES'].includes(voucherTypeCategory)) {
      return;
    }

    for (const line of lines) {
      // Whenever a line contains an item_id, resolve that item and verify it exists
      if (line.item_id) {
        const item = await tx.item.findUnique({
          where: { id: line.item_id },
          select: { item_type: true },
        });

        // Missing item record -> error (never silently skip)
        if (!item) {
          throw new Error(`Item ${line.item_id} not found`);
        }

        // NON_STOCK and SERVICE skip inventory processing entirely
        if (item.item_type === 'NON_STOCK' || item.item_type === 'SERVICE') {
          continue;
        }

        // STOCK and NULL item_type -> continue to stock movement (requires warehouse_id and quantity)
        if (line.warehouse_id && line.quantity) {
          const qty = line.quantity;
          const rate = line.rate;

          // Determine movement direction based on voucher nature and debit/credit
          // Sales/Delivery Note: Credit stock (reduce), Debit COGS
          // Purchase/Receipt Note: Debit stock (increase), Credit creditors
          // Stock Journal: Based on quantity sign (positive = IN, negative = OUT)

          let transactionType: string;
          let direction: string;
          let quantityChange: Prisma.Decimal;

        if (['SALES', 'DELIVERY_NOTE'].includes(voucherTypeNature)) {
          // Stock going out
          transactionType = voucherTypeNature === 'SALES' ? 'SALE' : 'DELIVERY';
          direction = 'OUT';
          quantityChange = qty.negated();
        } else if (['PURCHASE', 'RECEIPT_NOTE'].includes(voucherTypeNature)) {
          // Stock coming in
          transactionType = voucherTypeNature === 'PURCHASE' ? 'PURCHASE' : 'RECEIPT';
          direction = 'IN';
          quantityChange = qty;
        } else if (voucherTypeNature === 'STOCK_JOURNAL') {
          // Based on quantity sign (positive = IN, negative = OUT)
          if (qty.greaterThan(0)) {
            transactionType = 'STOCK_JOURNAL';
            direction = 'IN';
            quantityChange = qty;
          } else {
            transactionType = 'STOCK_JOURNAL';
            direction = 'OUT';
            quantityChange = qty.negated();
          }
        } else {
          continue;
        }

        // Get or create stock balance
        let stockBalance = await tx.stockBalance.findFirst({
          where: {
            company_id: companyId,
            item_id: line.item_id,
            warehouse_id: line.warehouse_id,
            batch_number: line.batch_number,
          },
        });

        if (!stockBalance) {
          if (quantityChange.lessThan(0)) {
            throw new Error(`Cannot reduce stock - no stock balance exists for item ${line.item_id}`);
          }
          stockBalance = await tx.stockBalance.create({
            data: {
              company_id: companyId,
              item_id: line.item_id,
              warehouse_id: line.warehouse_id,
              batch_number: line.batch_number,
              quantity: new Prisma.Decimal(0),
              valuation_rate: new Prisma.Decimal(0),
              valuation_amount: new Prisma.Decimal(0),
            },
          });
        }

        const newQuantity = stockBalance.quantity.add(quantityChange);

        if (newQuantity.lessThan(0)) {
          throw new Error(`Stock would go negative for item ${line.item_id} in warehouse ${line.warehouse_id}`);
        }

        await tx.stockBalance.update({
          where: { id: stockBalance.id },
          data: {
            quantity: newQuantity,
            valuation_rate: rate,
            valuation_amount: newQuantity.mul(rate),
            last_transaction_date: new Date(),
            updated_at: new Date(),
          },
        });

        // Create stock ledger record - use transaction_type and direction
        const amount = quantityChange.mul(rate);
        await tx.stockLedger.create({
          data: {
            company_id: companyId,
            item_id: line.item_id,
            warehouse_id: line.warehouse_id,
            batch_number: line.batch_number,
            transaction_type: transactionType,
            direction: direction,
            quantity: quantityChange.abs(), // StockLedger stores positive quantity
            rate: rate,
            amount: amount,
            running_balance: newQuantity,
            valuation_rate: rate,
            valuation_amount: amount,
            narration: `Voucher ${voucherId}`,
            created_at: new Date(),
          },
        });
      }
    }
  }
}

  // Helper: Reverse stock on voucher cancel
  async function reverseStockOnCancel(
    tx: Prisma.TransactionClient,
    companyId: string,
    voucherId: string,
    userId: string
  ) {
    // Find all stock ledger entries for this voucher
    const movements = await tx.stockLedger.findMany({
      where: {
        company_id: companyId,
        voucher_id: voucherId,
      },
    });

    for (const movement of movements) {
      if (!movement.item_id || !movement.warehouse_id) continue;

      const stockBalance = await tx.stockBalance.findFirst({
        where: {
          company_id: companyId,
          item_id: movement.item_id,
          warehouse_id: movement.warehouse_id,
          batch_number: movement.batch_number,
        },
      });

      if (stockBalance) {
        // Reverse the quantity change - movement.quantity is positive, direction tells us IN/OUT
        const reversedQty = movement.direction === 'IN' ? movement.quantity.negated() : movement.quantity;
        const newQuantity = stockBalance.quantity.add(reversedQty);

        await tx.stockBalance.update({
          where: { id: stockBalance.id },
          data: {
            quantity: newQuantity,
            valuation_rate: movement.valuation_rate,
            valuation_amount: newQuantity.mul(movement.valuation_rate || 0),
            last_transaction_date: new Date(),
            updated_at: new Date(),
          },
        });

        // Create reversal ledger entry
        const reversalTransactionType = `${movement.transaction_type}_REVERSAL`;
        const reversalDirection = movement.direction === 'IN' ? 'OUT' : 'IN';
        const reversalAmount = reversedQty.mul(movement.rate || 0);
        await tx.stockLedger.create({
          data: {
            company_id: companyId,
            item_id: movement.item_id,
            warehouse_id: movement.warehouse_id,
            batch_number: movement.batch_number,
            transaction_type: reversalTransactionType,
            direction: reversalDirection,
            quantity: reversedQty.abs(),
            rate: movement.rate,
            amount: reversalAmount,
            running_balance: newQuantity,
            valuation_rate: movement.valuation_rate,
            valuation_amount: reversalAmount,
            narration: `Reversal of voucher ${voucherId}`,
            created_at: new Date(),
          },
        });
      }
    }
  }

  // GET /api/vouchers
  app.get(
    '/vouchers',
    {
      schema: {
        tags: ['Vouchers'],
        summary: 'List vouchers with pagination and filters',
        querystring: voucherQueryJsonSchema,
        response: {
          200: vouchersListResponseJsonSchema,
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request, reply) => {
      const user = request.user!;
      const query = request.query as z.infer<typeof voucherQuerySchema>;
      const { page, limit, voucher_type_id, party_id, warehouse_id, from_date, to_date, status, search, sort_by, sort_order } = query;

      const where: Prisma.VoucherWhereInput = {
        company_id: user.companyId,
        ...(voucher_type_id && { voucher_type_id }),
        ...(party_id && { party_id }),
        ...(warehouse_id && { warehouse_id }),
        ...(status && { status }),
        ...((from_date || to_date) && {
          date: {
            ...(from_date && { gte: new Date(from_date) }),
            ...(to_date && { lte: new Date(to_date) }),
          },
        }),
        ...(search && {
          OR: [
            { voucher_number: { contains: search, mode: 'insensitive' } },
            { reference_number: { contains: search, mode: 'insensitive' } },
            { narration: { contains: search, mode: 'insensitive' } },
          ],
        }),
      };

      const orderBy = { [sort_by]: sort_order };

      const [vouchers, total] = await Promise.all([
        app.prisma.voucher.findMany({
          where,
          include: {
            voucher_types: { select: { id: true, name: true, category: true } },
            parties: { select: { id: true, name: true, type: true } },
            warehouses: { select: { id: true, code: true, name: true } },
            voucher_lines: {
              include: {
                ledgers: { select: { id: true, name: true, group_id: true } },
                items: { select: { id: true, name: true } },
                warehouses: { select: { id: true, code: true, name: true } },
              },
            },
          },
          orderBy,
          skip: (page - 1) * limit,
          take: limit,
        }),
        app.prisma.voucher.count({ where }),
      ]);

      return {
        data: vouchers.map(mapVoucher),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      };
    }
  );

  // GET /api/vouchers/:id
  app.get(
    '/vouchers/:id',
    {
      schema: {
        tags: ['Vouchers'],
        summary: 'Get voucher by ID with all lines',
        params: zodToJsonSchema(z.object({ id: z.string().uuid() }), { target: 'jsonSchema7' }),
        response: {
          200: voucherResponseJsonSchema,
          404: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request, reply) => {
      const user = request.user!;
      const { id } = request.params as { id: string };

      const voucher = await app.prisma.voucher.findFirst({
        where: { id, company_id: user.companyId },
        include: {
          voucher_types: { select: { id: true, code: true, name: true, category: true } },
          parties: { select: { id: true, name: true, type: true } },
          warehouses: { select: { id: true, code: true, name: true } },
          voucher_lines: {
            include: {
              ledgers: { select: { id: true, name: true, group_id: true } },
              items: { select: { id: true, code: true, name: true } },
              warehouses: { select: { id: true, code: true, name: true } },
            },
          },
        },
      });

      if (!voucher) {
        return reply.code(404).send({ error: 'Not Found', message: 'Voucher not found' });
      }

      return mapVoucher(voucher);
    }
  );

  // POST /api/vouchers
  app.post(
    '/vouchers',
    {
      schema: {
        tags: ['Vouchers'],
        summary: 'Create a new voucher',
        body: voucherCreateJsonSchema,
        response: {
          201: voucherResponseJsonSchema,
          400: zodToJsonSchema(z.object({ error: z.string(), message: z.string(), issues: z.array(z.any()).optional() }), { target: 'jsonSchema7' }),
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
          403: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
          404: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
          409: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request, reply) => {
      const user = request.user!;
      const data = request.body as z.infer<typeof voucherCreateSchema>;

      // Verify company access
      if (data.company_id !== user.companyId) {
        return reply.code(403).send({ error: 'Forbidden', message: 'Cannot create voucher for another company' });
      }

      // Validate balance
      const balanceCheck = validateBalance(data.lines);
      if (!balanceCheck.valid) {
        return reply.code(400).send({ error: 'Bad Request', message: balanceCheck.error });
      }

      // Verify voucher type exists and get nature
      const voucherType = await app.prisma.voucherType.findUnique({
        where: { id: data.voucher_type_id },
      });
      if (!voucherType) {
        return reply.code(404).send({ error: 'Not Found', message: 'Voucher type not found' });
      }

      // Prevent using generic voucher API for dedicated stock workflow types
      // These have separate APIs: /api/stock/transfer, /api/stock/adjust
      const dedicatedStockCodes = ['STOCK_TRANSFER', 'STOCK_ADJUSTMENT', 'STOCK_COUNTING'];
      if (dedicatedStockCodes.includes(voucherType.code)) {
        const guidance =
          voucherType.code === 'STOCK_TRANSFER'
            ? 'Use POST /api/stock/transfer for transfers.'
            : voucherType.code === 'STOCK_ADJUSTMENT'
              ? 'Use POST /api/stock/adjust for adjustments.'
              : 'Stock counting API is not implemented yet; contact the administrator or wait for the feature.';
        return reply.code(400).send({
          error: 'Bad Request',
          message: `Voucher type "${voucherType.code}" must be created via dedicated stock API. ${guidance}`
        });
      }

      // Verify party if provided
      if (data.party_id) {
        const party = await app.prisma.party.findFirst({
          where: { id: data.party_id, company_id: user.companyId },
        });
        if (!party) {
          return reply.code(404).send({ error: 'Not Found', message: 'Party not found' });
        }
      }

      // Verify warehouse if provided
      if (data.warehouse_id) {
        const warehouse = await app.prisma.warehouse.findFirst({
          where: { id: data.warehouse_id, company_id: user.companyId },
        });
        if (!warehouse) {
          return reply.code(404).send({ error: 'Not Found', message: 'Warehouse not found' });
        }
      }

      // Verify all ledgers exist and belong to company
      const ledgerIds = data.lines.map(l => l.ledger_id).filter((id): id is string => id !== null);
      const ledgers = await app.prisma.ledger.findMany({
        where: { id: { in: ledgerIds }, company_id: user.companyId },
      });
      if (ledgers.length !== ledgerIds.length) {
        return reply.code(404).send({ error: 'Not Found', message: 'One or more ledgers not found' });
      }

      // Verify stock items if provided
      for (const line of data.lines) {
        if (line.item_id) {
          const item = await app.prisma.item.findFirst({
            where: { id: line.item_id, company_id: user.companyId },
          });
          if (!item) {
            return reply.code(404).send({ error: 'Not Found', message: `Item ${line.item_id} not found` });
          }
          if (item.is_active !== true) {
            return reply.code(400).send({ error: 'Bad Request', message: `Item ${line.item_id} is inactive and cannot be used` });
          }
        }
        if (line.warehouse_id) {
          const warehouse = await app.prisma.warehouse.findFirst({
            where: { id: line.warehouse_id, company_id: user.companyId },
          });
          if (!warehouse) {
            return reply.code(404).send({ error: 'Not Found', message: `Warehouse ${line.warehouse_id} not found` });
          }
        }
        if (line.batch_id) {
          const batch = await app.prisma.stockLedger.findFirst({
            where: { id: line.batch_id, company_id: user.companyId },
          });
          if (!batch) {
            return reply.code(404).send({ error: 'Not Found', message: `Batch ${line.batch_id} not found` });
          }
        }
      }

      // Generate voucher number if not provided
      const voucherDate = new Date(data.date);
      let voucherNumber = data.voucher_number;

      if (!voucherNumber) {
        voucherNumber = await generateVoucherNumber(app.prisma, user.companyId, data.voucher_type_id, voucherDate);
      } else {
        // Check for duplicate voucher number
        const existing = await app.prisma.voucher.findFirst({
          where: { company_id: user.companyId, voucher_number: voucherNumber },
        });
        if (existing) {
          return reply.code(409).send({ error: 'Conflict', message: 'Voucher number already exists' });
        }
      }

      // Create voucher with lines in transaction
      const totalAmount = balanceCheck.debitTotal; // or creditTotal, they're equal

      const voucher = await app.prisma.$transaction(async (tx) => {
        const createdVoucher = await tx.voucher.create({
          data: {
            company_id: user.companyId,
            voucher_type_id: data.voucher_type_id,
            voucher_number: voucherNumber,
            date: voucherDate,
            party_id: data.party_id,
            warehouse_id: data.warehouse_id,
            reference_number: data.reference_number,
            narration: data.narration,
            total_amount: totalAmount,
            status: data.status,
            posted_at: data.status === 'POSTED' ? new Date() : null,
            posted_by: data.status === 'POSTED' ? user.id : null,
            voucher_lines: {
              create: data.lines.map((line, index) => ({
                line_number: index + 1,
                ledger_id: line.ledger_id,
                narration: line.narration,
                item_id: line.item_id,
                warehouse_id: line.warehouse_id,
                batch_number: line.batch_id, // Zod schema uses batch_id, Prisma uses batch_number
                quantity: line.quantity ? new Prisma.Decimal(line.quantity) : null,
                rate: line.rate ? new Prisma.Decimal(line.rate) : undefined,
                cost_center_id: line.cost_center_id,
                project_id: line.project_id,
                amount: line.debit_amount ? new Prisma.Decimal(line.debit_amount) : (line.credit_amount ? new Prisma.Decimal(line.credit_amount) : new Prisma.Decimal(0)),
              })),
            },
          },
          include: {
            voucher_types: { select: { id: true, name: true, category: true } },
            parties: { select: { id: true, name: true, type: true } },
            warehouses: { select: { id: true, code: true, name: true } },
            voucher_lines: {
              include: {
                ledgers: { select: { id: true, name: true, group_id: true } },
                items: { select: { id: true, code: true, name: true } },
                warehouses: { select: { id: true, code: true, name: true } },
              },
            },
          },
        });

        // If posting immediately, validate and update stock
        if (data.status === 'POSTED') {
          // Pass voucherType.code as nature (e.g., 'SALES', 'PURCHASE', 'RECEIPT_NOTE', 'STOCK_JOURNAL')
          const stockCheck = await validateStock(tx, user.companyId, data.lines, voucherType.category, voucherType.code);
          if (!stockCheck.valid) {
            throw new Error(stockCheck.error);
          }
          await updateStockOnPost(tx, user.companyId, data.lines, voucherType.category, voucherType.code, createdVoucher.id, user.id);
        }

        return createdVoucher;
      });

      return reply.code(201).send(mapVoucher(voucher));
    }
  );

  // PUT /api/vouchers/:id
  app.put(
    '/vouchers/:id',
    {
      schema: {
        tags: ['Vouchers'],
        summary: 'Update a voucher (only DRAFT vouchers)',
        params: zodToJsonSchema(z.object({ id: z.string().uuid() }), { target: 'jsonSchema7' }),
        body: voucherUpdateJsonSchema,
        response: {
          200: voucherResponseJsonSchema,
          400: zodToJsonSchema(z.object({ error: z.string(), message: z.string(), issues: z.array(z.any()).optional() }), { target: 'jsonSchema7' }),
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
          403: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
          404: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
          409: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request, reply) => {
      const user = request.user!;
      const { id } = request.params as { id: string };
      const data = request.body as z.infer<typeof voucherUpdateSchema>;

      // Check ownership and status
      const existing = await app.prisma.voucher.findFirst({
        where: { id, company_id: user.companyId },
        include: { voucher_types: true, voucher_lines: true },
      });

      if (!existing) {
        return reply.code(404).send({ error: 'Not Found', message: 'Voucher not found' });
      }

      if (existing.status !== 'DRAFT') {
        return reply.code(400).send({ error: 'Bad Request', message: 'Only DRAFT vouchers can be updated' });
      }

      // Validate balance if lines provided
      if (data.lines) {
        const balanceCheck = validateBalance(data.lines);
        if (!balanceCheck.valid) {
          return reply.code(400).send({ error: 'Bad Request', message: balanceCheck.error });
        }
      }

      // Verify voucher type if changing
      let voucherType = existing.voucher_types;
      if (data.voucher_type_id && data.voucher_type_id !== existing.voucher_type_id) {
        const vt = await app.prisma.voucherType.findUnique({ where: { id: data.voucher_type_id } });
        if (!vt) {
          return reply.code(404).send({ error: 'Not Found', message: 'Voucher type not found' });
        }
        voucherType = vt;
      }

      if (!voucherType) {
        return reply.code(400).send({ error: 'Bad Request', message: 'Voucher type not available' });
      }

      // Prevent changing to dedicated stock workflow types
      // These have separate APIs: /api/stock/transfer, /api/stock/adjust
      const dedicatedStockCodes = ['STOCK_TRANSFER', 'STOCK_ADJUSTMENT', 'STOCK_COUNTING'];
      if (dedicatedStockCodes.includes(voucherType.code)) {
        const guidance =
          voucherType.code === 'STOCK_TRANSFER'
            ? 'Use POST /api/stock/transfer for transfers.'
            : voucherType.code === 'STOCK_ADJUSTMENT'
              ? 'Use POST /api/stock/adjust for adjustments.'
              : 'Stock counting API is not implemented yet; contact the administrator or wait for the feature.';
        return reply.code(400).send({
          error: 'Bad Request',
          message: `Voucher type "${voucherType.code}" must be created via dedicated stock API. ${guidance}`
        });
      }

      // Verify party if changing
      if (data.party_id && data.party_id !== existing.party_id) {
        const party = await app.prisma.party.findFirst({
          where: { id: data.party_id, company_id: user.companyId },
        });
        if (!party) {
          return reply.code(404).send({ error: 'Not Found', message: 'Party not found' });
        }
      }

      // Verify warehouse if changing
      if (data.warehouse_id && data.warehouse_id !== existing.warehouse_id) {
        const warehouse = await app.prisma.warehouse.findFirst({
          where: { id: data.warehouse_id, company_id: user.companyId },
        });
        if (!warehouse) {
          return reply.code(404).send({ error: 'Not Found', message: 'Warehouse not found' });
        }
      }

      // Check voucher number uniqueness if changing
      if (data.voucher_number && data.voucher_number !== existing.voucher_number) {
        const duplicate = await app.prisma.voucher.findFirst({
          where: { company_id: user.companyId, voucher_number: data.voucher_number, NOT: { id } },
        });
        if (duplicate) {
          return reply.code(409).send({ error: 'Conflict', message: 'Voucher number already exists' });
        }
      }

      // Validate all item_id references in new lines (if provided) BEFORE any deletion/replacement
      if (data.lines) {
        const itemIds = data.lines.map(l => l.item_id).filter((id): id is string => id !== undefined && id !== null);
        if (itemIds.length > 0) {
          const items = await app.prisma.item.findMany({
            where: { id: { in: itemIds } },
          });
          const itemMap = new Map(items.map(i => [i.id, i]));
          for (const itemId of itemIds) {
            const item = itemMap.get(itemId);
            if (!item) {
              return reply.code(404).send({ error: 'Not Found', message: `Item ${itemId} not found` });
            }
            if (item.company_id !== user.companyId) {
              return reply.code(400).send({ error: 'Bad Request', message: `Item ${itemId} does not belong to your company` });
            }
            if (item.is_active !== true) {
              return reply.code(400).send({ error: 'Bad Request', message: `Item ${itemId} is inactive and cannot be used` });
            }
          }
        }
      }

      // Update voucher
      const updatedVoucher = await app.prisma.$transaction(async (tx) => {
        // Delete existing lines if new lines provided
        if (data.lines) {
          await tx.voucherLine.deleteMany({ where: { voucher_id: id } });
        }

        const updateData: Prisma.VoucherUpdateInput = {
          ...data,
          date: data.date ? new Date(data.date) : undefined,
          total_amount: data.lines ? validateBalance(data.lines).debitTotal : undefined,
        };

        // Remove lines from update data (handled separately)
        delete (updateData as any).lines;

        const voucher = await tx.voucher.update({
          where: { id },
          data: updateData,
        });

        if (data.lines) {
          await tx.voucherLine.createMany({
            data: data.lines.map((line, index) => ({
              voucher_id: id,
              line_number: index + 1,
              ledger_id: line.ledger_id,
              debit_amount: new Prisma.Decimal(line.debit_amount || '0'),
              credit_amount: new Prisma.Decimal(line.credit_amount || '0'),
              narration: line.narration,
              item_id: line.item_id,
              warehouse_id: line.warehouse_id,
              batch_number: line.batch_id,
              quantity: line.quantity ? new Prisma.Decimal(line.quantity) : null,
              rate: line.rate ? new Prisma.Decimal(line.rate) : undefined,
              cost_center_id: line.cost_center_id,
              project_id: line.project_id,
            })),
          });
        }

        return tx.voucher.findUnique({
          where: { id },
          include: {
            voucher_types: { select: { id: true, name: true, category: true } },
            parties: { select: { id: true, name: true, type: true } },
            warehouses: { select: { id: true, code: true, name: true } },
            voucher_lines: {
              include: {
                ledgers: { select: { id: true, name: true } },
                items: { select: { id: true, code: true, name: true } },
                warehouses: { select: { id: true, code: true, name: true } },
              },
            },
          },
        });
      });

      return mapVoucher(updatedVoucher);
    }
  );

  // POST /api/vouchers/:id/post - Post a draft voucher
  app.post(
    '/vouchers/:id/post',
    {
      schema: {
        tags: ['Vouchers'],
        summary: 'Post a draft voucher (validates stock and updates ledgers)',
        params: zodToJsonSchema(z.object({ id: z.string().uuid() }), { target: 'jsonSchema7' }),
        response: {
          200: postResponseJsonSchema,
          400: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
          404: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
        },
      },
      preHandler: [
        app.authenticate,
        requirePermission('voucher.post'),
        authorizeVoucherCategory,
      ],
    },
    async (request, reply) => {
      const user = request.user!;
      const { id } = request.params as { id: string };

      const voucher = await app.prisma.voucher.findFirst({
        where: { id, company_id: user.companyId },
        include: { voucher_types: true, voucher_lines: true },
      });

      if (!voucher || !voucher.voucher_types) {
        return reply.code(404).send({ error: 'Not Found', message: 'Voucher not found' });
      }

      if (voucher.status !== 'DRAFT') {
        return reply.code(400).send({ error: 'Bad Request', message: 'Only DRAFT vouchers can be posted' });
      }

      // Validate all referenced items exist, belong to company, and are active
      const itemIds = voucher.voucher_lines
        .filter(l => l.item_id)
        .map(l => l.item_id!);
      if (itemIds.length > 0) {
        const items = await app.prisma.item.findMany({
          where: { id: { in: itemIds } },
          select: { id: true, company_id: true, is_active: true },
        });
        const foundIds = new Set(items.map(i => i.id));
        for (const line of voucher.voucher_lines) {
          if (!line.item_id) continue;
          if (!foundIds.has(line.item_id)) {
            return reply.code(400).send({ error: 'Bad Request', message: `Item ${line.item_id} not found` });
          }
          const item = items.find(i => i.id === line.item_id)!;
          if (item.company_id !== user.companyId) {
            return reply.code(400).send({ error: 'Bad Request', message: `Item ${line.item_id} does not belong to your company` });
          }
          if (!item.is_active) {
            return reply.code(400).send({ error: 'Bad Request', message: `Item ${line.item_id} is inactive and cannot be posted` });
          }
        }
      }

      // Validate stock for stock-related voucher types
      // Use validateStockFromDb which accepts database VoucherLine objects (no debit_amount/credit_amount)
      // Pass voucherType.code as nature (e.g., 'SALES', 'PURCHASE', 'RECEIPT_NOTE', 'STOCK_JOURNAL')
      const stockCheck = await validateStockFromDb(app.prisma, user.companyId,
        voucher.voucher_lines.map(l => ({
          item_id: l.item_id,
          warehouse_id: l.warehouse_id,
          batch_number: l.batch_number,
          quantity: l.quantity,
        })),
        voucher.voucher_types.category,
        voucher.voucher_types.code
      );

      if (!stockCheck.valid) {
        return reply.code(400).send({ error: 'Bad Request', message: stockCheck.error });
      }

      const postedVoucher = await app.prisma.$transaction(async (tx) => {
        // Update stock levels - use updateStockOnPostFromDb for database VoucherLine objects
        // Pass voucherType.code as nature (e.g., 'SALES', 'PURCHASE', 'RECEIPT_NOTE', 'STOCK_JOURNAL')
        await updateStockOnPostFromDb(tx, user.companyId,
          voucher.voucher_lines.map(l => ({
            item_id: l.item_id,
            warehouse_id: l.warehouse_id,
            batch_number: l.batch_number,
            quantity: l.quantity,
            rate: l.rate,
          })),
          voucher.voucher_types!.category,
          voucher.voucher_types!.code,
          id,
          user.id
        );

        // Update voucher status
        return tx.voucher.update({
          where: { id },
          data: {
            status: 'POSTED',
            posted_at: new Date(),
            posted_by: user.id,
          },
          include: {
            voucher_types: { select: { id: true, name: true, category: true } },
            parties: { select: { id: true, name: true, type: true } },
            warehouses: { select: { id: true, code: true, name: true } },
            voucher_lines: {
              include: {
                ledgers: { select: { id: true, name: true } },
                items: { select: { id: true, code: true, name: true } },
                warehouses: { select: { id: true, code: true, name: true } },
              },
            },
          },
        });
      });

      return {
        message: 'Voucher posted successfully',
        voucher: mapVoucher(postedVoucher),
      };
    }
  );

  // POST /api/vouchers/:id/cancel - Cancel a posted voucher
  app.post(
    '/vouchers/:id/cancel',
    {
      schema: {
        tags: ['Vouchers'],
        summary: 'Cancel a posted voucher (reverses stock and ledger entries)',
        params: zodToJsonSchema(z.object({ id: z.string().uuid() }), { target: 'jsonSchema7' }),
        body: zodToJsonSchema(z.object({ reason: z.string().max(255).optional() }), { target: 'jsonSchema7' }),
        response: {
          200: cancelResponseJsonSchema,
          400: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
          404: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request, reply) => {
      const user = request.user!;
      const { id } = request.params as { id: string };
      const body = request.body as { reason?: string };
      const reason = body?.reason;

      const voucher = await app.prisma.voucher.findFirst({
        where: { id, company_id: user.companyId },
        include: { voucher_types: true, voucher_lines: true },
      });

      if (!voucher || !voucher.voucher_types) {
        return reply.code(404).send({ error: 'Not Found', message: 'Voucher not found' });
      }

      if (voucher.status !== 'POSTED') {
        return reply.code(400).send({ error: 'Bad Request', message: 'Only POSTED vouchers can be cancelled' });
      }

      const cancelledVoucher = await app.prisma.$transaction(async (tx) => {
        // Reverse stock movements
        await reverseStockOnCancel(tx, user.companyId, id, user.id);

        // Update voucher status
        return tx.voucher.update({
          where: { id },
          data: {
            status: 'CANCELLED',
            cancelled_at: new Date(),
            cancelled_by: user.id,
            narration: `${voucher.narration || ''}\n\nCancelled: ${reason || 'No reason provided'}`.trim(),
          },
          include: {
            voucher_types: { select: { id: true, name: true, category: true } },
            parties: { select: { id: true, name: true, type: true } },
            warehouses: { select: { id: true, code: true, name: true } },
            voucher_lines: {
              include: {
                ledgers: { select: { id: true, name: true } },
                items: { select: { id: true, code: true, name: true } },
                warehouses: { select: { id: true, code: true, name: true } },
              },
            },
          },
        });
      });

      return {
        message: 'Voucher cancelled successfully',
        voucher: mapVoucher(cancelledVoucher),
      };
    }
  );

  // DELETE /api/vouchers/:id - Delete a draft voucher
  app.delete(
    '/vouchers/:id',
    {
      schema: {
        tags: ['Vouchers'],
        summary: 'Delete a draft voucher',
        params: zodToJsonSchema(z.object({ id: z.string().uuid() }), { target: 'jsonSchema7' }),
        response: {
          200: zodToJsonSchema(z.object({ message: z.string() }), { target: 'jsonSchema7' }),
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
          404: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
          400: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request, reply) => {
      const user = request.user!;
      const { id } = request.params as { id: string };

      const existing = await app.prisma.voucher.findFirst({
        where: { id, company_id: user.companyId },
      });

      if (!existing) {
        return reply.code(404).send({ error: 'Not Found', message: 'Voucher not found' });
      }

      if (existing.status !== 'DRAFT') {
        return reply.code(400).send({ error: 'Bad Request', message: 'Only DRAFT vouchers can be deleted' });
      }

      await app.prisma.voucher.delete({ where: { id } });

      return { message: 'Voucher deleted successfully' };
    }
  );
}
