import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { requirePermission } from '../middleware/auth.js';

const companySettingsSchema = z.object({
  allow_negative_stock: z.boolean().optional(),
  auto_create_ledgers: z.boolean().optional(),
  default_warehouse_id: z.string().uuid().nullable().optional(),
  default_cash_ledger_id: z.string().uuid().nullable().optional(),
  default_bank_ledger_id: z.string().uuid().nullable().optional(),
  invoice_prefix: z.string().max(20).nullable().optional(),
  voucher_numbering_scheme: z.string().max(50).nullable().optional(),
  decimal_precision: z.number().int().positive().optional(),
  rounding_method: z.string().max(20).nullable().optional(),
});

const companySettingsResponseSchema = z.object({
  id: z.string().uuid(),
  company_id: z.string().uuid(),
  allow_negative_stock: z.boolean(),
  auto_create_ledgers: z.boolean(),
  default_warehouse_id: z.string().uuid().nullable(),
  default_cash_ledger_id: z.string().uuid().nullable(),
  default_bank_ledger_id: z.string().uuid().nullable(),
  invoice_prefix: z.string().max(20).nullable(),
  voucher_numbering_scheme: z.string().max(50).nullable(),
  decimal_precision: z.number().int().positive(),
  rounding_method: z.string().max(20).nullable(),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
});

const errorResponseSchema = z.object({ error: z.string(), message: z.string() });

export async function companySettingsRoutes(app: FastifyInstance): Promise<void> {
  // GET /api/company-settings - Get company settings for authenticated user's company
  app.get(
    '/company-settings',
    {
      schema: {
        tags: ['Company Settings'],
        summary: 'Get company settings for the current company',
        response: {
          200: zodToJsonSchema(companySettingsResponseSchema),
          401: zodToJsonSchema(errorResponseSchema),
          403: zodToJsonSchema(errorResponseSchema),
          404: zodToJsonSchema(errorResponseSchema),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const user = request.user as { id: string; companyId: string; roles: string[] };

      const settings = await app.prisma.companySettings.findUnique({
        where: { company_id: user.companyId },
      });

      if (!settings) {
        return reply.code(404).send({ error: 'Not Found', message: 'Company settings not found' });
      }

      return settings;
    }
  );

  // PUT /api/company-settings - Update company settings for authenticated user's company
  app.put(
    '/company-settings',
    {
      schema: {
        tags: ['Company Settings'],
        summary: 'Update company settings for the current company',
        body: zodToJsonSchema(companySettingsSchema),
        response: {
          200: zodToJsonSchema(companySettingsResponseSchema),
          400: zodToJsonSchema(errorResponseSchema),
          401: zodToJsonSchema(errorResponseSchema),
          403: zodToJsonSchema(errorResponseSchema),
          404: zodToJsonSchema(errorResponseSchema),
        },
      },
      preHandler: [app.authenticate, requirePermission('company.settings')],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const user = request.user as { id: string; companyId: string; roles: string[] };
      const data = request.body as z.infer<typeof companySettingsSchema>;

      // Check if settings exist
      const existing = await app.prisma.companySettings.findUnique({
        where: { company_id: user.companyId },
      });

      if (!existing) {
        return reply.code(404).send({ error: 'Not Found', message: 'Company settings not found' });
      }

      // Prepare update data - filter out undefined values
      const updateData: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(data)) {
        if (value !== undefined) {
          updateData[key] = value;
        }
      }

      const updated = await app.prisma.companySettings.update({
        where: { company_id: user.companyId },
        data: updateData,
      });

      return updated;
    }
  );
}