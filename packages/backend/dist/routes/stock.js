import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { Prisma } from '@prisma/client';
const stockQuerySchema = z.object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(100).default(20),
    item_id: z.string().uuid().optional(),
    warehouse_id: z.string().uuid().optional(),
    batch_number: z.string().optional(),
    low_stock: z.coerce.boolean().optional(),
    sort_by: z.enum(['item_name', 'warehouse_name', 'quantity', 'updated_at']).default('updated_at'),
    sort_order: z.enum(['asc', 'desc']).default('desc'),
});
const stockMovementsQuerySchema = z.object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(100).default(20),
    item_id: z.string().uuid().optional(),
    warehouse_id: z.string().uuid().optional(),
    batch_number: z.string().optional(),
    transaction_type: z.string().optional(),
    voucher_id: z.string().uuid().optional(),
    from_date: z.string().datetime().optional(),
    to_date: z.string().datetime().optional(),
    sort_by: z.enum(['created_at', 'quantity']).default('created_at'),
    sort_order: z.enum(['asc', 'desc']).default('desc'),
});
const stockAdjustmentSchema = z.object({
    company_id: z.string().uuid(),
    item_id: z.string().uuid(),
    warehouse_id: z.string().uuid(),
    batch_number: z.string().optional(),
    adjustment_type: z.enum(['INCREASE', 'DECREASE', 'SET']),
    quantity: z.string().regex(/^\d+(\.\d{1,4})?$/),
    reason: z.string().max(255).optional(),
    reference_type: z.string().max(50).optional(),
    reference_id: z.string().uuid().optional(),
});
const stockTransferSchema = z.object({
    company_id: z.string().uuid(),
    item_id: z.string().uuid(),
    from_warehouse_id: z.string().uuid(),
    to_warehouse_id: z.string().uuid(),
    batch_number: z.string().optional(),
    quantity: z.string().regex(/^\d+(\.\d{1,4})?$/),
    reason: z.string().max(255).optional(),
});
// JSON Schema versions for Fastify v5
const stockQueryJsonSchema = zodToJsonSchema(stockQuerySchema);
const stockMovementsQueryJsonSchema = zodToJsonSchema(stockMovementsQuerySchema);
const stockAdjustmentJsonSchema = zodToJsonSchema(stockAdjustmentSchema);
const stockTransferJsonSchema = zodToJsonSchema(stockTransferSchema);
const stockBalanceResponseSchema = z.object({
    id: z.string().uuid(),
    company_id: z.string().uuid().nullable(),
    item_id: z.string().uuid().nullable(),
    warehouse_id: z.string().uuid().nullable(),
    batch_number: z.string().nullable(),
    expiry_date: z.date().nullable(),
    quantity: z.instanceof(Prisma.Decimal),
    valuation_rate: z.instanceof(Prisma.Decimal).nullable(),
    valuation_amount: z.instanceof(Prisma.Decimal).nullable(),
    last_transaction_date: z.date().nullable(),
    updated_at: z.date().nullable(),
    item: z.object({
        id: z.string().uuid(),
        code: z.string().nullable(),
        name: z.string(),
        unit_id: z.string().uuid().nullable(),
    }).optional(),
    warehouse: z.object({
        id: z.string().uuid(),
        code: z.string().nullable(),
        name: z.string(),
    }).optional(),
});
const stockBalancesListResponseSchema = z.object({
    data: z.array(stockBalanceResponseSchema),
    pagination: z.object({
        page: z.number(),
        limit: z.number(),
        total: z.number(),
        totalPages: z.number(),
    }),
});
const stockLedgerResponseSchema = z.object({
    id: z.string().uuid(),
    company_id: z.string().uuid().nullable(),
    item_id: z.string().uuid().nullable(),
    warehouse_id: z.string().uuid().nullable(),
    batch_number: z.string().nullable(),
    expiry_date: z.date().nullable(),
    transaction_type: z.string(),
    direction: z.string(),
    quantity: z.instanceof(Prisma.Decimal),
    rate: z.instanceof(Prisma.Decimal).nullable(),
    amount: z.instanceof(Prisma.Decimal).nullable(),
    running_balance: z.instanceof(Prisma.Decimal),
    narration: z.string().nullable(),
    created_at: z.date().nullable(),
    item: z.object({
        id: z.string().uuid(),
        code: z.string().nullable(),
        name: z.string(),
    }).optional(),
    warehouse: z.object({
        id: z.string().uuid(),
        code: z.string().nullable(),
        name: z.string(),
    }).optional(),
});
const stockLedgerListResponseSchema = z.object({
    data: z.array(stockLedgerResponseSchema),
    pagination: z.object({
        page: z.number(),
        limit: z.number(),
        total: z.number(),
        totalPages: z.number(),
    }),
});
const adjustmentResponseSchema = z.object({
    message: z.string(),
    stock_balance: stockBalanceResponseSchema,
    ledger_entry: stockLedgerResponseSchema,
});
const transferResponseSchema = z.object({
    message: z.string(),
    stock_transfer: z.object({
        id: z.string().uuid(),
        company_id: z.string().uuid().nullable(),
        financial_year_id: z.string().uuid().nullable(),
        from_warehouse_id: z.string().uuid().nullable(),
        to_warehouse_id: z.string().uuid().nullable(),
        transfer_date: z.date(),
        status: z.string().nullable(),
        created_by: z.string().uuid().nullable(),
        created_at: z.date().nullable(),
    }),
    from_stock_balance: stockBalanceResponseSchema,
    to_stock_balance: stockBalanceResponseSchema,
    from_ledger_entry: stockLedgerResponseSchema,
    to_ledger_entry: stockLedgerResponseSchema,
});
export async function stockRoutes(app) {
    // GET /api/stock/levels - Current stock balances
    app.get('/stock/levels', {
        schema: {
            tags: ['Stock'],
            summary: 'List current stock balances with pagination and filters',
            querystring: stockQueryJsonSchema,
            response: {
                200: zodToJsonSchema(stockBalancesListResponseSchema),
                401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
            },
        },
        preHandler: [app.authenticate],
    }, async (request, reply) => {
        const user = request.user;
        const query = request.query;
        const { page, limit, item_id, warehouse_id, batch_number, low_stock, sort_by, sort_order } = query;
        const where = {
            company_id: user.companyId,
            ...(item_id && { item_id }),
            ...(warehouse_id && { warehouse_id }),
            ...(batch_number && { batch_number }),
        };
        // Build orderBy
        let orderBy = { updated_at: 'desc' };
        if (sort_by === 'item_name')
            orderBy = { items: { name: sort_order } };
        else if (sort_by === 'warehouse_name')
            orderBy = { warehouses: { name: sort_order } };
        else if (sort_by === 'quantity')
            orderBy = { quantity: sort_order };
        else
            orderBy = { updated_at: sort_order };
        const [stockBalances, total] = await Promise.all([
            app.prisma.stockBalance.findMany({
                where,
                include: {
                    items: { select: { id: true, code: true, name: true, unit_id: true } },
                    warehouses: { select: { id: true, code: true, name: true } },
                },
                orderBy,
                skip: (page - 1) * limit,
                take: limit,
            }),
            app.prisma.stockBalance.count({ where }),
        ]);
        // Map relation names to match schema
        const mappedData = stockBalances.map(sb => ({
            ...sb,
            item: sb.items,
            warehouse: sb.warehouses,
        }));
        return reply.code(200).send({
            data: mappedData,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
            },
        });
    });
    // GET /api/stock/levels/:id - Single stock balance
    app.get('/stock/levels/:id', {
        schema: {
            tags: ['Stock'],
            summary: 'Get stock balance by ID',
            params: zodToJsonSchema(z.object({ id: z.string().uuid() })),
            response: {
                200: zodToJsonSchema(stockBalanceResponseSchema),
                404: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
                401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
            },
        },
        preHandler: [app.authenticate],
    }, async (request, reply) => {
        const user = request.user;
        const params = request.params;
        const stockBalance = await app.prisma.stockBalance.findFirst({
            where: { id: params.id, company_id: user.companyId },
            include: {
                items: { select: { id: true, code: true, name: true, unit_id: true } },
                warehouses: { select: { id: true, code: true, name: true } },
            },
        });
        if (!stockBalance) {
            return reply.code(404).send({ error: 'Not Found', message: 'Stock balance not found' });
        }
        return reply.code(200).send({
            ...stockBalance,
            item: stockBalance.items,
            warehouse: stockBalance.warehouses,
        });
    });
    // GET /api/stock/movements - Stock ledger history
    app.get('/stock/movements', {
        schema: {
            tags: ['Stock'],
            summary: 'List stock ledger entries with pagination and filters',
            querystring: stockMovementsQueryJsonSchema,
            response: {
                200: zodToJsonSchema(stockLedgerListResponseSchema),
                401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
            },
        },
        preHandler: [app.authenticate],
    }, async (request, reply) => {
        const user = request.user;
        const query = request.query;
        const { page, limit, item_id, warehouse_id, batch_number, transaction_type, voucher_id, from_date, to_date, sort_by, sort_order } = query;
        const where = {
            company_id: user.companyId,
            ...(item_id && { item_id }),
            ...(warehouse_id && { warehouse_id }),
            ...(batch_number && { batch_number }),
            ...(transaction_type && { transaction_type }),
            ...(voucher_id && { voucher_id }),
            ...((from_date || to_date) && {
                created_at: {
                    ...(from_date && { gte: new Date(from_date) }),
                    ...(to_date && { lte: new Date(to_date) }),
                },
            }),
        };
        const orderBy = { [sort_by]: sort_order };
        const [ledgerEntries, total] = await Promise.all([
            app.prisma.stockLedger.findMany({
                where,
                include: {
                    items: { select: { id: true, code: true, name: true } },
                    warehouses: { select: { id: true, code: true, name: true } },
                },
                orderBy,
                skip: (page - 1) * limit,
                take: limit,
            }),
            app.prisma.stockLedger.count({ where }),
        ]);
        const mappedData = ledgerEntries.map(le => ({
            ...le,
            item: le.items,
            warehouse: le.warehouses,
        }));
        return reply.code(200).send({
            data: mappedData,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
            },
        });
    });
    // POST /api/stock/adjust - Adjust stock balance
    app.post('/stock/adjust', {
        schema: {
            tags: ['Stock'],
            summary: 'Adjust stock balance (increase, decrease, or set)',
            body: stockAdjustmentJsonSchema,
            response: {
                200: zodToJsonSchema(adjustmentResponseSchema),
                400: zodToJsonSchema(z.object({ error: z.string(), message: z.string(), issues: z.array(z.any()).optional() })),
                401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
                404: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
            },
        },
        preHandler: [app.authenticate],
    }, async (request, reply) => {
        const user = request.user;
        const data = request.body;
        // Verify company access
        if (data.company_id !== user.companyId) {
            return reply.code(403).send({ error: 'Forbidden', message: 'Cannot adjust stock for another company' });
        }
        // Verify item and warehouse belong to company
        const [item, warehouse] = await Promise.all([
            app.prisma.item.findFirst({ where: { id: data.item_id, company_id: user.companyId } }),
            app.prisma.warehouse.findFirst({ where: { id: data.warehouse_id, company_id: user.companyId } }),
        ]);
        if (!item) {
            return reply.code(404).send({ error: 'Not Found', message: 'Item not found' });
        }
        if (!warehouse) {
            return reply.code(404).send({ error: 'Not Found', message: 'Warehouse not found' });
        }
        const adjustmentQty = new Prisma.Decimal(data.quantity);
        let newQuantity;
        // Get or create stock balance
        const existingBalance = await app.prisma.stockBalance.findFirst({
            where: {
                company_id: user.companyId,
                item_id: data.item_id,
                warehouse_id: data.warehouse_id,
                batch_number: data.batch_number || null,
            },
        });
        if (existingBalance) {
            const currentQty = existingBalance.quantity;
            switch (data.adjustment_type) {
                case 'INCREASE':
                    newQuantity = currentQty.add(adjustmentQty);
                    break;
                case 'DECREASE':
                    newQuantity = currentQty.sub(adjustmentQty);
                    if (newQuantity.lessThan(0)) {
                        return reply.code(400).send({ error: 'Bad Request', message: 'Insufficient stock for decrease adjustment' });
                    }
                    break;
                case 'SET':
                    newQuantity = adjustmentQty;
                    break;
                default:
                    return reply.code(400).send({ error: 'Bad Request', message: 'Invalid adjustment type' });
            }
            const [stockBalance, ledgerEntry] = await app.prisma.$transaction([
                app.prisma.stockBalance.update({
                    where: { id: existingBalance.id },
                    data: {
                        quantity: newQuantity,
                        last_transaction_date: new Date(),
                        updated_at: new Date(),
                    },
                    include: {
                        items: { select: { id: true, code: true, name: true, unit_id: true } },
                        warehouses: { select: { id: true, code: true, name: true } },
                    },
                }),
                app.prisma.stockLedger.create({
                    data: {
                        company_id: user.companyId,
                        item_id: data.item_id,
                        warehouse_id: data.warehouse_id,
                        batch_number: data.batch_number || null,
                        transaction_type: `ADJUST_${data.adjustment_type}`,
                        direction: data.adjustment_type === 'DECREASE' ? 'OUT' : 'IN',
                        quantity: data.adjustment_type === 'DECREASE' ? adjustmentQty.negated() : adjustmentQty,
                        running_balance: newQuantity,
                        narration: data.reason,
                        voucher_id: data.reference_id,
                    },
                    include: {
                        items: { select: { id: true, code: true, name: true } },
                        warehouses: { select: { id: true, code: true, name: true } },
                    },
                }),
            ]);
            return reply.code(200).send({
                message: `Stock ${data.adjustment_type.toLowerCase()}d successfully`,
                stock_balance: { ...stockBalance, item: stockBalance.items, warehouse: stockBalance.warehouses },
                ledger_entry: { ...ledgerEntry, item: ledgerEntry.items, warehouse: ledgerEntry.warehouses },
            });
        }
        else {
            // Create new stock balance
            if (data.adjustment_type === 'DECREASE') {
                return reply.code(400).send({ error: 'Bad Request', message: 'Cannot decrease non-existent stock' });
            }
            newQuantity = adjustmentQty;
            const [stockBalance, ledgerEntry] = await app.prisma.$transaction([
                app.prisma.stockBalance.create({
                    data: {
                        company_id: user.companyId,
                        item_id: data.item_id,
                        warehouse_id: data.warehouse_id,
                        batch_number: data.batch_number || null,
                        quantity: newQuantity,
                        last_transaction_date: new Date(),
                    },
                    include: {
                        items: { select: { id: true, code: true, name: true, unit_id: true } },
                        warehouses: { select: { id: true, code: true, name: true } },
                    },
                }),
                app.prisma.stockLedger.create({
                    data: {
                        company_id: user.companyId,
                        item_id: data.item_id,
                        warehouse_id: data.warehouse_id,
                        batch_number: data.batch_number || null,
                        transaction_type: `ADJUST_${data.adjustment_type}`,
                        direction: 'IN',
                        quantity: newQuantity,
                        running_balance: newQuantity,
                        narration: data.reason,
                        voucher_id: data.reference_id,
                    },
                    include: {
                        items: { select: { id: true, code: true, name: true } },
                        warehouses: { select: { id: true, code: true, name: true } },
                    },
                }),
            ]);
            return reply.code(200).send({
                message: `Stock ${data.adjustment_type.toLowerCase()}d successfully`,
                stock_balance: { ...stockBalance, item: stockBalance.items, warehouse: stockBalance.warehouses },
                ledger_entry: { ...ledgerEntry, item: ledgerEntry.items, warehouse: ledgerEntry.warehouses },
            });
        }
    });
    // POST /api/stock/transfer - Transfer stock between warehouses
    app.post('/stock/transfer', {
        schema: {
            tags: ['Stock'],
            summary: 'Transfer stock between warehouses',
            body: stockTransferJsonSchema,
            response: {
                200: zodToJsonSchema(transferResponseSchema),
                400: zodToJsonSchema(z.object({ error: z.string(), message: z.string(), issues: z.array(z.any()).optional() })),
                401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
                404: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
            },
        },
        preHandler: [app.authenticate],
    }, async (request, reply) => {
        const user = request.user;
        const data = request.body;
        // Verify company access
        if (data.company_id !== user.companyId) {
            return reply.code(403).send({ error: 'Forbidden', message: 'Cannot transfer stock for another company' });
        }
        // Verify item, warehouses belong to company
        const [item, fromWarehouse, toWarehouse] = await Promise.all([
            app.prisma.item.findFirst({ where: { id: data.item_id, company_id: user.companyId } }),
            app.prisma.warehouse.findFirst({ where: { id: data.from_warehouse_id, company_id: user.companyId } }),
            app.prisma.warehouse.findFirst({ where: { id: data.to_warehouse_id, company_id: user.companyId } }),
        ]);
        if (!item) {
            return reply.code(404).send({ error: 'Not Found', message: 'Item not found' });
        }
        if (!fromWarehouse) {
            return reply.code(404).send({ error: 'Not Found', message: 'Source warehouse not found' });
        }
        if (!toWarehouse) {
            return reply.code(404).send({ error: 'Not Found', message: 'Destination warehouse not found' });
        }
        if (data.from_warehouse_id === data.to_warehouse_id) {
            return reply.code(400).send({ error: 'Bad Request', message: 'Source and destination warehouses must be different' });
        }
        const transferQty = new Prisma.Decimal(data.quantity);
        // Check source stock balance
        const fromStockBalance = await app.prisma.stockBalance.findFirst({
            where: {
                company_id: user.companyId,
                item_id: data.item_id,
                warehouse_id: data.from_warehouse_id,
                batch_number: data.batch_number || null,
            },
        });
        if (!fromStockBalance || fromStockBalance.quantity.lessThan(transferQty)) {
            return reply.code(400).send({ error: 'Bad Request', message: 'Insufficient stock in source warehouse' });
        }
        // Get or create destination stock balance
        let toStockBalance = await app.prisma.stockBalance.findFirst({
            where: {
                company_id: user.companyId,
                item_id: data.item_id,
                warehouse_id: data.to_warehouse_id,
                batch_number: data.batch_number || null,
            },
        });
        // Get the default financial year for the company
        const financialYear = await app.prisma.financialYear.findFirst({
            where: { company_id: user.companyId, is_default: true },
        });
        if (!financialYear) {
            return reply.code(400).send({ error: 'Bad Request', message: 'No default financial year configured for company' });
        }
        const [updatedFrom, updatedTo, fromLedger, toLedger, stockTransfer] = await app.prisma.$transaction(async (tx) => {
            const from = await tx.stockBalance.update({
                where: { id: fromStockBalance.id },
                data: {
                    quantity: fromStockBalance.quantity.sub(transferQty),
                    last_transaction_date: new Date(),
                    updated_at: new Date(),
                },
                include: {
                    items: { select: { id: true, code: true, name: true, unit_id: true } },
                    warehouses: { select: { id: true, code: true, name: true } },
                },
            });
            let to;
            if (toStockBalance) {
                to = await tx.stockBalance.update({
                    where: { id: toStockBalance.id },
                    data: {
                        quantity: toStockBalance.quantity.add(transferQty),
                        last_transaction_date: new Date(),
                        updated_at: new Date(),
                    },
                    include: {
                        items: { select: { id: true, code: true, name: true, unit_id: true } },
                        warehouses: { select: { id: true, code: true, name: true } },
                    },
                });
            }
            else {
                to = await tx.stockBalance.create({
                    data: {
                        company_id: user.companyId,
                        item_id: data.item_id,
                        warehouse_id: data.to_warehouse_id,
                        batch_number: data.batch_number || null,
                        quantity: transferQty,
                        last_transaction_date: new Date(),
                    },
                    include: {
                        items: { select: { id: true, code: true, name: true, unit_id: true } },
                        warehouses: { select: { id: true, code: true, name: true } },
                    },
                });
            }
            const fLedger = await tx.stockLedger.create({
                data: {
                    company_id: user.companyId,
                    item_id: data.item_id,
                    warehouse_id: data.from_warehouse_id,
                    batch_number: data.batch_number || null,
                    transaction_type: 'TRANSFER_OUT',
                    direction: 'OUT',
                    quantity: transferQty.negated(),
                    running_balance: from.quantity,
                    narration: `Transfer to ${toWarehouse.name}. ${data.reason || ''}`,
                },
                include: {
                    items: { select: { id: true, code: true, name: true } },
                    warehouses: { select: { id: true, code: true, name: true } },
                },
            });
            const tLedger = await tx.stockLedger.create({
                data: {
                    company_id: user.companyId,
                    item_id: data.item_id,
                    warehouse_id: data.to_warehouse_id,
                    batch_number: data.batch_number || null,
                    transaction_type: 'TRANSFER_IN',
                    direction: 'IN',
                    quantity: transferQty,
                    running_balance: to.quantity,
                    narration: `Transfer from ${fromWarehouse.name}. ${data.reason || ''}`,
                },
                include: {
                    items: { select: { id: true, code: true, name: true } },
                    warehouses: { select: { id: true, code: true, name: true } },
                },
            });
            // Create stock transfer header record
            const transfer = await tx.stockTransfer.create({
                data: {
                    company_id: user.companyId,
                    financial_year_id: financialYear.id,
                    from_warehouse_id: data.from_warehouse_id,
                    to_warehouse_id: data.to_warehouse_id,
                    transfer_date: new Date(),
                    status: 'POSTED',
                    created_by: user.id,
                },
            });
            // Create stock transfer line record
            await tx.stockTransferLine.create({
                data: {
                    transfer_id: transfer.id,
                    item_id: data.item_id,
                    quantity: transferQty,
                    batch_number: data.batch_number || null,
                },
            });
            return [from, to, fLedger, tLedger, transfer];
        });
        return reply.code(200).send({
            message: 'Stock transferred successfully',
            stock_transfer: { id: stockTransfer.id, company_id: stockTransfer.company_id, financial_year_id: stockTransfer.financial_year_id, from_warehouse_id: stockTransfer.from_warehouse_id, to_warehouse_id: stockTransfer.to_warehouse_id, transfer_date: stockTransfer.transfer_date, status: stockTransfer.status, created_by: stockTransfer.created_by, created_at: stockTransfer.created_at },
            from_stock_balance: { ...updatedFrom, item: updatedFrom.items, warehouse: updatedFrom.warehouses },
            to_stock_balance: { ...updatedTo, item: updatedTo.items, warehouse: updatedTo.warehouses },
            from_ledger_entry: { ...fromLedger, item: fromLedger.items, warehouse: fromLedger.warehouses },
            to_ledger_entry: { ...toLedger, item: toLedger.items, warehouse: toLedger.warehouses },
        });
    });
}
//# sourceMappingURL=stock.js.map