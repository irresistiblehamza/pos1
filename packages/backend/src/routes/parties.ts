import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { Prisma } from '@prisma/client';

const partyQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  search: z.string().optional(),
  type: z.enum(['CUSTOMER', 'SUPPLIER', 'BOTH', 'EMPLOYEE', 'OTHER']).optional(),
  is_active: z.coerce.boolean().optional(),
  sort_by: z.enum(['name', 'created_at', 'updated_at']).default('name'),
  sort_order: z.enum(['asc', 'desc']).default('asc'),
});

const partyCreateSchema = z.object({
  company_id: z.string().uuid(),
  group_id: z.string().uuid(),
  type: z.enum(['CUSTOMER', 'SUPPLIER', 'BOTH', 'EMPLOYEE', 'OTHER']),
  name: z.string().min(1).max(255),
  alias: z.string().min(1).max(255),
  email: z.string().email().optional(),
  phone: z.string().max(50).optional(),
  mobile: z.string().regex(/^\d{10}$/).optional(),
  website: z.string().max(255).optional(),
  gstin: z.string().regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/i).optional(),
  pan: z.string().max(10).optional(),
  aadhaar: z.string().regex(/^\d{12}$/).optional(),
  print_name: z.string().max(255).optional(),
  tax_number: z.string().max(50).optional(),
  credit_limit: z.string().regex(/^\d+(\.\d{1,4})?$/).default('0'),
  credit_days: z.coerce.number().int().nonnegative().default(0),
  address: z.string().optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  pincode: z.string().max(20).optional(),
  country_code: z.string().max(2).default('IN'),
  contact_person: z.string().max(255).optional(),
  contact_designation: z.string().max(100).optional(),
  contact_email: z.string().email().optional(),
  contact_phone: z.string().max(50).optional(),
  bank_name: z.string().max(255).optional(),
  bank_account: z.string().max(50).optional(),
  bank_ifsc: z.string().max(20).optional(),
  bank_branch: z.string().max(255).optional(),
  opening_balance: z.string().regex(/^-?\d+(\.\d{1,4})?$/).default('0'),
  opening_balance_type: z.enum(['DR', 'CR']).default('DR'),
  previous_year_balance: z.string().regex(/^-?\d+(\.\d{1,4})?$/).default('0'),
  previous_year_balance_type: z.enum(['DR', 'CR']).default('CR'),
  price_category_id: z.string().uuid().optional().nullable(),
  is_active: z.boolean().default(true),
});

const partyUpdateSchema = partyCreateSchema.partial().omit({ company_id: true });

// JSON Schema versions for Fastify v5
const partyQueryJsonSchema = zodToJsonSchema(partyQuerySchema);
const partyCreateJsonSchema = zodToJsonSchema(partyCreateSchema);
const partyUpdateJsonSchema = zodToJsonSchema(partyUpdateSchema);

const partyResponseSchema = z.object({
  id: z.string().uuid(),
  company_id: z.string().uuid(),
  group_id: z.string().uuid().nullable(),
  type: z.string(),
  name: z.string(),
  alias: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  mobile: z.string().nullable(),
  website: z.string().nullable(),
  gstin: z.string().nullable(),
  pan: z.string().nullable(),
  aadhaar: z.string().nullable(),
  print_name: z.string().nullable(),
  tax_number: z.string().nullable(),
  credit_limit: z.instanceof(Prisma.Decimal),
  credit_days: z.number(),
  address: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  pincode: z.string().nullable(),
  country_code: z.string(),
  contact_person: z.string().nullable(),
  contact_designation: z.string().nullable(),
  contact_email: z.string().nullable(),
  contact_phone: z.string().nullable(),
  bank_name: z.string().nullable(),
  bank_account: z.string().nullable(),
  bank_ifsc: z.string().nullable(),
  bank_branch: z.string().nullable(),
  opening_balance: z.instanceof(Prisma.Decimal),
  opening_balance_type: z.string(),
  previous_year_balance: z.instanceof(Prisma.Decimal),
  previous_year_balance_type: z.string(),
  price_category_id: z.string().uuid().nullable(),
  price_category_code: z.string().nullable(),
  price_category_name: z.string().nullable(),
  is_active: z.boolean(),
  created_at: z.date(),
  updated_at: z.date(),
});

const partiesListResponseSchema = z.object({
  data: z.array(partyResponseSchema),
  pagination: z.object({
    page: z.number(),
    limit: z.number(),
    total: z.number(),
    totalPages: z.number(),
  }),
});

export async function partiesRoutes(app: FastifyInstance): Promise<void> {
  // GET /api/parties
  app.get(
    '/parties',
    {
      schema: {
        tags: ['Parties'],
        summary: 'List parties with pagination and filters',
        querystring: partyQueryJsonSchema,
        response: {
          200: zodToJsonSchema(partiesListResponseSchema),
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const user = request.user!;
      const query = request.query as z.infer<typeof partyQuerySchema>;
      const { page, limit, search, type, is_active, sort_by, sort_order } = query;

      const where: Prisma.PartyWhereInput = {
        company_id: user.companyId,
        ...(type && { type }),
        ...(is_active !== undefined && { is_active }),
        ...(search && {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { alias: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } },
            { phone: { contains: search, mode: 'insensitive' } },
            { mobile: { contains: search, mode: 'insensitive' } },
            { gstin: { contains: search, mode: 'insensitive' } },
          ],
        }),
      };

      const [parties, total] = await Promise.all([
        app.prisma.party.findMany({
          where,
          include: {
            price_category: {
              select: { id: true, category_code: true, name: true },
            },
          },
          orderBy: { [sort_by]: sort_order },
          skip: (page - 1) * limit,
          take: limit,
        }),
        app.prisma.party.count({ where }),
      ]);

      // Transform to include category_code and category_name in response
      const partiesWithCategory = parties.map(party => ({
        ...party,
        price_category_code: party.price_category?.category_code ?? null,
        price_category_name: party.price_category?.name ?? null,
      }));

      return {
        data: partiesWithCategory,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      };
    }
  );

  // GET /api/parties/:id
  app.get(
    '/parties/:id',
    {
      schema: {
        tags: ['Parties'],
        summary: 'Get party by ID',
        params: zodToJsonSchema(z.object({ id: z.string().uuid() })),
        response: {
          200: zodToJsonSchema(partyResponseSchema),
          404: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const user = request.user!;
      const params = request.params as { id: string };

      const party = await app.prisma.party.findFirst({
        where: { id: params.id, company_id: user.companyId },
        include: {
          price_category: {
            select: { id: true, category_code: true, name: true },
          },
        },
      });

      if (!party) {
        return reply.code(404).send({ error: 'Not Found', message: 'Party not found' });
      }

      return {
        ...party,
        price_category_code: party.price_category?.category_code ?? null,
        price_category_name: party.price_category?.name ?? null,
      };
    }
  );

  // POST /api/parties
  app.post(
    '/parties',
    {
      schema: {
        tags: ['Parties'],
        summary: 'Create a new party',
        body: partyCreateJsonSchema,
        response: {
          201: zodToJsonSchema(partyResponseSchema),
          400: zodToJsonSchema(z.object({ error: z.string(), message: z.string(), issues: z.array(z.any()).optional() })),
          401: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
          409: zodToJsonSchema(z.object({ error: z.string(), message: z.string() })),
        },
      },
      preHandler: [app.authenticate],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const user = request.user!;
      const data = request.body as z.infer<typeof partyCreateSchema>;

      // Verify company access
      if (data.company_id !== user.companyId) {
        return reply.code(403).send({ error: 'Forbidden', message: 'Cannot create party for another company' });
      }

      // Validate group_id belongs to user's company
      const group = await app.prisma.partyGroup.findFirst({
        where: { id: data.group_id, company_id: user.companyId },
      });
      if (!group) {
        return reply.code(400).send({ error: 'Bad Request', message: 'Party group not found or does not belong to your company' });
      }

      // Default price_category_id to category A if omitted
      let priceCategoryId = data.price_category_id;
      if (!priceCategoryId) {
        const categoryA = await app.prisma.itemPriceList.findFirst({
          where: { company_id: user.companyId, category_code: 'A' },
        });
        if (!categoryA) {
          return reply.code(400).send({ error: 'Bad Request', message: 'Default price category A not found for this company' });
        }
        priceCategoryId = categoryA.id;
      } else {
        // Validate that provided price_category_id belongs to user's company
        const priceCategory = await app.prisma.itemPriceList.findFirst({
          where: { id: priceCategoryId, company_id: user.companyId },
        });
        if (!priceCategory) {
          return reply.code(400).send({ error: 'Bad Request', message: 'Price category not found or does not belong to your company' });
        }
      }

      // Default print_name to name when missing or blank
      const printName = data.print_name && data.print_name.trim() !== '' ? data.print_name : data.name;

      // Check for duplicate fields within company
      // Check duplicate name
      const existingByName = await app.prisma.party.findFirst({
        where: { company_id: user.companyId, name: data.name },
      });
      if (existingByName) {
        return reply.code(409).send({ error: 'Conflict', message: 'Party with this name already exists' });
      }

      // Check duplicate alias
      const existingByAlias = await app.prisma.party.findFirst({
        where: { company_id: user.companyId, alias: printName }, // alias is now required
      });
      if (existingByAlias) {
        return reply.code(409).send({ error: 'Conflict', message: 'Party with this alias already exists' });
      }

      // Check duplicate mobile
      if (data.mobile) {
        const existingByMobile = await app.prisma.party.findFirst({
          where: { company_id: user.companyId, mobile: data.mobile },
        });
        if (existingByMobile) {
          return reply.code(409).send({ error: 'Conflict', message: 'Party with this mobile number already exists' });
        }
      }

      // Check duplicate GSTIN
      if (data.gstin) {
        const existingByGstin = await app.prisma.party.findFirst({
          where: { company_id: user.companyId, gstin: data.gstin },
        });
        if (existingByGstin) {
          return reply.code(409).send({ error: 'Conflict', message: 'Party with this GSTIN already exists' });
        }
      }

      // Convert string decimals to Prisma.Decimal
      const createData: Prisma.PartyCreateInput = {
        ...data,
        print_name: printName,
        price_category: { connect: { id: priceCategoryId } },
        companies: { connect: { id: data.company_id } },
        credit_limit: new Prisma.Decimal(data.credit_limit),
        opening_balance: new Prisma.Decimal(data.opening_balance),
        previous_year_balance: new Prisma.Decimal(data.previous_year_balance),
      };

      // Remove fields that are handled by relations
      delete (createData as any).company_id;
      delete (createData as any).price_category_id;

      try {
        const party = await app.prisma.party.create({
          data: createData,
          include: {
            price_category: {
              select: { id: true, category_code: true, name: true },
            },
          },
        });
        return reply.code(201).send({
          ...party,
          price_category_code: party.price_category?.category_code ?? null,
          price_category_name: party.price_category?.name ?? null,
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          return reply.code(409).send({ error: 'Conflict', message: 'Party with this GSTIN already exists' });
        }
        throw err;
      }
    }
  );

  // PUT /api/parties/:id
  app.put(
    '/parties/:id',
    {
      schema: {
        tags: ['Parties'],
        summary: 'Update a party',
        params: zodToJsonSchema(z.object({ id: z.string().uuid() })),
        body: partyUpdateJsonSchema,
        response: {
          200: zodToJsonSchema(partyResponseSchema),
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
      const data = request.body as z.infer<typeof partyUpdateSchema>;

      // Check ownership
      const existing = await app.prisma.party.findFirst({
        where: { id, company_id: user.companyId },
      });

      if (!existing) {
        return reply.code(404).send({ error: 'Not Found', message: 'Party not found' });
      }

      // Validate group_id ownership if provided
      if (data.group_id !== undefined) {
        if (data.group_id) {
          const group = await app.prisma.partyGroup.findFirst({
            where: { id: data.group_id, company_id: user.companyId },
          });
          if (!group) {
            return reply.code(400).send({ error: 'Bad Request', message: 'Party group not found or does not belong to your company' });
          }
        }
        // If group_id is explicitly set to null, allow it (removes group assignment)
      }

      // Validate price_category_id ownership if provided
      if (data.price_category_id !== undefined) {
        if (data.price_category_id) {
          const priceCategory = await app.prisma.itemPriceList.findFirst({
            where: { id: data.price_category_id, company_id: user.companyId },
          });
          if (!priceCategory) {
            return reply.code(400).send({ error: 'Bad Request', message: 'Price category not found or does not belong to your company' });
          }
        }
        // If price_category_id is explicitly set to null, allow it (removes category assignment)
      }

      // Handle print_name: if explicitly blank, default to updated name; if omitted, preserve existing
      let printNameValue: string | undefined;
      if ('print_name' in data) {
        // print_name was explicitly provided (could be empty string)
        printNameValue = data.print_name && data.print_name.trim() !== '' ? data.print_name : (data.name || existing.name);
      }
      // If print_name not in data, it's omitted - preserve existing (don't set in updateData)

      // Check for duplicate fields within company (excluding current party)
      // Check duplicate name
      if (data.name && data.name !== existing.name) {
        const duplicateByName = await app.prisma.party.findFirst({
          where: { company_id: user.companyId, name: data.name, NOT: { id } },
        });
        if (duplicateByName) {
          return reply.code(409).send({ error: 'Conflict', message: 'Party with this name already exists' });
        }
      }

      // Check duplicate alias
      const aliasToCheck = printNameValue !== undefined ? printNameValue : (data.alias || existing.alias);
      if (aliasToCheck && aliasToCheck !== existing.alias) {
        const duplicateByAlias = await app.prisma.party.findFirst({
          where: { company_id: user.companyId, alias: aliasToCheck, NOT: { id } },
        });
        if (duplicateByAlias) {
          return reply.code(409).send({ error: 'Conflict', message: 'Party with this alias already exists' });
        }
      }

      // Check duplicate mobile
      if (data.mobile && data.mobile !== existing.mobile) {
        const duplicateByMobile = await app.prisma.party.findFirst({
          where: { company_id: user.companyId, mobile: data.mobile, NOT: { id } },
        });
        if (duplicateByMobile) {
          return reply.code(409).send({ error: 'Conflict', message: 'Party with this mobile number already exists' });
        }
      }

      // Check duplicate GSTIN
      if (data.gstin && data.gstin !== existing.gstin) {
        const duplicateByGstin = await app.prisma.party.findFirst({
          where: { company_id: user.companyId, gstin: data.gstin, NOT: { id } },
        });
        if (duplicateByGstin) {
          return reply.code(409).send({ error: 'Conflict', message: 'Party with this GSTIN already exists' });
        }
      }

      // Convert string decimals to Prisma.Decimal
      const updateData: Prisma.PartyUpdateInput = { ...data };
      if (data.credit_limit) updateData.credit_limit = new Prisma.Decimal(data.credit_limit);
      if (data.opening_balance) updateData.opening_balance = new Prisma.Decimal(data.opening_balance);
      if (printNameValue !== undefined) updateData.print_name = printNameValue;

      // Remove relation fields from direct update
      delete (updateData as any).company_id;

      try {
        const party = await app.prisma.party.update({
          where: { id },
          data: updateData,
          include: {
            price_category: {
              select: { id: true, category_code: true, name: true },
            },
          },
        });
        return {
          ...party,
          price_category_code: party.price_category?.category_code ?? null,
          price_category_name: party.price_category?.name ?? null,
        };
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          return reply.code(409).send({ error: 'Conflict', message: 'Party with this GSTIN already exists' });
        }
        throw err;
      }
    }
  );

  // DELETE /api/parties/:id
  app.delete(
    '/parties/:id',
    {
      schema: {
        tags: ['Parties'],
        summary: 'Delete a party (soft delete by setting is_active=false)',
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

      const existing = await app.prisma.party.findFirst({
        where: { id, company_id: user.companyId },
      });

      if (!existing) {
        return reply.code(404).send({ error: 'Not Found', message: 'Party not found' });
      }

      // Soft delete
      await app.prisma.party.update({
        where: { id },
        data: { is_active: false },
      });

      return reply.code(200).send({ message: 'Party deactivated successfully' });
    }
  );
}