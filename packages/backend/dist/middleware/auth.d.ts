import type { FastifyRequest, FastifyReply, HookHandlerDoneFunction } from 'fastify';
/**
 * Require authentication hook - attaches user, companyId, and roles to request
 * Uses the authenticated user from JWT to fetch current company context
 */
export declare function requireAuth(request: FastifyRequest, reply: FastifyReply, done: HookHandlerDoneFunction): Promise<void>;
/**
 * Optional authentication hook - attaches user if token is valid, continues without error if not
 */
export declare function optionalAuth(request: FastifyRequest, reply: FastifyReply, done: HookHandlerDoneFunction): Promise<void>;
/**
 * Require specific role(s) hook
 */
export declare function requireRole(...allowedRoles: string[]): (request: FastifyRequest, reply: FastifyReply, done: HookHandlerDoneFunction) => Promise<void>;
/**
 * Require super admin hook
 */
export declare function requireSuperAdmin(request: FastifyRequest, reply: FastifyReply, done: HookHandlerDoneFunction): Promise<void>;
//# sourceMappingURL=auth.d.ts.map