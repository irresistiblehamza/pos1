import type { FastifyRequest, FastifyReply } from 'fastify';
/**
 * Require authentication hook - attaches user, companyId, and roles to request
 * Uses the authenticated user from JWT to fetch current company context
 * Promise-based for Fastify v5
 */
export declare function requireAuth(request: FastifyRequest, reply: FastifyReply): Promise<void>;
/**
 * Optional authentication hook - attaches user if token is valid, continues without error if not
 * Promise-based for Fastify v5
 */
export declare function optionalAuth(request: FastifyRequest, reply: FastifyReply): Promise<void>;
/**
 * Require specific role(s) hook
 * Promise-based for Fastify v5
 */
export declare function requireRole(...allowedRoles: string[]): (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
/**
 * Require super admin hook
 * Promise-based for Fastify v5
 */
export declare function requireSuperAdmin(request: FastifyRequest, reply: FastifyReply): Promise<void>;
/**
 * Require specific permission hook
 * Checks user's role in their default company for the permission code
 * Promise-based for Fastify v5
 */
export declare function requirePermission(permissionCode: string): (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
//# sourceMappingURL=auth.d.ts.map