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

const itemQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  search: z.string().optional(),
  group_id: z.string().uuid().optional(),
  is_active: z.coerce.boolean().optional(),
  sort_by: z.enum(['name', 'code', 'created_at', 'updated_at']).default('name'),
  sort_order: z.enum(['asc', 'desc']).default('asc'),
});

const PRICE_CATEGORIES = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

const priceCategoryFields = Object.fromEntries(
  PRICE_CATEGORIES.map((letter) => [
    `price_${letter.toLowerCase()}`,
    z.string().regex(/^\d+(\.\d{1,4})?$/).optional().nullable(),
  ])
) as Record<string, z.ZodTypeAny>;

const itemCreateSchema = z.object({
  company_id: z.string().uuid(),
  group_id: z.string().uuid().optional(),
  unit_id: z.string().uuid().optional(),
  alternate_unit_id: z.string().uuid().optional(),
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

const itemUpdateSchema = itemCreateSchema.partial().omit({ company_id: true }).extend({
  group_id: z.string().uuid().nullable().optional(),
  unit_id: z.string().uuid().nullable().optional(),
  alternate_unit_id: z.string().uuid().nullable().optional(),
  tax_group_id: z.string().uuid().nullable().optional(),
  brand_id: z.string().uuid().nullable().optional(),
  opening_warehouse_id: z.string().uuid().nullable().optional(),
});

// JSON Schema versions for Fastify v5
const itemQueryJsonSchema = zodToJsonSchema(itemQuerySchema);
const itemCreateJsonSchema = zodToJsonSchema(itemCreateSchema);
const itemUpdateJsonSchema = zodToJsonSchema(itemUpdateSchema);

const itemResponseSchema = z.object({
  id: z.string().uuid(),
  company_id: z.string().uuid(),
  group_id: z.string().uuid().nullable(),
  unit_id: z.string().uuid().nullable(),
  alternate_unit_id: z.string().uuid().nullable(),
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
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const user = request.user!;
      const query = request.query as z.infer<typeof itemQuerySchema>;
      const { page, limit, search, group_id, is_active, sort_by, sort_order } = query;

      const where: Prisma.ItemWhereInput = {
        company_id: user.companyId,
        ...(group_id && { group_id }),
        ...(is_active !== undefined && { is_active }),
        ...(search && {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { code: { contains: search, mode: 'insensitive' } },
            { alias: { contains: search, mode: 'insensitive' } },
          ],
        }),
      };

      const [items, total] = await Promise.all([
        app.prisma.item.findMany({
          where,
          orderBy: { [sort_by]: sort_order },
          skip: (page - 1) * limit,
          take: limit,
          include: {
            item_prices: { include: { item_price_lists: true } },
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
      const businessToday = getBusinessTodayUtc();

      return {
        data: items.map((item) => {
          const prices: Record<string, Prisma.Decimal | null> = {};
          for (const letter of PRICE_CATEGORIES) {
            const catId = priceByCategory[letter];
            const entries = item.item_prices.filter((p) => p.price_list_id === catId);
            const applicable = entries
              .filter(
                (p) =>
                  isDateLteBusinessToday(p.effective_from, businessToday) &&
                  isDateGteBusinessToday(p.effective_to, businessToday)
              )
              .sort(compareEffectiveFromDesc)[0];
            prices[`price_${letter.toLowerCase()}`] = applicable ? applicable.rate : null;
          }
          return { ...item, ...prices };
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
        include: { item_prices: { include: { item_price_lists: true } } },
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
      const businessToday = getBusinessTodayUtc();

      const prices: Record<string, Prisma.Decimal | null> = {};
      for (const letter of PRICE_CATEGORIES) {
        const catId = priceByCategory[letter];
        const entries = item.item_prices.filter((p) => p.price_list_id === catId);
        const applicable = entries
          .filter(
            (p) =>
              isDateLteBusinessToday(p.effective_from, businessToday) &&
              isDateGteBusinessToday(p.effective_to, businessToday)
          )
          .sort(compareEffectiveFromDesc)[0];
        prices[`price_${letter.toLowerCase()}`] = applicable ? applicable.rate : null;
      }

      return reply.code(200).send({ ...item, ...prices });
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
          for (const w of priceWrites) {
            await prisma.itemPrice.upsert({
              where: { price_list_id_item_id_effective_from: { price_list_id: w.price_list_id, item_id: created.id, effective_from: businessToday } },
              update: { rate: w.rate },
              create: { company_id: data.company_id, price_list_id: w.price_list_id, item_id: created.id, rate: w.rate, effective_from: businessToday },
            });
          }
          return prisma.item.findUniqueOrThrow({
            where: { id: created.id },
            include: { item_prices: { include: { item_price_lists: true } } },
          });
        });

        const priceLists = await app.prisma.itemPriceList.findMany({
          where: { company_id: data.company_id },
        });
        const priceByCategory = Object.fromEntries(
          priceLists.map((pl) => [pl.category_code, pl.id])
        );

        const prices: Record<string, Prisma.Decimal | null> = {};
        for (const letter of PRICE_CATEGORIES) {
          const catId = priceByCategory[letter];
          const entries = item.item_prices.filter((p) => p.price_list_id === catId);
          // Deterministic applicable rate selection: latest effective_from <= today (or newest start_date)
          const applicable = entries
            .filter(
              (p) =>
                isDateLteBusinessToday(p.effective_from, businessToday) &&
                isDateGteBusinessToday(p.effective_to, businessToday)
            )
            .sort(compareEffectiveFromDesc)[0];
          prices[`price_${letter.toLowerCase()}`] = applicable ? applicable.rate : null;
        }

        return reply.code(201).send({ ...item, ...prices });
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

      // Convert string decimals to Prisma.Decimal
      const updateData: Prisma.ItemUpdateInput = { ...data };
      if (data.reorder_level) updateData.reorder_level = new Prisma.Decimal(data.reorder_level);
      if (data.reorder_quantity) updateData.reorder_quantity = new Prisma.Decimal(data.reorder_quantity);
      if (data.standard_rate) updateData.standard_rate = new Prisma.Decimal(data.standard_rate);
      if (data.standard_purchase_rate) updateData.standard_purchase_rate = new Prisma.Decimal(data.standard_purchase_rate);
      if (data.opening_stock) updateData.opening_stock = new Prisma.Decimal(data.opening_stock);
      if (data.opening_rate) updateData.opening_rate = new Prisma.Decimal(data.opening_rate);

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

      try {
        const item = await app.prisma.$transaction(async (prisma) => {
          const updated = await prisma.item.update({
            where: { id },
            data: updateData,
          });
          const businessToday = getBusinessTodayUtc();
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
            include: { item_prices: { include: { item_price_lists: true } } },
          });
        });

        const priceLists = await app.prisma.itemPriceList.findMany({
          where: { company_id: user.companyId },
        });
        const priceByCategory = Object.fromEntries(
          priceLists.map((pl) => [pl.category_code, pl.id])
        );

        const businessToday = getBusinessTodayUtc();
        const prices: Record<string, Prisma.Decimal | null> = {};
        for (const letter of PRICE_CATEGORIES) {
          const catId = priceByCategory[letter];
          const entries = item.item_prices.filter((p) => p.price_list_id === catId);
          const applicable = entries
            .filter(
              (p) =>
                isDateLteBusinessToday(p.effective_from, businessToday) &&
                isDateGteBusinessToday(p.effective_to, businessToday)
            )
            .sort(compareEffectiveFromDesc)[0];
          prices[`price_${letter.toLowerCase()}`] = applicable ? applicable.rate : null;
        }

        return reply.code(200).send({ ...item, ...prices });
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