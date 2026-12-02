import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { Prisma } from '@prisma/client';
const itemQuerySchema = z.object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(100).default(20),
    search: z.string().optional(),
    group_id: z.string().uuid().optional(),
    is_active: z.coerce.boolean().optional(),
    sort_by: z.enum(['name', 'code', 'created_at', 'updated_at']).default('name'),
    sort_order: z.enum(['asc', 'desc']).default('asc'),
});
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
    item_type: z.enum(['PRODUCT', 'SERVICE', 'RAW_MATERIAL', 'FINISHED_GOOD']).default('PRODUCT'),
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
});
const itemUpdateSchema = itemCreateSchema.partial().omit({ company_id: true });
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
export async function itemsRoutes(app) {
    // GET /api/items
    app.get('/items', {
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
    }, async (request, reply) => {
        const user = request.user;
        const query = request.query;
        const { page, limit, search, group_id, is_active, sort_by, sort_order } = query;
        const where = {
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
            }),
            app.prisma.item.count({ where }),
        ]);
        return {
            data: items,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
            },
        };
    });
    // GET /api/items/:id
    app.get('/items/:id', {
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
    }, async (request, reply) => {
        const user = request.user;
        const params = request.params;
        const item = await app.prisma.item.findFirst({
            where: { id: params.id, company_id: user.companyId },
        });
        if (!item) {
            return reply.code(404).send({ error: 'Not Found', message: 'Item not found' });
        }
        return reply.code(200).send(item);
    });
    // POST /api/items
    app.post('/items', {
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
    }, async (request, reply) => {
        const user = request.user;
        const data = request.body;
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
        // Convert string decimals to Prisma.Decimal
        const createData = {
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
        delete createData.company_id;
        delete createData.group_id;
        delete createData.unit_id;
        delete createData.alternate_unit_id;
        delete createData.tax_group_id;
        delete createData.brand_id;
        delete createData.opening_warehouse_id;
        try {
            const item = await app.prisma.item.create({ data: createData });
            return reply.code(201).send(item);
        }
        catch (err) {
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
                return reply.code(409).send({ error: 'Conflict', message: 'Item code already exists' });
            }
            throw err;
        }
    });
    // PUT /api/items/:id
    app.put('/items/:id', {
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
    }, async (request, reply) => {
        const user = request.user;
        const params = request.params;
        const { id } = params;
        const data = request.body;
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
        // Convert string decimals to Prisma.Decimal
        const updateData = { ...data };
        if (data.reorder_level)
            updateData.reorder_level = new Prisma.Decimal(data.reorder_level);
        if (data.reorder_quantity)
            updateData.reorder_quantity = new Prisma.Decimal(data.reorder_quantity);
        if (data.standard_rate)
            updateData.standard_rate = new Prisma.Decimal(data.standard_rate);
        if (data.standard_purchase_rate)
            updateData.standard_purchase_rate = new Prisma.Decimal(data.standard_purchase_rate);
        if (data.opening_stock)
            updateData.opening_stock = new Prisma.Decimal(data.opening_stock);
        if (data.opening_rate)
            updateData.opening_rate = new Prisma.Decimal(data.opening_rate);
        // Handle relations
        if (data.group_id)
            updateData.item_groups = { connect: { id: data.group_id } };
        if (data.unit_id)
            updateData.units_items_unit_idTounits = { connect: { id: data.unit_id } };
        if (data.alternate_unit_id)
            updateData.units_items_alternate_unit_idTounits = { connect: { id: data.alternate_unit_id } };
        if (data.tax_group_id)
            updateData.tax_groups = { connect: { id: data.tax_group_id } };
        if (data.brand_id)
            updateData.brands = { connect: { id: data.brand_id } };
        if (data.opening_warehouse_id)
            updateData.warehouses = { connect: { id: data.opening_warehouse_id } };
        // Remove relation fields from direct update
        delete updateData.group_id;
        delete updateData.unit_id;
        delete updateData.alternate_unit_id;
        delete updateData.tax_group_id;
        delete updateData.brand_id;
        delete updateData.opening_warehouse_id;
        delete updateData.company_id;
        try {
            const item = await app.prisma.item.update({
                where: { id },
                data: updateData,
            });
            return reply.code(200).send(item);
        }
        catch (err) {
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
                return reply.code(409).send({ error: 'Conflict', message: 'Item code already exists' });
            }
            throw err;
        }
    });
    // DELETE /api/items/:id
    app.delete('/items/:id', {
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
    }, async (request, reply) => {
        const user = request.user;
        const params = request.params;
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
    });
}
//# sourceMappingURL=items.js.map