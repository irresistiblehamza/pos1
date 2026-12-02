import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { Prisma } from '@prisma/client';
const warehouseQuerySchema = z.object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(100).default(20),
    search: z.string().optional(),
    is_active: z.coerce.boolean().optional(),
    sort_by: z.enum(['name', 'code', 'created_at', 'updated_at']).default('name'),
    sort_order: z.enum(['asc', 'desc']).default('asc'),
});
const warehouseCreateSchema = z.object({
    company_id: z.string().uuid(),
    code: z.string().max(100),
    name: z.string().min(1).max(255),
    alias: z.string().max(255).optional(),
    address_line1: z.string().max(255).optional(),
    address_line2: z.string().max(255).optional(),
    city: z.string().max(100).optional(),
    state: z.string().max(100).optional(),
    pincode: z.string().max(20).optional(),
    country: z.string().max(100).default('India'),
    contact_person: z.string().max(255).optional(),
    contact_phone: z.string().max(50).optional(),
    contact_email: z.string().email().optional(),
    gstin: z.string().max(15).optional(),
    is_default: z.boolean().default(false),
    is_active: z.boolean().default(true),
});
const warehouseUpdateSchema = warehouseCreateSchema.partial().omit({ company_id: true });
const warehouseResponseSchema = z.object({
    id: z.string().uuid(),
    company_id: z.string().uuid(),
    code: z.string().nullable(),
    name: z.string(),
    alias: z.string().nullable(),
    address_line1: z.string().nullable(),
    address_line2: z.string().nullable(),
    city: z.string().nullable(),
    state: z.string().nullable(),
    pincode: z.string().nullable(),
    country: z.string(),
    contact_person: z.string().nullable(),
    contact_phone: z.string().nullable(),
    contact_email: z.string().nullable(),
    gstin: z.string().nullable(),
    is_default: z.boolean(),
    is_active: z.boolean(),
    created_at: z.date(),
    updated_at: z.date(),
});
const warehousesListResponseSchema = z.object({
    data: z.array(warehouseResponseSchema),
    pagination: z.object({
        page: z.number(),
        limit: z.number(),
        total: z.number(),
        totalPages: z.number(),
    }),
});
// JSON Schema versions for Fastify v5
const warehouseQueryJsonSchema = zodToJsonSchema(warehouseQuerySchema, { target: 'jsonSchema7' });
const warehouseCreateJsonSchema = zodToJsonSchema(warehouseCreateSchema, { target: 'jsonSchema7' });
const warehouseUpdateJsonSchema = zodToJsonSchema(warehouseUpdateSchema, { target: 'jsonSchema7' });
export async function warehousesRoutes(app) {
    // GET /api/warehouses
    app.get('/warehouses', {
        schema: {
            tags: ['Warehouses'],
            summary: 'List warehouses with pagination and filters',
            querystring: warehouseQueryJsonSchema,
            response: {
                200: zodToJsonSchema(warehousesListResponseSchema, { target: 'jsonSchema7' }),
                401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
            },
        },
        preHandler: [app.authenticate],
    }, async (request, reply) => {
        const user = request.user;
        const query = request.query;
        const { page, limit, search, is_active, sort_by, sort_order } = query;
        const where = {
            company_id: user.companyId,
            ...(is_active !== undefined && { is_active }),
            ...(search && {
                OR: [
                    { name: { contains: search, mode: 'insensitive' } },
                    { code: { contains: search, mode: 'insensitive' } },
                    { city: { contains: search, mode: 'insensitive' } },
                    { state: { contains: search, mode: 'insensitive' } },
                ],
            }),
        };
        const [warehouses, total] = await Promise.all([
            app.prisma.warehouse.findMany({
                where,
                orderBy: { [sort_by]: sort_order },
                skip: (page - 1) * limit,
                take: limit,
            }),
            app.prisma.warehouse.count({ where }),
        ]);
        return {
            data: warehouses,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
            },
        };
    });
    // GET /api/warehouses/:id
    app.get('/warehouses/:id', {
        schema: {
            tags: ['Warehouses'],
            summary: 'Get warehouse by ID',
            params: zodToJsonSchema(z.object({ id: z.string().uuid() }), { target: 'jsonSchema7' }),
            response: {
                200: zodToJsonSchema(warehouseResponseSchema, { target: 'jsonSchema7' }),
                404: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
                401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
            },
        },
        preHandler: [app.authenticate],
    }, async (request, reply) => {
        const user = request.user;
        const params = request.params;
        const warehouse = await app.prisma.warehouse.findFirst({
            where: { id: params.id, company_id: user.companyId },
        });
        if (!warehouse) {
            return reply.code(404).send({ error: 'Not Found', message: 'Warehouse not found' });
        }
        return reply.code(200).send(warehouse);
    });
    // POST /api/warehouses
    app.post('/warehouses', {
        schema: {
            tags: ['Warehouses'],
            summary: 'Create a new warehouse',
            body: warehouseCreateJsonSchema,
            response: {
                201: zodToJsonSchema(warehouseResponseSchema, { target: 'jsonSchema7' }),
                400: zodToJsonSchema(z.object({ error: z.string(), message: z.string(), issues: z.array(z.any()).optional() }), { target: 'jsonSchema7' }),
                401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
                409: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
            },
        },
        preHandler: [app.authenticate],
    }, async (request, reply) => {
        const user = request.user;
        const data = request.body;
        // Verify company access
        if (data.company_id !== user.companyId) {
            return reply.code(403).send({ error: 'Forbidden', message: 'Cannot create warehouse for another company' });
        }
        // Check for duplicate code within company
        if (data.code) {
            const existing = await app.prisma.warehouse.findFirst({
                where: { company_id: user.companyId, code: data.code },
            });
            if (existing) {
                return reply.code(409).send({ error: 'Conflict', message: 'Warehouse code already exists' });
            }
        }
        // If setting as default, unset other defaults
        if (data.is_default) {
            await app.prisma.warehouse.updateMany({
                where: { company_id: user.companyId, is_default: true },
                data: { is_default: false },
            });
        }
        const createData = {
            ...data,
            companies: { connect: { id: data.company_id } },
        };
        delete createData.company_id;
        try {
            const warehouse = await app.prisma.warehouse.create({ data: createData });
            return reply.code(201).send(warehouse);
        }
        catch (err) {
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
                return reply.code(409).send({ error: 'Conflict', message: 'Warehouse code already exists' });
            }
            throw err;
        }
    });
    // PUT /api/warehouses/:id
    app.put('/warehouses/:id', {
        schema: {
            tags: ['Warehouses'],
            summary: 'Update a warehouse',
            params: zodToJsonSchema(z.object({ id: z.string().uuid() }), { target: 'jsonSchema7' }),
            body: warehouseUpdateJsonSchema,
            response: {
                200: zodToJsonSchema(warehouseResponseSchema, { target: 'jsonSchema7' }),
                400: zodToJsonSchema(z.object({ error: z.string(), message: z.string(), issues: z.array(z.any()).optional() }), { target: 'jsonSchema7' }),
                401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
                404: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
                409: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
            },
        },
        preHandler: [app.authenticate],
    }, async (request, reply) => {
        const user = request.user;
        const params = request.params;
        const { id } = params;
        const data = request.body;
        // Check ownership
        const existing = await app.prisma.warehouse.findFirst({
            where: { id, company_id: user.companyId },
        });
        if (!existing) {
            return reply.code(404).send({ error: 'Not Found', message: 'Warehouse not found' });
        }
        // Check for duplicate code if being updated
        if (data.code && data.code !== existing.code) {
            const duplicate = await app.prisma.warehouse.findFirst({
                where: { company_id: user.companyId, code: data.code, NOT: { id } },
            });
            if (duplicate) {
                return reply.code(409).send({ error: 'Conflict', message: 'Warehouse code already exists' });
            }
        }
        // If setting as default, unset other defaults
        if (data.is_default && !existing.is_default) {
            await app.prisma.warehouse.updateMany({
                where: { company_id: user.companyId, is_default: true, NOT: { id } },
                data: { is_default: false },
            });
        }
        const updateData = { ...data };
        delete updateData.company_id;
        try {
            const warehouse = await app.prisma.warehouse.update({
                where: { id },
                data: updateData,
            });
            return reply.code(200).send(warehouse);
        }
        catch (err) {
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
                return reply.code(409).send({ error: 'Conflict', message: 'Warehouse code already exists' });
            }
            throw err;
        }
    });
    // DELETE /api/warehouses/:id
    app.delete('/warehouses/:id', {
        schema: {
            tags: ['Warehouses'],
            summary: 'Delete a warehouse (soft delete by setting is_active=false)',
            params: zodToJsonSchema(z.object({ id: z.string().uuid() }), { target: 'jsonSchema7' }),
            response: {
                200: zodToJsonSchema(z.object({ message: z.string() }), { target: 'jsonSchema7' }),
                401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
                404: zodToJsonSchema(z.object({ error: z.string(), message: z.string() }), { target: 'jsonSchema7' }),
            },
        },
        preHandler: [app.authenticate],
    }, async (request, reply) => {
        const user = request.user;
        const params = request.params;
        const { id } = params;
        const existing = await app.prisma.warehouse.findFirst({
            where: { id, company_id: user.companyId },
        });
        if (!existing) {
            return reply.code(404).send({ error: 'Not Found', message: 'Warehouse not found' });
        }
        // Soft delete
        await app.prisma.warehouse.update({
            where: { id },
            data: { is_active: false },
        });
        return reply.code(200).send({ message: 'Warehouse deactivated successfully' });
    });
}
//# sourceMappingURL=warehouses.js.map