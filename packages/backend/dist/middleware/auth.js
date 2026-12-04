/**
 * Require authentication hook - attaches user, companyId, and roles to request
 * Uses the authenticated user from JWT to fetch current company context
 * Promise-based for Fastify v5
 */
export async function requireAuth(request, reply) {
    // Verify JWT token
    await request.jwtVerify();
    const payload = request.user;
    if (!payload || !payload.id) {
        return reply.code(401).send({ error: 'Unauthorized', message: 'Invalid token payload' });
    }
    // Fetch user with company associations and roles
    const user = await request.server.prisma.user.findUnique({
        where: { id: payload.id },
        include: {
            user_companies: {
                where: { is_default: true },
                include: {
                    roles: true,
                    companies: true,
                },
            },
        },
    });
    if (!user || !user.is_active) {
        return reply.code(401).send({ error: 'Unauthorized', message: 'User not found or inactive' });
    }
    const defaultCompany = user.user_companies[0];
    if (!defaultCompany) {
        return reply.code(403).send({ error: 'Forbidden', message: 'No default company assigned' });
    }
    const roles = defaultCompany.roles ? [defaultCompany.roles.name] : [];
    // Attach enriched user info to request
    request.user = {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        companyId: defaultCompany.company_id,
        roles,
    };
}
/**
 * Optional authentication hook - attaches user if token is valid, continues without error if not
 * Promise-based for Fastify v5
 */
export async function optionalAuth(request, reply) {
    try {
        await request.jwtVerify();
        await requireAuth(request, reply);
    }
    catch {
        // Continue without authentication
    }
}
/**
 * Require specific role(s) hook
 * Promise-based for Fastify v5
 */
export function requireRole(...allowedRoles) {
    return async (request, reply) => {
        await requireAuth(request, reply);
        const user = request.user;
        if (!user) {
            return reply.code(401).send({ error: 'Unauthorized', message: 'Authentication required' });
        }
        const hasRole = user.roles.some((role) => allowedRoles.includes(role));
        if (!hasRole) {
            return reply.code(403).send({ error: 'Forbidden', message: 'Insufficient permissions' });
        }
    };
}
/**
 * Require super admin hook
 * Promise-based for Fastify v5
 */
export async function requireSuperAdmin(request, reply) {
    await requireAuth(request, reply);
    const user = request.user;
    if (!user) {
        return reply.code(401).send({ error: 'Unauthorized', message: 'Authentication required' });
    }
    // Check if user is super admin
    const dbUser = await request.server.prisma.user.findUnique({
        where: { id: user.id },
        select: { is_super_admin: true },
    });
    if (!dbUser?.is_super_admin) {
        return reply.code(403).send({ error: 'Forbidden', message: 'Super admin access required' });
    }
}
/**
 * Require specific permission hook
 * Checks user's role in their default company for the permission code
 * Promise-based for Fastify v5
 */
export function requirePermission(permissionCode) {
    return async (request, reply) => {
        await requireAuth(request, reply);
        const user = request.user;
        if (!user) {
            return reply.code(401).send({ error: 'Unauthorized', message: 'Authentication required' });
        }
        // Check if user's roles have the required permission (legacy + multi-role)
        const userCompany = await request.server.prisma.userCompany.findFirst({
            where: {
                user_id: user.id,
                company_id: user.companyId,
            },
            include: {
                roles: {
                    include: {
                        role_permissions: {
                            include: {
                                permissions: true,
                            },
                        },
                    },
                },
                user_roles: {
                    include: {
                        roles: {
                            include: {
                                role_permissions: {
                                    include: {
                                        permissions: true,
                                    },
                                },
                            },
                        },
                    },
                },
            },
        });
        // Collect permissions from both legacy single role and new multi-roles
        const legacyPermissions = userCompany?.roles?.role_permissions?.map((rp) => rp.permissions.code) ?? [];
        const multiRolePermissions = userCompany?.user_roles?.flatMap((ur) => ur.roles?.role_permissions?.map((rp) => rp.permissions.code) ?? []) ?? [];
        const allPermissions = [...legacyPermissions, ...multiRolePermissions];
        const hasPermission = allPermissions.includes(permissionCode);
        if (!hasPermission) {
            return reply.code(403).send({ error: 'Forbidden', message: 'Insufficient permissions' });
        }
    };
}
//# sourceMappingURL=auth.js.map