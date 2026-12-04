import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { requirePermission } from '../middleware/auth.js';
const assignRolesBodySchema = z.object({
    roleIds: z.array(z.string().uuid()).min(1, 'At least one role is required'),
});
const assignRolesParamsSchema = z.object({
    id: z.string().uuid(),
});
const roleResponseSchema = z.object({
    id: z.string().uuid(),
    name: z.string(),
    description: z.string().nullable(),
});
const assignRolesResponseSchema = z.object({
    message: z.string(),
    roles: z.array(roleResponseSchema),
});
const errorResponseSchema = z.object({ error: z.string(), message: z.string() });
export async function usersRoutes(app) {
    // PUT /api/users/:id/roles - Assign multiple roles to a staff member
    app.put('/users/:id/roles', {
        schema: {
            tags: ['Users'],
            summary: 'Assign multiple roles to a staff member',
            params: zodToJsonSchema(assignRolesParamsSchema),
            body: zodToJsonSchema(assignRolesBodySchema),
            response: {
                200: zodToJsonSchema(assignRolesResponseSchema),
                400: zodToJsonSchema(errorResponseSchema),
                401: zodToJsonSchema(errorResponseSchema),
                403: zodToJsonSchema(errorResponseSchema),
                404: zodToJsonSchema(errorResponseSchema),
            },
        },
        preHandler: [app.authenticate, requirePermission('user.manage')],
    }, async (request, reply) => {
        const { id: userId } = request.params;
        const { roleIds } = request.body;
        const currentUser = request.user;
        // Reject duplicate role IDs
        const uniqueRoleIds = new Set(roleIds);
        if (uniqueRoleIds.size !== roleIds.length) {
            return reply.code(400).send({ error: 'Bad Request', message: 'Duplicate role IDs are not allowed' });
        }
        // Verify the target user exists and belongs to the same company
        const targetUser = await app.prisma.user.findUnique({
            where: { id: userId },
            include: {
                user_companies: {
                    where: { company_id: currentUser.companyId },
                    include: {
                        roles: true,
                        companies: true,
                    },
                },
            },
        });
        if (!targetUser) {
            return reply.code(404).send({ error: 'Not Found', message: 'User not found' });
        }
        const userCompany = targetUser.user_companies[0];
        if (!userCompany) {
            return reply.code(403).send({ error: 'Forbidden', message: 'User does not belong to your company' });
        }
        // Verify all roles belong to the same company
        const roles = await app.prisma.role.findMany({
            where: {
                id: { in: roleIds },
                company_id: currentUser.companyId,
            },
        });
        if (roles.length !== roleIds.length) {
            return reply.code(400).send({ error: 'Bad Request', message: 'One or more roles not found or do not belong to your company' });
        }
        // Use transaction to update user roles atomically
        await app.prisma.$transaction(async (tx) => {
            // Delete existing UserRole records for this user in this company
            await tx.userRole.deleteMany({
                where: {
                    user_id: userId,
                    company_id: currentUser.companyId,
                },
            });
            // Create new UserRole records
            await tx.userRole.createMany({
                data: roleIds.map((roleId) => ({
                    user_id: userId,
                    company_id: currentUser.companyId,
                    role_id: roleId,
                })),
            });
            // Update the legacy UserCompany.role_id to the first role (primary/legacy role)
            await tx.userCompany.update({
                where: {
                    user_id_company_id: {
                        user_id: userId,
                        company_id: currentUser.companyId,
                    },
                },
                data: {
                    role_id: roleIds[0],
                },
            });
        });
        // Fetch the updated roles for response
        const updatedRoles = await app.prisma.role.findMany({
            where: {
                id: { in: roleIds },
            },
        });
        return {
            message: 'Roles assigned successfully',
            roles: updatedRoles.map((role) => ({
                id: role.id,
                name: role.name,
                description: role.description,
            })),
        };
    });
    // GET /api/users/:id/roles - Get current roles for a staff member
    app.get('/users/:id/roles', {
        schema: {
            tags: ['Users'],
            summary: 'Get current roles for a staff member',
            params: zodToJsonSchema(assignRolesParamsSchema),
            response: {
                200: zodToJsonSchema(z.object({ roles: z.array(roleResponseSchema) })),
                401: zodToJsonSchema(errorResponseSchema),
                403: zodToJsonSchema(errorResponseSchema),
                404: zodToJsonSchema(errorResponseSchema),
            },
        },
        preHandler: [app.authenticate, requirePermission('user.read')],
    }, async (request, reply) => {
        const { id: userId } = request.params;
        const currentUser = request.user;
        // Verify the target user exists and belongs to the same company
        const targetUser = await app.prisma.user.findUnique({
            where: { id: userId },
            include: {
                user_companies: {
                    where: { company_id: currentUser.companyId },
                    include: {
                        roles: true,
                        companies: true,
                    },
                },
            },
        });
        if (!targetUser) {
            return reply.code(404).send({ error: 'Not Found', message: 'User not found' });
        }
        const userCompany = targetUser.user_companies[0];
        if (!userCompany) {
            return reply.code(403).send({ error: 'Forbidden', message: 'User does not belong to your company' });
        }
        // Get all UserRole records for this user in this company
        const userRoles = await app.prisma.userRole.findMany({
            where: {
                user_id: userId,
                company_id: currentUser.companyId,
            },
            include: {
                roles: true,
            },
        });
        let roles = userRoles.map((ur) => ({
            id: ur.roles.id,
            name: ur.roles.name,
            description: ur.roles.description,
        }));
        // If no UserRole records exist, fall back to legacy UserCompany.role_id
        if (roles.length === 0 && userCompany.role_id) {
            const legacyRole = await app.prisma.role.findUnique({
                where: { id: userCompany.role_id },
            });
            if (legacyRole) {
                roles = [{
                        id: legacyRole.id,
                        name: legacyRole.name,
                        description: legacyRole.description,
                    }];
            }
        }
        return { roles };
    });
}
//# sourceMappingURL=users.js.map