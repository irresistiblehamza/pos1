import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { Prisma } from '@prisma/client';

const partyGroupQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  search: z.string().optional(),
  sort_by: z.enum(['name', 'created_at', 'updated_at']).default('name'),
  sort_order: z.enum(['asc', 'desc']).default('asc'),
});

const partyGroupCreateSchema = z.object({
  company_id: z.string().uuid(),
  parent_id: z.string().uuid().optional().nullable(),
  name: z.string().min(1).max(255),
  nature: z.enum(['SUNDRY_DEBTORS', 'SUNDRY_CREDITORS', 'BANK_OD', 'BANK_CC', 'CASH_IN_HAND', 'BANK_ACCOUNTS', 'LOANS_LIABILITY', 'SECURED_LOANS', 'UNSECURED_LOANS', 'FIXED_ASSETS', 'CURRENT_ASSETS', 'INVESTMENTS', 'BRANCH_DIVISIONS', 'SALES_ACCOUNTS', 'PURCHASE_ACCOUNTS', 'DIRECT_INCOMES', 'INDIRECT_INCOMES', 'DIRECT_EXPENSES', 'INDIRECT_EXPENSES', 'DUTIES_TAXES', 'PROVISIONS', 'SUSPENSE', 'OTHER']),
});

const partyGroupUpdateSchema = partyGroupCreateSchema.partial().omit({ company_id: true });

const partyGroupQueryJsonSchema = zodToJsonSchema(partyGroupQuerySchema);
const partyGroupCreateJsonSchema = zodToJsonSchema(partyGroupCreateSchema);
const partyGroupUpdateJsonSchema = zodToJsonSchema(partyGroupUpdateSchema);

const partyGroupResponseSchema = z.object({
  id: z.string().uuid(),
  company_id: z.string().uuid(),
  parent_id: z.string().uuid().nullable(),
  name: z.string(),
  nature: z.string(),
  is_system: z.boolean(),
  created_at: z.date(),
  updated_at: z.date(),
});

const partyGroupsListResponseSchema = z.object({
  data: z.array(partyGroupResponseSchema),
  pagination: z.object({
    page: z.number(),
    limit: z.number(),
    total: z.number(),
    totalPages: z.number(),
  }),
});

export async function partyGroupRoutes(app: FastifyInstance): Promise<void> {
  // GET /api/party-groups
  app.get(
    '/party-groups',
    {
      schema: {
        tags: ['Party Groups'],
        summary: 'List party groups with pagination and filters',
        querystring: partyGroupQueryJsonSchema,
        response: {
          200: zodToJsonSchema(partyGroupsListResponseSchema),
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const user = request.user!;
      const query = request.query as z.infer<typeof partyGroupQuerySchema>;
      const { page, limit, search, sort_by, sort_order } = query;

      const where: Prisma.PartyGroupWhereInput = {
        company_id: user.companyId,
        ...(search && {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { nature: { contains: search, mode: 'insensitive' } },
          ],
        }),
      };

      const [partyGroups, total] = await Promise.all([
        app.prisma.partyGroup.findMany({
          where,
          orderBy: { [sort_by]: sort_order },
          skip: (page - 1) * limit,
          take: limit,
        }),
        app.prisma.partyGroup.count({ where }),
      ]);

      return {
        data: partyGroups,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      };
    }
  );

  // GET /api/party-groups/:id
  app.get(
    '/party-groups/:id',
    {
      schema: {
        tags: ['Party Groups'],
        summary: 'Get party group by ID',
        params: zodToJsonSchema(z.object({ id: z.string().uuid() })),
        response: {
          200: zodToJsonSchema(partyGroupResponseSchema),
          404: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const user = request.user!;
      const params = request.params as { id: string };

      const partyGroup = await app.prisma.partyGroup.findFirst({
        where: { id: params.id, company_id: user.companyId },
      });

      if (!partyGroup) {
        return reply.code(404).send({ error: 'Not Found', message: 'Party group not found' });
      }

      return partyGroup;
    }
  );

  // POST /api/party-groups
  app.post(
    '/party-groups',
    {
      schema: {
        tags: ['Party Groups'],
        summary: 'Create a new party group',
        body: partyGroupCreateJsonSchema,
        response: {
          201: zodToJsonSchema(partyGroupResponseSchema),
          400: zodToJsonSchema(z.object({ error: z.string(), message: z.string(), issues: z.array(z.any()).optional() })),
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
          403: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
          409: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const user = request.user!;
      const data = request.body as z.infer<typeof partyGroupCreateSchema>;

      // Verify company access
      if (data.company_id !== user.companyId) {
        return reply.code(403).send({ error: 'Forbidden', message: 'Cannot create party group for another company' });
      }

      // Check for duplicate group name within company
      const existingByName = await app.prisma.partyGroup.findFirst({
        where: { company_id: user.companyId, name: data.name },
      });
      if (existingByName) {
        return reply.code(409).send({ error: 'Conflict', message: 'Party group with this name already exists' });
      }

      // Validate parent group ownership if parent_id provided
      if (data.parent_id) {
        const parentGroup = await app.prisma.partyGroup.findFirst({
          where: { id: data.parent_id, company_id: user.companyId },
        });
        if (!parentGroup) {
          return reply.code(400).send({ error: 'Bad Request', message: 'Parent group not found or does not belong to your company' });
        }
      }

      const createData: Prisma.PartyGroupCreateInput = {
        ...data,
        companies: { connect: { id: data.company_id } },
        ...(data.parent_id && { party_groups: { connect: { id: data.parent_id } } }),
      };

      delete (createData as any).company_id;
      delete (createData as any).parent_id;

      try {
        const partyGroup = await app.prisma.partyGroup.create({ data: createData });
        return reply.code(201).send(partyGroup);
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          return reply.code(409).send({ error: 'Conflict', message: 'Party group with this name already exists' });
        }
        throw err;
      }
    }
  );

  // PUT /api/party-groups/:id
  app.put(
    '/party-groups/:id',
    {
      schema: {
        tags: ['Party Groups'],
        summary: 'Update a party group',
        params: zodToJsonSchema(z.object({ id: z.string().uuid() })),
        body: partyGroupUpdateJsonSchema,
        response: {
          200: zodToJsonSchema(partyGroupResponseSchema),
          400: zodToJsonSchema(z.object({ error: z.string(), message: z.string(), issues: z.array(z.any()).optional() })),
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
          404: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
          409: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const user = request.user!;
      const params = request.params as { id: string };
      const { id } = params;
      const data = request.body as z.infer<typeof partyGroupUpdateSchema>;

      // Check ownership
      const existing = await app.prisma.partyGroup.findFirst({
        where: { id, company_id: user.companyId },
      });

      if (!existing) {
        return reply.code(404).send({ error: 'Not Found', message: 'Party group not found' });
      }

      // Check for duplicate name within company (excluding current group)
      if (data.name && data.name !== existing.name) {
        const duplicateByName = await app.prisma.partyGroup.findFirst({
          where: { company_id: user.companyId, name: data.name, NOT: { id } },
        });
        if (duplicateByName) {
          return reply.code(409).send({ error: 'Conflict', message: 'Party group with this name already exists' });
        }
      }

      // Validate parent group ownership if parent_id provided
      if (data.parent_id !== undefined) {
        if (data.parent_id) {
          const parentGroup = await app.prisma.partyGroup.findFirst({
            where: { id: data.parent_id, company_id: user.companyId },
          });
          if (!parentGroup) {
            return reply.code(400).send({ error: 'Bad Request', message: 'Parent group not found or does not belong to your company' });
          }
        }
        // If parent_id is explicitly set to null, allow it (removes parent)
      }

      const updateData: Prisma.PartyGroupUpdateInput = { ...data };
      if (data.parent_id !== undefined) {
        if (data.parent_id) {
          updateData.party_groups = { connect: { id: data.parent_id } };
        } else {
          updateData.party_groups = { disconnect: true };
        }
      }
      delete (updateData as any).parent_id;
      delete (updateData as any).company_id;

      try {
        const partyGroup = await app.prisma.partyGroup.update({
          where: { id },
          data: updateData,
        });
        return partyGroup;
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          return reply.code(409).send({ error: 'Conflict', message: 'Party group with this name already exists' });
        }
        throw err;
      }
    }
  );

  // DELETE /api/party-groups/:id
  app.delete(
    '/party-groups/:id',
    {
      schema: {
        tags: ['Party Groups'],
        summary: 'Delete a party group',
        params: zodToJsonSchema(z.object({ id: z.string().uuid() })),
        response: {
          200: zodToJsonSchema(z.object({ message: z.string() })),
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
          404: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const user = request.user!;
      const params = request.params as { id: string };
      const { id } = params;

      const existing = await app.prisma.partyGroup.findFirst({
        where: { id, company_id: user.companyId },
      });

      if (!existing) {
        return reply.code(404).send({ error: 'Not Found', message: 'Party group not found' });
      }

      // Check if group has child groups
      const childGroups = await app.prisma.partyGroup.findFirst({
        where: { parent_id: id },
      });
      if (childGroups) {
        return reply.code(400).send({ error: 'Bad Request', message: 'Cannot delete party group with child groups. Remove or reassign child groups first.' });
      }

      // Check if group has parties
      const parties = await app.prisma.party.findFirst({
        where: { group_id: id },
      });
      if (parties) {
        return reply.code(400).send({ error: 'Bad Request', message: 'Cannot delete party group with associated parties. Reassign parties first.' });
      }

      // Hard delete (no is_active field in PartyGroup model)
      await app.prisma.partyGroup.delete({
        where: { id },
      });

      return reply.code(200).send({ message: 'Party group deleted successfully' });
    }
  );
}