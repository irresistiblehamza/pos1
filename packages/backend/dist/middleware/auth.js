import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
/**
 * Require authentication hook - attaches user, companyId, and roles to request
 * Uses the authenticated user from JWT to fetch current company context
 */
export async function requireAuth(request, reply, done) {
    try {
        // Verify JWT token
        await request.jwtVerify();
        const payload = request.user;
        if (!payload || !payload.id) {
            return reply.code(401).send({ error: 'Unauthorized', message: 'Invalid token payload' });
        }
        // Fetch user with company associations and roles
        const user = await prisma.user.findUnique({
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
        done();
    }
    catch (err) {
        request.log.error({ err }, 'Authentication error');
        return reply.code(401).send({ error: 'Unauthorized', message: 'Authentication failed' });
    }
}
/**
 * Optional authentication hook - attaches user if token is valid, continues without error if not
 */
export async function optionalAuth(request, reply, done) {
    try {
        await request.jwtVerify();
        await requireAuth(request, reply, done);
    }
    catch {
        // Continue without authentication
        done();
    }
}
/**
 * Require specific role(s) hook
 */
export function requireRole(...allowedRoles) {
    return async (request, reply, done) => {
        await requireAuth(request, reply, async (err) => {
            if (err)
                return;
            const user = request.user;
            if (!user) {
                return reply.code(401).send({ error: 'Unauthorized', message: 'Authentication required' });
            }
            const hasRole = user.roles.some((role) => allowedRoles.includes(role));
            if (!hasRole) {
                return reply.code(403).send({ error: 'Forbidden', message: 'Insufficient permissions' });
            }
            done();
        });
    };
}
/**
 * Require super admin hook
 */
export async function requireSuperAdmin(request, reply, done) {
    await requireAuth(request, reply, async (err) => {
        if (err)
            return;
        const user = request.user;
        if (!user) {
            return reply.code(401).send({ error: 'Unauthorized', message: 'Authentication required' });
        }
        // Check if user is super admin
        const dbUser = await prisma.user.findUnique({
            where: { id: user.id },
            select: { is_super_admin: true },
        });
        if (!dbUser?.is_super_admin) {
            return reply.code(403).send({ error: 'Forbidden', message: 'Super admin access required' });
        }
        done();
    });
}
//# sourceMappingURL=auth.js.map