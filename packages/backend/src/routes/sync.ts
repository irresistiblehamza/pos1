import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { Prisma } from '@prisma/client';

const syncPullQuerySchema = z.object({
  last_sync_at: z.coerce.date().optional(),
});

const syncPullQueryJsonSchema = zodToJsonSchema(syncPullQuerySchema, { target: 'jsonSchema7' });

const syncPullResponseSchema = z.object({
  changes: z.object({
    items: z.array(z.any()),
    parties: z.array(z.any()),
    warehouses: z.array(z.any()),
  }),
  server_time: z.date(),
});

const syncPullResponseJsonSchema = zodToJsonSchema(syncPullResponseSchema, { target: 'jsonSchema7' });

const syncPushBodySchema = z.object({
  items: z.array(z.any()).optional(),
  parties: z.array(z.any()).optional(),
});

const syncPushBodyJsonSchema = zodToJsonSchema(syncPushBodySchema, { target: 'jsonSchema7' });

const syncPushResponseSchema = z.object({ success: z.boolean() });
const syncPushResponseJsonSchema = zodToJsonSchema(syncPushResponseSchema, { target: 'jsonSchema7' });

const errorResponseSchema = z.object({ error: z.string(), message: z.string() });
const errorResponseJsonSchema = zodToJsonSchema(errorResponseSchema, { target: 'jsonSchema7' });

export async function syncRoutes(app: FastifyInstance): Promise<void> {
  // GET /api/sync/pull
  app.get(
    '/sync/pull',
    {
      schema: {
        tags: ['Sync'],
        summary: 'Pull incremental changes',
        querystring: syncPullQueryJsonSchema,
        response: {
          200: syncPullResponseJsonSchema,
          401: errorResponseJsonSchema,
        },
      },
      preHandler: [app.authenticate],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const user = request.user!;
      const query = request.query as z.infer<typeof syncPullQuerySchema>;
      const { last_sync_at } = query;

      const where: Prisma.ItemWhereInput = {
        company_id: user.companyId,
        ...(last_sync_at && { updated_at: { gt: last_sync_at } }),
      };

      const [items, parties, warehouses] = await Promise.all([
        app.prisma.item.findMany({ where }),
        app.prisma.party.findMany({ where: { company_id: user.companyId, ...(last_sync_at && { updated_at: { gt: last_sync_at } }) } }),
        app.prisma.warehouse.findMany({ where: { company_id: user.companyId, ...(last_sync_at && { updated_at: { gt: last_sync_at } }) } }),
      ]);

      return {
        changes: {
          items,
          parties,
          warehouses,
        },
        server_time: new Date(),
      };
    }
  );

  // POST /api/sync/push
  app.post(
    '/sync/push',
    {
      schema: {
        tags: ['Sync'],
        summary: 'Push batch changes',
        body: syncPushBodyJsonSchema,
        response: {
          200: syncPushResponseJsonSchema,
          401: errorResponseJsonSchema,
        },
      },
      preHandler: [app.authenticate],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      // Basic implementation of push (conflict resolution is complex)
      return { success: true };
    }
  );
}
