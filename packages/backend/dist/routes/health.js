import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
const healthResponseSchema = z.object({
    status: z.literal('ok'),
    timestamp: z.string().datetime(),
    uptime: z.number(),
    version: z.string(),
    database: z.object({
        connected: z.boolean(),
        latencyMs: z.number().optional(),
    }),
});
const readyResponseSchema = z.object({ ready: z.boolean() });
const readyErrorSchema = z.object({ ready: z.literal(false), reason: z.string() });
const liveResponseSchema = z.object({ alive: z.literal(true) });
export async function healthRoutes(app) {
    app.get('/health', {
        schema: {
            tags: ['Health'],
            summary: 'Health check endpoint',
            response: {
                200: zodToJsonSchema(healthResponseSchema),
            },
        },
    }, async () => {
        const start = Date.now();
        let dbConnected = false;
        try {
            await app.prisma.$queryRaw `SELECT 1`;
            dbConnected = true;
        }
        catch {
            dbConnected = false;
        }
        const latencyMs = Date.now() - start;
        return {
            status: 'ok',
            timestamp: new Date().toISOString(),
            uptime: process.uptime(),
            version: process.env.npm_package_version || '1.0.0',
            database: {
                connected: dbConnected,
                latencyMs: dbConnected ? latencyMs : undefined,
            },
        };
    });
    app.get('/health/ready', {
        schema: {
            tags: ['Health'],
            summary: 'Readiness probe',
            response: {
                200: zodToJsonSchema(readyResponseSchema),
                503: zodToJsonSchema(readyErrorSchema),
            },
        },
    }, async (_, reply) => {
        try {
            await app.prisma.$queryRaw `SELECT 1`;
            return { ready: true };
        }
        catch {
            return reply.code(503).send({ ready: false, reason: 'Database not accessible' });
        }
    });
    app.get('/health/live', {
        schema: {
            tags: ['Health'],
            summary: 'Liveness probe',
            response: {
                200: zodToJsonSchema(liveResponseSchema),
            },
        },
    }, async () => {
        return { alive: true };
    });
}
//# sourceMappingURL=health.js.map