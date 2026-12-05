import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { Prisma } from '@prisma/client';

// Business timezone for POS application (Asia/Kolkata)
const BUSINESS_TIMEZONE = 'Asia/Kolkata';

/**
 * Returns the current business calendar date as a Date at UTC midnight.
 * This is the correct value to pass to Prisma for @db.Date fields when using @prisma/adapter-pg.
 */
function getBusinessTodayUtc(): Date {
  const now = new Date();
  // Get the calendar date in the business timezone
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(now);
  const year = Number(parts.find(p => p.type === 'year')?.value);
  const month = Number(parts.find(p => p.type === 'month')?.value) - 1; // 0-indexed for Date.UTC
  const day = Number(parts.find(p => p.type === 'day')?.value);
  return new Date(Date.UTC(year, month, day));
}

/**
 * Converts a Prisma-returned @db.Date (which may have timezone offset applied)
 * to its correct calendar date string YYYY-MM-DD in the business timezone.
 */
function toBusinessDateString(d: Date | null): string | null {
  if (!d) return null;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(d);
}

/**
 * Checks if a database date is <= businessToday (date-only comparison).
 * Uses YYYY-MM-DD strings to avoid timezone shift issues.
 */
function isDateLteBusinessToday(dbDate: Date | null, businessToday: Date): boolean {
  if (!dbDate) return true; // null means no start/end bound
  const dbStr = toBusinessDateString(dbDate)!; // non-null because dbDate is non-null
  const todayStr = toBusinessDateString(businessToday)!; // businessToday is always non-null
  return dbStr <= todayStr;
}

/**
 * Checks if a database date is >= businessToday (date-only comparison).
 */
function isDateGteBusinessToday(dbDate: Date | null, businessToday: Date): boolean {
  if (!dbDate) return true; // null means no start/end bound
  const dbStr = toBusinessDateString(dbDate)!;
  const todayStr = toBusinessDateString(businessToday)!;
  return dbStr >= todayStr;
}

/**
 * Comparator for effective_from dates: non-null dates first (latest first), nulls last, id asc tie-breaker.
 * This ensures deterministic ordering where null effective_from is treated as "no specific start date" = lowest priority.
 */
function compareEffectiveFromDesc(
  a: { effective_from: Date | null; id: string },
  b: { effective_from: Date | null; id: string }
): number {
  const aHas = a.effective_from !== null;
  const bHas = b.effective_from !== null;
  if (aHas && bHas) {
    // Both non-null: latest effective_from first
    return b.effective_from!.getTime() - a.effective_from!.getTime();
  }
  if (aHas && !bHas) return -1; // a non-null comes before b null
  if (!aHas && bHas) return 1; // b non-null comes before a null
  // Both null: id asc
  return a.id.localeCompare(b.id);
}

/**
 * Validates that a related record exists and belongs to the authenticated company.
 * Returns the record if valid, throws 404/400 if not found or belongs to another company.
 */
async function validateCompanyOwnership<T extends { company_id: string | null }>(
  prisma: any,
  modelName: string,
  id: string,
  companyId: string,
  reply: FastifyReply
): Promise<T | null> {
  const record = await prisma[modelName].findUnique({ where: { id } });
  if (!record) {
    return reply.code(404).send({ error: 'Not Found', message: `${modelName} not found` });
  }
  if (record.company_id !== companyId) {
    return reply.code(400).send({ error: 'Bad Request', message: `${modelName} does not belong to your company` });
  }
  return record;
}

/**
 * Aggregates stock balances for a list of item IDs within a company.
 * Returns a Map of item_id -> stock info with grand total, warehouse breakdown, and batch/expiry details.
 * Avoids N+1 queries by fetching all balances in a single query.
 */
async function aggregateStockBalances(
  prisma: any,
  companyId: string,
  itemIds: string[]
): Promise<Map<string, {
  unit: { id: string; code: string; name: string; symbol: string | null } | null;
  grand_total: string;
  warehouses: Array<{
    warehouse: { id: string; code: string; name: string };
    total_quantity: string;
    batches: Array<{
      batch_number: string | null;
      expiry_date: string | null;
      quantity: string;
      valuation_rate: string | null;
    }>;
  }>;
}>> {
  if (itemIds.length === 0) return new Map();

  // Fetch all stock balances for these items in this company
  const balances = await prisma.stockBalance.findMany({
    where: {
      company_id: companyId,
      item_id: { in: itemIds },
    },
    include: {
      items: {
        select: {
          id: true,
          units_items_unit_idTounits: {
            select: { id: true, code: true, name: true, symbol: true, company_id: true },
          },
        },
      },
      warehouses: {
        select: { id: true, code: true, name: true, company_id: true },
      },
    },
  });

  // Also fetch main units for all requested items (single query, no N+1)
  // This ensures zero-balance items still get their main unit populated
  const itemsWithUnits = await prisma.item.findMany({
    where: {
      id: { in: itemIds },
      company_id: companyId,
    },
    select: {
      id: true,
      units_items_unit_idTounits: {
        select: { id: true, code: true, name: true, symbol: true, company_id: true },
      },
    },
  });

  // Build a map of item_id -> main unit for quick lookup
  const itemUnitMap = new Map<string, { id: string; code: string; name: string; symbol: string | null } | null>();
  for (const item of itemsWithUnits) {
    const u = item.units_items_unit_idTounits;
    if (u && u.company_id === companyId) {
      itemUnitMap.set(item.id, { id: u.id, code: u.code, name: u.name, symbol: u.symbol });
    } else {
      itemUnitMap.set(item.id, null);
    }
  }

  // Group by item_id
  const stockMap = new Map<string, {
    unit: { id: string; code: string; name: string; symbol: string | null } | null;
    grand_total: Prisma.Decimal;
    warehouses: Map<string, {
      warehouse: { id: string; code: string; name: string };
      total_quantity: Prisma.Decimal;
      batches: Array<{
        batch_number: string | null;
        expiry_date: string | null;
        quantity: Prisma.Decimal;
        valuation_rate: Prisma.Decimal | null;
      }>;
    }>;
  }>();

  // Initialize entries for all requested items (including those with zero balances)
  // Pre-populate unit from itemUnitMap so zero-balance items get their main unit
  for (const itemId of itemIds) {
    stockMap.set(itemId, {
      unit: itemUnitMap.get(itemId) ?? null,
      grand_total: new Prisma.Decimal(0),
      warehouses: new Map(),
    });
  }

  for (const bal of balances) {
    const itemId = bal.item_id;
    if (!itemId) continue;

    let entry = stockMap.get(itemId);
    if (!entry) {
      entry = {
        unit: null,
        grand_total: new Prisma.Decimal(0),
        warehouses: new Map(),
      };
      stockMap.set(itemId, entry);
    }

    // Set unit from the first balance (all balances for same item share the same unit)
    if (!entry.unit && bal.items?.units_items_unit_idTounits) {
      const u = bal.items.units_items_unit_idTounits;
      if (u.company_id === companyId) {
        entry.unit = { id: u.id, code: u.code, name: u.name, symbol: u.symbol };
      }
    }

    const qty = new Prisma.Decimal(bal.quantity);

    // Validate warehouse first: must exist and belong to the authenticated company
    const whId = bal.warehouse_id;
    if (!whId) continue;

    let whEntry = entry.warehouses.get(whId);
    if (!whEntry && bal.warehouses) {
      const w = bal.warehouses;
      if (w.company_id === companyId) {
        whEntry = {
          warehouse: { id: w.id, code: w.code, name: w.name },
          total_quantity: new Prisma.Decimal(0),
          batches: [],
        };
        entry.warehouses.set(whId, whEntry);
      }
    }

    // Only add to totals if warehouse is valid and belongs to company
    if (whEntry) {
      whEntry.total_quantity = whEntry.total_quantity.add(qty);
      // Add to grand total only for valid warehouse rows
      entry.grand_total = entry.grand_total.add(qty);
      whEntry.batches.push({
        batch_number: bal.batch_number,
        expiry_date: bal.expiry_date ? toBusinessDateString(bal.expiry_date) : null,
        quantity: qty,
        valuation_rate: bal.valuation_rate ? new Prisma.Decimal(bal.valuation_rate) : null,
      });
    }
    // If warehouse is NULL, missing, or belongs to another company: skip entirely
    // Do not add to grand_total or warehouse totals
  }

  // Convert to response format with decimal strings
  const result = new Map<string, {
    unit: { id: string; code: string; name: string; symbol: string | null } | null;
    grand_total: string;
    warehouses: Array<{
      warehouse: { id: string; code: string; name: string };
      total_quantity: string;
      batches: Array<{
        batch_number: string | null;
        expiry_date: string | null;
        quantity: string;
        valuation_rate: string | null;
      }>;
    }>;
  }>();

  for (const [itemId, entry] of stockMap.entries()) {
    result.set(itemId, {
      unit: entry.unit,
      grand_total: entry.grand_total.toFixed(4),
      warehouses: Array.from(entry.warehouses.values()).map((wh) => ({
        warehouse: wh.warehouse,
        total_quantity: wh.total_quantity.toFixed(4),
        batches: wh.batches.map((b) => ({
          batch_number: b.batch_number,
          expiry_date: b.expiry_date,
          quantity: b.quantity.toFixed(4),
          valuation_rate: b.valuation_rate ? b.valuation_rate.toFixed(4) : null,
        })),
      })),
    });
  }

  return result;
}

/**
 * Validates opening stock business rules.
 * - Only STOCK items can have nonzero opening stock
 * - SERVICE and NON_STOCK must have opening_stock = 0
 * - NULL item_type treated as STOCK for legacy compatibility
 * - If opening_stock > 0, opening_warehouse_id is mandatory
 */
function validateOpeningStock(itemType: string | null | undefined, openingStock: Prisma.Decimal, openingWarehouseId: string | null | undefined): { valid: boolean; message?: string } {
  // Treat NULL/undefined item_type as STOCK for backwards compatibility
  const effectiveItemType = itemType ?? 'STOCK';

  // Only STOCK items can have nonzero opening stock
  if (effectiveItemType !== 'STOCK') {
    if (!openingStock.isZero()) {
      return { valid: false, message: `Item type '${effectiveItemType}' cannot have opening stock. Only 'STOCK' items can have nonzero opening stock.` };
    }
    return { valid: true }; // SERVICE/NON_STOCK with zero opening stock is allowed
  }

  // For STOCK items with positive opening stock, warehouse is mandatory
  if (!openingStock.isZero()) {
    if (!openingWarehouseId) {
      return { valid: false, message: 'Opening warehouse is required when opening stock is greater than zero' };
    }
  }

  return { valid: true };
}

/**
 * Builds the complete item response with nested related objects and A-Z pricing.
 * Applies company isolation checks on all related records.
 * Requires item to have item_prices, item_groups, brands, units_items_unit_idTounits,
 * units_items_alternate_unit_idTounits, tax_groups, warehouses included.
 */
function buildItemResponse(item: any, user: any, businessToday: Date, priceByCategory: Map<string, string>): any {
  const prices: Record<string, Prisma.Decimal | null> = {};
  for (const letter of PRICE_CATEGORIES) {
    const catId = priceByCategory.get(letter);
    const entries = item.item_prices.filter((p: any) => p.price_list_id === catId);
    const applicable = entries
      .filter(
        (p: any) =>
          isDateLteBusinessToday(p.effective_from, businessToday) &&
          isDateGteBusinessToday(p.effective_to, businessToday)
      )
      .sort(compareEffectiveFromDesc)[0];
    prices[`price_${letter.toLowerCase()}`] = applicable ? applicable.rate : null;
  }

  // Company isolation for related records
  const itemGroup = item.item_groups && item.item_groups.company_id === user.companyId
    ? { id: item.item_groups.id, name: item.item_groups.name }
    : null;
  const brand = item.brands && item.brands.company_id === user.companyId
    ? { id: item.brands.id, name: item.brands.name }
    : null;
  const unit = item.units_items_unit_idTounits && item.units_items_unit_idTounits.company_id === user.companyId
    ? { id: item.units_items_unit_idTounits.id, code: item.units_items_unit_idTounits.code, name: item.units_items_unit_idTounits.name, symbol: item.units_items_unit_idTounits.symbol }
    : null;
  const alternateUnit = item.units_items_alternate_unit_idTounits && item.units_items_alternate_unit_idTounits.company_id === user.companyId
    ? { id: item.units_items_alternate_unit_idTounits.id, code: item.units_items_alternate_unit_idTounits.code, name: item.units_items_alternate_unit_idTounits.name, symbol: item.units_items_alternate_unit_idTounits.symbol }
    : null;
  const taxGroup = item.tax_groups && item.tax_groups.company_id === user.companyId
    ? { id: item.tax_groups.id, name: item.tax_groups.name }
    : null;
  const openingWarehouse = item.warehouses && item.warehouses.company_id === user.companyId
    ? { id: item.warehouses.id, code: item.warehouses.code, name: item.warehouses.name }
    : null;

  return {
    ...item,
    ...prices,
    // Normalize NULL item_type to STOCK
    item_type: item.item_type ?? 'STOCK',
    // Include related objects with ID + display fields (company-isolated)
    item_group: itemGroup,
    brand: brand,
    unit: unit,
    alternate_unit: alternateUnit,
    tax_group: taxGroup,
    opening_warehouse: openingWarehouse,
  };
}

// Schema to track whether active_status was explicitly provided (not just defaulted)
const itemQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  search: z.string().optional(),
  group_id: z.string().uuid().optional(),
  is_active: z.coerce.boolean().optional(),
  // No default - we need to distinguish "not provided" from "explicitly provided"
  active_status: z.enum(['active', 'inactive', 'all']).optional(),
  sort_by: z.enum(['name', 'code', 'created_at', 'updated_at']).default('name'),
  sort_order: z.enum(['asc', 'desc']).default('asc'),
});

const PRICE_CATEGORIES = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

const convertDecimalSchema = z.string().regex(/^\d+(\.\d{1,6})?$/).refine((val) => new Prisma.Decimal(val).gt(0), {
  message: 'conversion_factor must be greater than zero',
});

const priceCategoryFields = Object.fromEntries(
  PRICE_CATEGORIES.map((letter) => [
    `price_${letter.toLowerCase()}`,
    z.string().regex(/^\d+(\.\d{1,4})?$/).optional().nullable(),
  ])
) as Record<string, z.ZodTypeAny>;

const itemCreateSchema = z.object({
  company_id: z.string().uuid(),
  unit_id: z.string().uuid(),
  alternate_unit_id: z.string().uuid().nullable().optional(),
  conversion_factor: z.string().regex(/^\d+(\.\d{1,6})?$/).nullable().optional(),
  conversion_direction: z.enum(['MAIN_TO_ALTERNATE', 'ALTERNATE_TO_MAIN']).nullable().optional(),
  group_id: z.string().uuid().optional(),
  tax_group_id: z.string().uuid().optional(),
  brand_id: z.string().uuid().optional(),
  code: z.string().max(100).optional(),
  name: z.string().min(1).max(255),
  alias: z.string().max(255).optional(),
  description: z.string().optional(),
  item_type: z.enum(['STOCK', 'NON_STOCK', 'SERVICE']).default('STOCK'),
  is_batch_tracked: z.boolean().default(false),
  is_serial_tracked: z.boolean().default(false),
  has_expiry: z.boolean().default(false),
  reorder_level: z.string().regex(/^\d+(\.\d{1,4})?$/).default('0'),
  reorder_quantity: z.string().regex(/^\d+(\.\d{1,4})?$/).default('0'),
  standard_rate: z.string().regex(/^\d+(\.\d{1,4})?$/).default('0'),
  standard_purchase_rate: z.string().regex(/^\d+(\.\d{1,4})?$/).default('0'),
  opening_stock: z.string().regex(/^\d+(\.\d{1,4})?$/).default('0'),
  opening_rate: z.string().regex(/^\d+(\.\d{1,4})?$/).default('0'),
  opening_warehouse_id: z.string().uuid().optional(),
  is_active: z.boolean().default(true),
  ...priceCategoryFields,
});

// Validation logic to enforce conversion configuration rules
function validateConversionConfig(
  altUnitId: string | null,
  conversionFactor: string | null,
  conversionDirection: 'MAIN_TO_ALTERNATE' | 'ALTERNATE_TO_MAIN' | null,
  unitId?: string | null
): { valid: boolean; message?: string } {
  // Case 1: No alternate unit configured - both fields must be null/omitted
  if (!altUnitId) {
    if (conversionFactor !== null || conversionDirection !== null) {
      return {
        valid: false,
        message: 'Conversion fields must be null when alternate_unit_id is not set'
      };
    }
    return { valid: true };
  }

  // Case 2: Alternate unit is configured - need full configuration with positive factor
  // Must have main unit, alternate unit, positive factor, and valid direction
  if (!unitId) {
    return {
      valid: false,
      message: 'Main unit (unit_id) is required when alternate_unit_id is set'
    };
  }

  // If factor or direction is provided (non-null), both must be provided and valid
  const factorProvided = conversionFactor !== null;
  const directionProvided = conversionDirection !== null;

  if (factorProvided || directionProvided) {
    if (!factorProvided) {
      return {
        valid: false,
        message: 'conversion_factor is required when conversion_direction is provided'
      };
    }
    if (!directionProvided) {
      return {
        valid: false,
        message: 'conversion_direction is required when conversion_factor is provided'
      };
    }
    // Both provided - validate factor is positive
    const factorValue = new Prisma.Decimal(conversionFactor!);
    if (!factorValue.gt(0)) {
      return {
        valid: false,
        message: 'conversion_factor must be greater than zero'
      };
    }
    // Direction already validated by enum
    return { valid: true };
  }

  // Both conversion fields are null - this is a legacy Item with alternate_unit but no conversion configured
  // This is valid for legacy compatibility
  return { valid: true };
}

const itemUpdateSchema = z.object({
  unit_id: z.string().uuid().nullable().optional(),
  alternate_unit_id: z.string().uuid().nullable().optional(),
  conversion_factor: z.string().regex(/^\d+(\.\d{1,6})?$/).nullable().optional(),
  conversion_direction: z.enum(['MAIN_TO_ALTERNATE', 'ALTERNATE_TO_MAIN']).nullable().optional(),
  group_id: z.string().uuid().nullable().optional(),
  tax_group_id: z.string().uuid().nullable().optional(),
  brand_id: z.string().uuid().nullable().optional(),
  opening_warehouse_id: z.string().uuid().nullable().optional(),
  code: z.string().max(100).nullable().optional(),
  name: z.string().min(1).max(255).optional(),
  alias: z.string().max(255).nullable().optional(),
  description: z.string().nullable().optional(),
  item_type: z.enum(['STOCK', 'NON_STOCK', 'SERVICE']).optional(),
  is_batch_tracked: z.boolean().optional(),
  is_serial_tracked: z.boolean().optional(),
  has_expiry: z.boolean().optional(),
  reorder_level: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
  reorder_quantity: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
  standard_rate: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
  standard_purchase_rate: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
  opening_stock: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
  opening_rate: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
  is_active: z.boolean().optional(),
  ...priceCategoryFields,
});

// JSON Schema versions for Fastify v5
const itemQueryJsonSchema = zodToJsonSchema(itemQuerySchema);
const itemCreateJsonSchema = zodToJsonSchema(itemCreateSchema);
const itemUpdateJsonSchema = zodToJsonSchema(itemUpdateSchema);

// Nested object schemas for related records
const itemGroupResponseSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
}).nullable();

const brandResponseSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
}).nullable();

const unitResponseSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  symbol: z.string().nullable(),
}).nullable();

const taxGroupResponseSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
}).nullable();

const warehouseResponseSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
}).nullable();

const itemResponseSchema = z.object({
  id: z.string().uuid(),
  company_id: z.string().uuid(),
  unit_id: z.string().uuid(),
  alternate_unit_id: z.string().uuid().nullable(),
  conversion_factor: z.string().regex(/^\d+(\.\d{1,6})?$/).nullable(),
  conversion_direction: z.enum(['MAIN_TO_ALTERNATE', 'ALTERNATE_TO_MAIN']).nullable(),
  group_id: z.string().uuid().nullable(),
  tax_group_id: z.string().uuid().nullable(),
  brand_id: z.string().uuid().nullable(),
  code: z.string().nullable(),
  name: z.string(),
  alias: z.string().nullable(),
  description: z.string().nullable(),
  item_type: z.string(),
  is_batch_tracked: z.boolean(),
  is_serial_tracked: z.boolean(),
  has_expiry: z.boolean(),
  reorder_level: z.instanceof(Prisma.Decimal),
  reorder_quantity: z.instanceof(Prisma.Decimal),
  standard_rate: z.instanceof(Prisma.Decimal),
  standard_purchase_rate: z.instanceof(Prisma.Decimal),
  opening_stock: z.instanceof(Prisma.Decimal),
  opening_rate: z.instanceof(Prisma.Decimal),
  opening_warehouse_id: z.string().uuid().nullable(),
  is_active: z.boolean(),
  // Related objects with ID + display fields
  item_group: itemGroupResponseSchema,
  brand: brandResponseSchema,
  unit: unitResponseSchema,
  alternate_unit: unitResponseSchema,
  tax_group: taxGroupResponseSchema,
  opening_warehouse: warehouseResponseSchema,
  // Stock aggregation (read-only)
  stock: z.object({
    unit: z.object({
      id: z.string().uuid(),
      code: z.string(),
      name: z.string(),
      symbol: z.string().nullable(),
    }).nullable(),
    grand_total: z.string(),
    warehouses: z.array(z.object({
      warehouse: z.object({
        id: z.string().uuid(),
        code: z.string(),
        name: z.string(),
      }),
      total_quantity: z.string(),
      batches: z.array(z.object({
        batch_number: z.string().nullable(),
        expiry_date: z.string().nullable(),
        quantity: z.string(),
        valuation_rate: z.string().nullable(),
      })),
    })),
  }).nullable(),
  ...Object.fromEntries(
    PRICE_CATEGORIES.map((letter) => [
      `price_${letter.toLowerCase()}`,
      z.instanceof(Prisma.Decimal).nullable(),
    ])
  ),
  created_at: z.date(),
  updated_at: z.date(),
});

const itemsListResponseSchema = z.object({
  data: z.array(itemResponseSchema),
  pagination: z.object({
    page: z.number(),
    limit: z.number(),
    total: z.number(),
    totalPages: z.number(),
  }),
});

export async function itemsRoutes(app: FastifyInstance): Promise<void> {
  // GET /api/items
  app.get(
    '/items',
    {
      schema: {
        tags: ['Items'],
        summary: 'List items with pagination and filters',
        querystring: itemQueryJsonSchema,
        response: {
          200: zodToJsonSchema(itemsListResponseSchema),
          400: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const user = request.user!;
      const query = request.query as z.infer<typeof itemQuerySchema>;
      const { page, limit, search, group_id, active_status, is_active, sort_by, sort_order } = query;

      // Check for conflicting active_status and is_active parameters
      const hasActiveStatus = Object.prototype.hasOwnProperty.call(query, 'active_status');
      const hasIsActive = Object.prototype.hasOwnProperty.call(query, 'is_active');

      if (hasActiveStatus && hasIsActive) {
        // Both provided - check for conflict
        const activeStatusValue = active_status;
        const isActiveValue = is_active;

        // active_status=all conflicts with any is_active value
        if (activeStatusValue === 'all') {
          return reply.code(400).send({
            error: 'Bad Request',
            message: 'Conflicting filters: active_status=all cannot be combined with is_active parameter',
          });
        }

        // active_status=active conflicts with is_active=false
        if (activeStatusValue === 'active' && isActiveValue === false) {
          return reply.code(400).send({
            error: 'Bad Request',
            message: 'Conflicting filters: active_status=active conflicts with is_active=false',
          });
        }

        // active_status=inactive conflicts with is_active=true
        if (activeStatusValue === 'inactive' && isActiveValue === true) {
          return reply.code(400).send({
            error: 'Bad Request',
            message: 'Conflicting filters: active_status=inactive conflicts with is_active=true',
          });
        }
        // If they agree (active+true, inactive+false), allow through - active_status takes precedence
      }

      // Determine effective filter
      // Priority: explicit active_status > explicit is_active > default (active)
      let effectiveIsActive: boolean | undefined;
      if (hasActiveStatus) {
        if (active_status === 'active') effectiveIsActive = true;
        else if (active_status === 'inactive') effectiveIsActive = false;
        // 'all' means no filter
      } else if (hasIsActive) {
        effectiveIsActive = is_active;
      } else {
        // Neither provided - default to active only
        effectiveIsActive = true;
      }

      // Build where clause
      const where: Prisma.ItemWhereInput = {
        company_id: user.companyId,
        ...(group_id && { group_id }),
        ...(search && {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { code: { contains: search, mode: 'insensitive' } },
            { alias: { contains: search, mode: 'insensitive' } },
          ],
        }),
      };

      if (effectiveIsActive !== undefined) {
        where.is_active = effectiveIsActive;
      }

      const [items, total] = await Promise.all([
        app.prisma.item.findMany({
          where,
          orderBy: { [sort_by]: sort_order },
          skip: (page - 1) * limit,
          take: limit,
          include: {
            item_prices: { include: { item_price_lists: true } },
            item_groups: { select: { id: true, name: true, company_id: true } },
            brands: { select: { id: true, name: true, company_id: true } },
            units_items_unit_idTounits: { select: { id: true, code: true, name: true, symbol: true, company_id: true } },
            units_items_alternate_unit_idTounits: { select: { id: true, code: true, name: true, symbol: true, company_id: true } },
            tax_groups: { select: { id: true, name: true, company_id: true } },
            warehouses: { select: { id: true, code: true, name: true, company_id: true } },
          },
        }),
        app.prisma.item.count({ where }),
      ]);

      const priceLists = await app.prisma.itemPriceList.findMany({
        where: { company_id: user.companyId },
      });
      const priceByCategory = Object.fromEntries(
        priceLists.map((pl) => [pl.category_code, pl.id])
      );
      const priceByCategoryMap = new Map(Object.entries(priceByCategory));
      const businessToday = getBusinessTodayUtc();

      // Aggregate stock balances for all items in this page (single query - no N+1)
      const itemIds = items.map((item) => item.id);
      const stockAggregation = await aggregateStockBalances(app.prisma, user.companyId, itemIds);

      return {
        data: items.map((item) => {
          const baseResponse = buildItemResponse(item, user, businessToday, priceByCategoryMap);
          const effectiveItemType = item.item_type ?? 'STOCK';
          // STOCK and NULL item_type get stock; NON_STOCK and SERVICE do not
          if (effectiveItemType === 'STOCK') {
            const stock = stockAggregation.get(item.id);
            if (stock) {
              return { ...baseResponse, stock };
            }
            // STOCK item with no balances - return zero grand total and empty warehouses
            return {
              ...baseResponse,
              stock: {
                unit: item.units_items_unit_idTounits && item.units_items_unit_idTounits.company_id === user.companyId
                  ? { id: item.units_items_unit_idTounits.id, code: item.units_items_unit_idTounits.code, name: item.units_items_unit_idTounits.name, symbol: item.units_items_unit_idTounits.symbol }
                  : null,
                grand_total: '0.0000',
                warehouses: [],
              },
            };
          }
          // NON_STOCK and SERVICE: no tracked stock
          return { ...baseResponse, stock: null };
        }),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      };
    }
  );

  // GET /api/items/:id
  app.get(
    '/items/:id',
    {
      schema: {
        tags: ['Items'],
        summary: 'Get item by ID',
        params: zodToJsonSchema(z.object({ id: z.string().uuid() })),
        response: {
          200: zodToJsonSchema(itemResponseSchema),
          404: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
      const user = request.user!;
      const params = request.params as { id: string };

      const item = await app.prisma.item.findFirst({
        where: { id: params.id, company_id: user.companyId },
        include: {
          item_prices: { include: { item_price_lists: true } },
          item_groups: { select: { id: true, name: true, company_id: true } },
          brands: { select: { id: true, name: true, company_id: true } },
          units_items_unit_idTounits: { select: { id: true, code: true, name: true, symbol: true, company_id: true } },
          units_items_alternate_unit_idTounits: { select: { id: true, code: true, name: true, symbol: true, company_id: true } },
          tax_groups: { select: { id: true, name: true, company_id: true } },
          warehouses: { select: { id: true, code: true, name: true, company_id: true } },
        },
      });

      if (!item) {
        return reply.code(404).send({ error: 'Not Found', message: 'Item not found' });
      }

      const priceLists = await app.prisma.itemPriceList.findMany({
        where: { company_id: user.companyId },
      });
      const priceByCategory = Object.fromEntries(
        priceLists.map((pl) => [pl.category_code, pl.id])
      );
      const priceByCategoryMap = new Map(Object.entries(priceByCategory));
      const businessToday = getBusinessTodayUtc();

      // Aggregate stock balance for this single item (shared helper)
      const stockAggregation = await aggregateStockBalances(app.prisma, user.companyId, [item.id]);
      const effectiveItemType = item.item_type ?? 'STOCK';
      const baseResponse = buildItemResponse(item, user, businessToday, priceByCategoryMap);

      let response: any;
      if (effectiveItemType === 'STOCK') {
        const stock = stockAggregation.get(item.id);
        if (stock) {
          response = { ...baseResponse, stock };
        } else {
          // STOCK item with no balances - return zero grand total and empty warehouses
          response = {
            ...baseResponse,
            stock: {
              unit: item.units_items_unit_idTounits && item.units_items_unit_idTounits.company_id === user.companyId
                ? { id: item.units_items_unit_idTounits.id, code: item.units_items_unit_idTounits.code, name: item.units_items_unit_idTounits.name, symbol: item.units_items_unit_idTounits.symbol }
                : null,
              grand_total: '0.0000',
              warehouses: [],
            },
          };
        }
      } else {
        // NON_STOCK and SERVICE: no tracked stock
        response = { ...baseResponse, stock: null };
      }

      return reply.code(200).send(response);
    }
  );

  // POST /api/items
  app.post(
    '/items',
    {
      schema: {
        tags: ['Items'],
        summary: 'Create a new item',
        body: itemCreateJsonSchema,
        response: {
          201: zodToJsonSchema(itemResponseSchema),
          400: zodToJsonSchema(z.object({ error: z.string(), message: z.string(), issues: z.array(z.any()).optional() })),
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
          409: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
      const user = request.user!;
      const data = request.body as z.infer<typeof itemCreateSchema>;

      // Verify company access
      if (data.company_id !== user.companyId) {
        return reply.code(403).send({ error: 'Forbidden', message: 'Cannot create item for another company' });
      }

      // Check for duplicate code within company
      if (data.code) {
        const existing = await app.prisma.item.findFirst({
          where: { company_id: user.companyId, code: data.code },
        });
        if (existing) {
          return reply.code(409).send({ error: 'Conflict', message: 'Item code already exists' });
        }
      }

      // Validate company ownership for all related IDs
      if (data.group_id) {
        const result = await validateCompanyOwnership(app.prisma, 'itemGroup', data.group_id, user.companyId, reply);
        if (!result) return;
      }
      if (data.unit_id) {
        const result = await validateCompanyOwnership(app.prisma, 'unit', data.unit_id, user.companyId, reply);
        if (!result) return;
      }
      if (data.alternate_unit_id) {
        const result = await validateCompanyOwnership(app.prisma, 'unit', data.alternate_unit_id, user.companyId, reply);
        if (!result) return;
      }
      if (data.tax_group_id) {
        const result = await validateCompanyOwnership(app.prisma, 'taxGroup', data.tax_group_id, user.companyId, reply);
        if (!result) return;
      }
      if (data.brand_id) {
        const result = await validateCompanyOwnership(app.prisma, 'brand', data.brand_id, user.companyId, reply);
        if (!result) return;
      }
      if (data.opening_warehouse_id) {
        const result = await validateCompanyOwnership(app.prisma, 'warehouse', data.opening_warehouse_id, user.companyId, reply);
        if (!result) return;
      }

      // Validate opening stock business rules
      const openingStock = new Prisma.Decimal(data.opening_stock);
      const openingRate = new Prisma.Decimal(data.opening_rate);
      const openingValidation = validateOpeningStock(data.item_type, openingStock, data.opening_warehouse_id);
      if (!openingValidation.valid) {
        return reply.code(400).send({ error: 'Bad Request', message: openingValidation.message });
      }

      // Validate conversion configuration
      // For POST: if alternate_unit_id is omitted or null, conversion fields must be omitted or null
      // If alternate_unit_id is provided, both conversion fields must be provided and valid
      const postAlternateUnitId = data.alternate_unit_id ?? null;
      const postConversionFactor = data.conversion_factor ?? null;
      const postConversionDirection = (data.conversion_direction ?? null) as ('MAIN_TO_ALTERNATE' | 'ALTERNATE_TO_MAIN' | null);

      const conversionValidation = validateConversionConfig(
        postAlternateUnitId,
        postConversionFactor,
        postConversionDirection,
        data.unit_id
      );
      if (!conversionValidation.valid) {
        return reply.code(400).send({ error: 'Bad Request', message: conversionValidation.message });
      }

      // Convert string decimals to Prisma.Decimal
      const createData: Prisma.ItemCreateInput = {
        ...data,
        companies: { connect: { id: data.company_id } },
        reorder_level: new Prisma.Decimal(data.reorder_level),
        reorder_quantity: new Prisma.Decimal(data.reorder_quantity),
        standard_rate: new Prisma.Decimal(data.standard_rate),
        standard_purchase_rate: new Prisma.Decimal(data.standard_purchase_rate),
        opening_stock: new Prisma.Decimal(data.opening_stock),
        opening_rate: new Prisma.Decimal(data.opening_rate),
        ...(data.group_id && { item_groups: { connect: { id: data.group_id } } }),
        ...(data.unit_id && { units_items_unit_idTounits: { connect: { id: data.unit_id } } }),
        ...(data.alternate_unit_id && { units_items_alternate_unit_idTounits: { connect: { id: data.alternate_unit_id } } }),
        ...(data.tax_group_id && { tax_groups: { connect: { id: data.tax_group_id } } }),
        ...(data.brand_id && { brands: { connect: { id: data.brand_id } } }),
        ...(data.opening_warehouse_id && { warehouses: { connect: { id: data.opening_warehouse_id } } }),
      };

      // Remove fields that are handled by relations
      delete (createData as any).company_id;
      delete (createData as any).group_id;
      delete (createData as any).unit_id;
      delete (createData as any).alternate_unit_id;
      delete (createData as any).tax_group_id;
      delete (createData as any).brand_id;
      delete (createData as any).opening_warehouse_id;

      // Remove price category fields from item create data
      for (const letter of PRICE_CATEGORIES) {
        delete (createData as any)[`price_${letter.toLowerCase()}`];
      }

      // Build price category writes
      const priceWrites: { price_list_id: string; rate: Prisma.Decimal }[] = [];
      const dataAny = data as any;
      for (const letter of PRICE_CATEGORIES) {
        const rateVal = dataAny[`price_${letter.toLowerCase()}`];
        if (rateVal === undefined) continue;
        const priceList = await app.prisma.itemPriceList.findUnique({
          where: { company_id_category_code: { company_id: data.company_id, category_code: letter } },
        });
        if (!priceList) {
          return reply.code(400).send({ error: 'Bad Request', message: `Price list for category ${letter} does not exist` });
        }
        if (rateVal !== null) {
          priceWrites.push({
            price_list_id: priceList.id,
            rate: new Prisma.Decimal(rateVal),
          });
        }
      }

      try {
        const businessToday = getBusinessTodayUtc();
        const item = await app.prisma.$transaction(async (prisma) => {
          const created = await prisma.item.create({ data: createData });

          // Initialize opening stock if > 0
          if (!openingStock.isZero()) {
            // Get default financial year for the company (must be open)
            const financialYear = await prisma.financialYear.findFirst({
              where: { company_id: data.company_id, is_default: true, is_closed: false },
            });

            if (!financialYear) {
              throw new Error('No open default financial year configured for company');
            }

            // Create StockBalance
            const stockBalance = await prisma.stockBalance.create({
              data: {
                company_id: data.company_id,
                item_id: created.id,
                warehouse_id: data.opening_warehouse_id!,
                batch_number: null,
                quantity: openingStock,
                valuation_rate: openingRate,
                valuation_amount: openingStock.mul(openingRate),
                last_transaction_date: new Date(),
              },
            });

            // Create StockLedger entry with transaction_type OPENING
            await prisma.stockLedger.create({
              data: {
                company_id: data.company_id,
                financial_year_id: financialYear.id,
                item_id: created.id,
                warehouse_id: data.opening_warehouse_id!,
                batch_number: null,
                transaction_type: 'OPENING',
                direction: 'IN',
                quantity: openingStock,
                rate: openingRate,
                amount: openingStock.mul(openingRate),
                running_balance: openingStock,
                valuation_rate: openingRate,
                valuation_amount: openingStock.mul(openingRate),
                narration: 'Opening stock',
              },
            });
          }

          for (const w of priceWrites) {
            await prisma.itemPrice.upsert({
              where: { price_list_id_item_id_effective_from: { price_list_id: w.price_list_id, item_id: created.id, effective_from: businessToday } },
              update: { rate: w.rate },
              create: { company_id: data.company_id, price_list_id: w.price_list_id, item_id: created.id, rate: w.rate, effective_from: businessToday },
            });
          }
          return prisma.item.findUniqueOrThrow({
            where: { id: created.id },
            include: {
              item_prices: { include: { item_price_lists: true } },
              item_groups: { select: { id: true, name: true, company_id: true } },
              brands: { select: { id: true, name: true, company_id: true } },
              units_items_unit_idTounits: { select: { id: true, code: true, name: true, symbol: true, company_id: true } },
              units_items_alternate_unit_idTounits: { select: { id: true, code: true, name: true, symbol: true, company_id: true } },
              tax_groups: { select: { id: true, name: true, company_id: true } },
              warehouses: { select: { id: true, code: true, name: true, company_id: true } },
            },
          });
        });

        const priceLists = await app.prisma.itemPriceList.findMany({
          where: { company_id: data.company_id },
        });
        const priceByCategoryMap = new Map(
          priceLists.map((pl) => [pl.category_code, pl.id])
        );

        const response = buildItemResponse(item, user, businessToday, priceByCategoryMap);

        // Attach stock aggregation for POST response (consistent with GET List/Detail)
        const stockAggregation = await aggregateStockBalances(app.prisma, user.companyId, [item.id]);
        const effectiveItemType = item.item_type ?? 'STOCK';
        if (effectiveItemType === 'STOCK') {
          const stock = stockAggregation.get(item.id);
          if (stock) {
            response.stock = stock;
          } else {
            // STOCK item with no balances - return zero grand total and empty warehouses
            response.stock = {
              unit: item.units_items_unit_idTounits && item.units_items_unit_idTounits.company_id === user.companyId
                ? { id: item.units_items_unit_idTounits.id, code: item.units_items_unit_idTounits.code, name: item.units_items_unit_idTounits.name, symbol: item.units_items_unit_idTounits.symbol }
                : null,
              grand_total: '0.0000',
              warehouses: [],
            };
          }
        } else {
          // NON_STOCK and SERVICE: no tracked stock
          response.stock = null;
        }

        return reply.code(201).send(response);
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          return reply.code(409).send({ error: 'Conflict', message: 'Item code already exists' });
        }
        throw err;
      }
    }
  );

  // PUT /api/items/:id
  app.put(
    '/items/:id',
    {
      schema: {
        tags: ['Items'],
        summary: 'Update an item',
        params: zodToJsonSchema(z.object({ id: z.string().uuid() })),
        body: itemUpdateJsonSchema,
        response: {
          200: zodToJsonSchema(itemResponseSchema),
          400: zodToJsonSchema(z.object({ error: z.string(), message: z.string(), issues: z.array(z.any()).optional() })),
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
          404: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
          409: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
      const user = request.user!;
      const params = request.params as { id: string };
      const { id } = params;
      const data = request.body as z.infer<typeof itemUpdateSchema>;

      // Check ownership
      const existing = await app.prisma.item.findFirst({
        where: { id, company_id: user.companyId },
      });

      if (!existing) {
        return reply.code(404).send({ error: 'Not Found', message: 'Item not found' });
      }

      // Check for duplicate code if being updated
      if (data.code && data.code !== existing.code) {
        const duplicate = await app.prisma.item.findFirst({
          where: { company_id: user.companyId, code: data.code, NOT: { id } },
        });
        if (duplicate) {
          return reply.code(409).send({ error: 'Conflict', message: 'Item code already exists' });
        }
      }

      // Validate company ownership for all related IDs (if provided)
      // Note: explicit null is allowed to clear a relation (handled later), omitted fields preserve existing
      if (data.group_id !== undefined) {
        if (data.group_id === null) {
          // Allow clearing - relation will be disconnected later
        } else {
          const result = await validateCompanyOwnership(app.prisma, 'itemGroup', data.group_id, user.companyId, reply);
          if (!result) return;
        }
      }
      if (data.unit_id !== undefined) {
        if (data.unit_id === null) {
          // Allow clearing
        } else {
          const result = await validateCompanyOwnership(app.prisma, 'unit', data.unit_id, user.companyId, reply);
          if (!result) return;
        }
      }
      if (data.alternate_unit_id !== undefined) {
        if (data.alternate_unit_id === null) {
          // Allow clearing
        } else {
          const result = await validateCompanyOwnership(app.prisma, 'unit', data.alternate_unit_id, user.companyId, reply);
          if (!result) return;
        }
      }
      if (data.tax_group_id !== undefined) {
        if (data.tax_group_id === null) {
          // Allow clearing
        } else {
          const result = await validateCompanyOwnership(app.prisma, 'taxGroup', data.tax_group_id, user.companyId, reply);
          if (!result) return;
        }
      }
      if (data.brand_id !== undefined) {
        if (data.brand_id === null) {
          // Allow clearing
        } else {
          const result = await validateCompanyOwnership(app.prisma, 'brand', data.brand_id, user.companyId, reply);
          if (!result) return;
        }
      }
      if (data.opening_warehouse_id !== undefined) {
        if (data.opening_warehouse_id === null) {
          // Allow clearing
        } else {
          const result = await validateCompanyOwnership(app.prisma, 'warehouse', data.opening_warehouse_id, user.companyId, reply);
          if (!result) return;
        }
      }

      // Validate opening stock business rules using effective values (existing merged with request)
      const effectiveItemType = data.item_type ?? existing.item_type;
      const effectiveOpeningStock = data.opening_stock !== undefined ? new Prisma.Decimal(data.opening_stock) : (existing.opening_stock ?? new Prisma.Decimal(0));
      const effectiveOpeningWarehouseId = data.opening_warehouse_id !== undefined ? data.opening_warehouse_id : existing.opening_warehouse_id;
      const openingValidation = validateOpeningStock(effectiveItemType, effectiveOpeningStock, effectiveOpeningWarehouseId);
      if (!openingValidation.valid) {
        return reply.code(400).send({ error: 'Bad Request', message: openingValidation.message });
      }

      // Validate merged conversion configuration
      // Distinguish omitted fields from explicit null using hasOwnProperty
      const hasAlternateUnitId = Object.prototype.hasOwnProperty.call(data, 'alternate_unit_id');
      const hasConversionFactor = Object.prototype.hasOwnProperty.call(data, 'conversion_factor');
      const hasConversionDirection = Object.prototype.hasOwnProperty.call(data, 'conversion_direction');
      const hasUnitId = Object.prototype.hasOwnProperty.call(data, 'unit_id');

      // Build effective values based on explicit presence
      let effectiveAlternateUnitId = (hasAlternateUnitId ? data.alternate_unit_id : existing.alternate_unit_id) ?? null;
      const effectiveUnitId = (hasUnitId ? data.unit_id : existing.unit_id) ?? null;

      // Determine effective conversion factor and direction
      // For factor-only or direction-only updates, merge with existing values
      let effectiveConversionFactor: string | null;
      let effectiveConversionDirection: 'MAIN_TO_ALTERNATE' | 'ALTERNATE_TO_MAIN' | null;

      const existingConversionDirection = existing.conversion_direction as 'MAIN_TO_ALTERNATE' | 'ALTERNATE_TO_MAIN' | null;
      const isExistingConfigured = existing.conversion_factor !== null && existing.conversion_direction !== null;

      if (hasConversionFactor && hasConversionDirection) {
        // Both explicitly provided - use new values (even if null)
        // TypeScript narrowing: hasOwnProperty means value is string | null, not undefined
        effectiveConversionFactor = data.conversion_factor as string | null;
        effectiveConversionDirection = data.conversion_direction as 'MAIN_TO_ALTERNATE' | 'ALTERNATE_TO_MAIN' | null;
      } else if (hasConversionFactor && !hasConversionDirection) {
        // Factor-only update: use new factor, preserve existing direction
        // TypeScript narrowing: hasOwnProperty means value is string | null
        effectiveConversionFactor = data.conversion_factor as string | null;
        effectiveConversionDirection = existingConversionDirection;
      } else if (!hasConversionFactor && hasConversionDirection) {
        // Direction-only update: use new direction, preserve existing factor
        effectiveConversionFactor = existing.conversion_factor?.toString() ?? null;
        effectiveConversionDirection = data.conversion_direction as 'MAIN_TO_ALTERNATE' | 'ALTERNATE_TO_MAIN' | null;
      } else {
        // Neither provided - preserve existing
        effectiveConversionFactor = existing.conversion_factor?.toString() ?? null;
        effectiveConversionDirection = existingConversionDirection;
      }

      // If alternate_unit_id is being explicitly changed to a different non-null value, require new conversion config
      if (hasAlternateUnitId && effectiveAlternateUnitId !== existing.alternate_unit_id && effectiveAlternateUnitId !== null) {
        // Alternate unit is changing - must provide complete conversion config (both fields non-null)
        if (!hasConversionFactor || !hasConversionDirection) {
          return reply.code(400).send({
            error: 'Bad Request',
            message: 'When changing alternate_unit_id, both conversion_factor and conversion_direction must be explicitly provided'
          });
        }
        if (data.conversion_factor === null || data.conversion_direction === null) {
          return reply.code(400).send({
            error: 'Bad Request',
            message: 'When changing alternate_unit_id, conversion_factor and conversion_direction must be non-null'
          });
        }
      }

      // If alternate_unit_id is being explicitly set to null, clear conversion fields automatically
      // Before validation, calculate the effective configuration as:
      // - alternateUnitId = null
      // - conversionFactor = null
      // - conversionDirection = null
      // This prevents validation from rejecting the request with old conversion values against no alternate unit.
      const explicitAlternateUnitIdNull = hasAlternateUnitId && data.alternate_unit_id === null;

      if (explicitAlternateUnitIdNull) {
        effectiveAlternateUnitId = null;
        effectiveConversionFactor = null;
        effectiveConversionDirection = null;
      }

      // Validate the merged effective configuration
      const conversionValidation = validateConversionConfig(
        effectiveAlternateUnitId,
        effectiveConversionFactor,
        effectiveConversionDirection,
        effectiveUnitId
      );
      if (!conversionValidation.valid) {
        return reply.code(400).send({ error: 'Bad Request', message: conversionValidation.message });
      }
      const explicitConversionFactorNull = hasConversionFactor && data.conversion_factor === null;
      const explicitConversionDirectionNull = hasConversionDirection && data.conversion_direction === null;

      // Protect configured conversion from accidental clearing:
      // If existing item has configured conversion (both non-null), reject explicit NULL for BOTH fields
      // while retaining the same Alternate Unit
      if (isExistingConfigured && explicitConversionFactorNull && explicitConversionDirectionNull) {
        // Check if alternate_unit_id is NOT being cleared (i.e., staying the same or also being explicitly set to same value)
        const altUnitEffectivelyCleared = explicitAlternateUnitIdNull;
        if (!altUnitEffectivelyCleared) {
          return reply.code(400).send({
            error: 'Bad Request',
            message: 'Cannot clear both conversion_factor and conversion_direction while alternate_unit_id remains set. To remove conversion, set alternate_unit_id to null.'
          });
        }
      }

      // Convert string decimals to Prisma.Decimal
      const updateData: Prisma.ItemUpdateInput = { ...data };
      if (data.reorder_level) updateData.reorder_level = new Prisma.Decimal(data.reorder_level);
      if (data.reorder_quantity) updateData.reorder_quantity = new Prisma.Decimal(data.reorder_quantity);
      if (data.standard_rate) updateData.standard_rate = new Prisma.Decimal(data.standard_rate);
      if (data.standard_purchase_rate) updateData.standard_purchase_rate = new Prisma.Decimal(data.standard_purchase_rate);
      if (data.opening_stock) updateData.opening_stock = new Prisma.Decimal(data.opening_stock);
      if (data.opening_rate) updateData.opening_rate = new Prisma.Decimal(data.opening_rate);

      // Handle conversion fields
      if (hasConversionFactor) {
        updateData.conversion_factor = data.conversion_factor ? new Prisma.Decimal(data.conversion_factor) : null;
      }
      if (hasConversionDirection) {
        updateData.conversion_direction = data.conversion_direction;
      }
      // If alternate_unit_id is explicitly set to null, ensure conversion fields are cleared
      if (explicitAlternateUnitIdNull) {
        updateData.conversion_factor = null;
        updateData.conversion_direction = null;
      }

      // Handle relations (support omitted, explicit null, and UUID)
      if (data.group_id !== undefined) {
        updateData.item_groups = data.group_id === null ? { disconnect: true } : { connect: { id: data.group_id } };
      }
      if (data.unit_id !== undefined) {
        updateData.units_items_unit_idTounits = data.unit_id === null ? { disconnect: true } : { connect: { id: data.unit_id } };
      }
      if (data.alternate_unit_id !== undefined) {
        updateData.units_items_alternate_unit_idTounits = data.alternate_unit_id === null ? { disconnect: true } : { connect: { id: data.alternate_unit_id } };
      }
      if (data.tax_group_id !== undefined) {
        updateData.tax_groups = data.tax_group_id === null ? { disconnect: true } : { connect: { id: data.tax_group_id } };
      }
      if (data.brand_id !== undefined) {
        updateData.brands = data.brand_id === null ? { disconnect: true } : { connect: { id: data.brand_id } };
      }
      if (data.opening_warehouse_id !== undefined) {
        updateData.warehouses = data.opening_warehouse_id === null ? { disconnect: true } : { connect: { id: data.opening_warehouse_id } };
      }

      // Remove relation fields from direct update
      delete (updateData as any).group_id;
      delete (updateData as any).unit_id;
      delete (updateData as any).alternate_unit_id;
      delete (updateData as any).tax_group_id;
      delete (updateData as any).brand_id;
      delete (updateData as any).opening_warehouse_id;
      delete (updateData as any).company_id;

      // Remove price category fields from item update data
      for (const letter of PRICE_CATEGORIES) {
        delete (updateData as any)[`price_${letter.toLowerCase()}`];
      }

      // Build price category writes
      const priceWrites: { price_list_id: string; rate: Prisma.Decimal | null; clear: boolean }[] = [];
      const dataAny = data as any;
      for (const letter of PRICE_CATEGORIES) {
        const rateVal = dataAny[`price_${letter.toLowerCase()}`];
        if (rateVal === undefined) continue;
        const priceList = await app.prisma.itemPriceList.findUnique({
          where: { company_id_category_code: { company_id: user.companyId, category_code: letter } },
        });
        if (!priceList) {
          return reply.code(400).send({ error: 'Bad Request', message: `Price list for category ${letter} does not exist` });
        }
        priceWrites.push({
          price_list_id: priceList.id,
          rate: rateVal === null ? null : new Prisma.Decimal(rateVal),
          clear: rateVal === null,
        });
      }

      const businessToday = getBusinessTodayUtc();
      try {
        const item = await app.prisma.$transaction(async (prisma) => {
          const updated = await prisma.item.update({
            where: { id },
            data: updateData,
          });
          for (const w of priceWrites) {
            if (w.clear) {
              // Delete only current applicable rate:
              // (effective_from IS NULL OR effective_from <= businessToday)
              // AND (effective_to IS NULL OR effective_to >= businessToday)
              // Fetch ALL matching candidates, then use JS comparator: non-null dates first (latest first), nulls last, id asc
              const candidates = await prisma.itemPrice.findMany({
                where: {
                  price_list_id: w.price_list_id,
                  item_id: id,
                  OR: [
                    { effective_from: null },
                    { effective_from: { lte: businessToday } },
                  ],
                  AND: [
                    { OR: [{ effective_to: null }, { effective_to: { gte: businessToday } }] },
                  ],
                },
                // Prisma orderBy puts NULL first with 'desc'; we sort in JS for correct NULLS LAST behavior
                orderBy: [{ effective_from: 'desc' }, { id: 'asc' }],
              });
              // Apply deterministic ordering: non-null effective_from first (latest), then nulls, then id asc
              const toDelete = candidates.sort(compareEffectiveFromDesc)[0];
              if (toDelete) {
                await prisma.itemPrice.delete({
                  where: { id: toDelete.id },
                });
              }
            } else if (w.rate !== null) {
              await prisma.itemPrice.upsert({
                where: { price_list_id_item_id_effective_from: { price_list_id: w.price_list_id, item_id: id, effective_from: businessToday } },
                update: { rate: w.rate },
                create: { company_id: user.companyId, price_list_id: w.price_list_id, item_id: id, rate: w.rate, effective_from: businessToday },
              });
            }
          }
          return prisma.item.findUniqueOrThrow({
            where: { id },
            include: {
              item_prices: { include: { item_price_lists: true } },
              item_groups: { select: { id: true, name: true, company_id: true } },
              brands: { select: { id: true, name: true, company_id: true } },
              units_items_unit_idTounits: { select: { id: true, code: true, name: true, symbol: true, company_id: true } },
              units_items_alternate_unit_idTounits: { select: { id: true, code: true, name: true, symbol: true, company_id: true } },
              tax_groups: { select: { id: true, name: true, company_id: true } },
              warehouses: { select: { id: true, code: true, name: true, company_id: true } },
            },
          });
        });

        const priceLists = await app.prisma.itemPriceList.findMany({
          where: { company_id: user.companyId },
        });
        const priceByCategoryMap = new Map(
          priceLists.map((pl) => [pl.category_code, pl.id])
        );

        const response = buildItemResponse(item, user, businessToday, priceByCategoryMap);

        // Attach stock aggregation for PUT response (consistent with GET List/Detail)
        const stockAggregation = await aggregateStockBalances(app.prisma, user.companyId, [item.id]);
        const effectiveItemType = item.item_type ?? 'STOCK';
        if (effectiveItemType === 'STOCK') {
          const stock = stockAggregation.get(item.id);
          if (stock) {
            response.stock = stock;
          } else {
            // STOCK item with no balances - return zero grand total and empty warehouses
            response.stock = {
              unit: item.units_items_unit_idTounits && item.units_items_unit_idTounits.company_id === user.companyId
                ? { id: item.units_items_unit_idTounits.id, code: item.units_items_unit_idTounits.code, name: item.units_items_unit_idTounits.name, symbol: item.units_items_unit_idTounits.symbol }
                : null,
              grand_total: '0.0000',
              warehouses: [],
            };
          }
        } else {
          // NON_STOCK and SERVICE: no tracked stock
          response.stock = null;
        }

        return reply.code(200).send(response);
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          return reply.code(409).send({ error: 'Conflict', message: 'Item code already exists' });
        }
        throw err;
      }
    }
  );

  // DELETE /api/items/:id
  app.delete(
    '/items/:id',
    {
      schema: {
        tags: ['Items'],
        summary: 'Delete an item (soft delete by setting is_active=false)',
        params: zodToJsonSchema(z.object({ id: z.string().uuid() })),
        response: {
          200: zodToJsonSchema(z.object({ message: z.string() })),
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
          404: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
      const user = request.user!;
      const params = request.params as { id: string };
      const { id } = params;

      const existing = await app.prisma.item.findFirst({
        where: { id, company_id: user.companyId },
      });

      if (!existing) {
        return reply.code(404).send({ error: 'Not Found', message: 'Item not found' });
      }

      // Soft delete
      await app.prisma.item.update({
        where: { id },
        data: { is_active: false },
      });

      return reply.code(200).send({ message: 'Item deactivated successfully' });
    }
  );
}