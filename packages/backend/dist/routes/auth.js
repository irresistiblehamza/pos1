import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import * as crypto from 'crypto';
const loginBodySchema = z.object({
    email: z.string().email(),
    password: z.string().min(1),
});
const refreshBodySchema = z.object({}).optional();
const loginResponseSchema = z.object({
    user: z.object({
        id: z.string().uuid(),
        email: z.string().email(),
        full_name: z.string(),
        companyId: z.string().uuid(),
        roles: z.array(z.string()),
    }),
    accessToken: z.string(),
});
const refreshResponseSchema = z.object({
    accessToken: z.string(),
});
const logoutResponseSchema = z.object({
    message: z.string(),
});
const meResponseSchema = z.object({
    user: z.object({
        id: z.string().uuid(),
        email: z.string().email(),
        full_name: z.string(),
        companyId: z.string().uuid(),
        roles: z.array(z.string()),
    }),
});
const errorResponseSchema = z.object({ error: z.string(), message: z.string() });
function hashPassword(password) {
    return crypto.createHash('sha256').update(password).digest('hex');
}
function verifyPassword(password, hash) {
    return hashPassword(password) === hash;
}
export async function authRoutes(app) {
    // POST /api/auth/login
    app.post('/auth/login', {
        schema: {
            tags: ['Auth'],
            summary: 'User login',
            body: zodToJsonSchema(loginBodySchema),
            response: {
                200: zodToJsonSchema(loginResponseSchema),
                401: zodToJsonSchema(errorResponseSchema),
            },
        },
    }, async (request, reply) => {
        const { email, password } = request.body;
        // Find user by email
        const user = await app.prisma.user.findUnique({
            where: { email },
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
            return reply.code(401).send({ error: 'Unauthorized', message: 'Invalid credentials' });
        }
        // Verify password
        if (!verifyPassword(password, user.password_hash)) {
            // Log failed login
            await app.prisma.loginHistory.create({
                data: {
                    user_id: user.id,
                    ip_address: request.ip,
                    user_agent: request.headers['user-agent'],
                    success: false,
                    failure_reason: 'Invalid password',
                },
            });
            return reply.code(401).send({ error: 'Unauthorized', message: 'Invalid credentials' });
        }
        const defaultCompany = user.user_companies[0];
        if (!defaultCompany) {
            return reply.code(403).send({ error: 'Forbidden', message: 'No default company assigned' });
        }
        const roles = defaultCompany.roles ? [defaultCompany.roles.name] : [];
        // Generate tokens
        const accessToken = app.generateAccessToken({
            id: user.id,
            email: user.email,
            fullName: user.full_name,
            companyId: defaultCompany.company_id,
            roles,
        });
        const refreshToken = app.generateRefreshToken(user.id, user.email);
        // Set refresh token as HTTP-only cookie
        app.setRefreshTokenCookie(reply, refreshToken);
        // Store session
        const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
        await app.prisma.userSession.create({
            data: {
                user_id: user.id,
                token_hash: tokenHash,
                ip_address: request.ip,
                user_agent: request.headers['user-agent'],
                expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
            },
        });
        // Update last login
        await app.prisma.user.update({
            where: { id: user.id },
            data: { last_login_at: new Date() },
        });
        // Log successful login
        await app.prisma.loginHistory.create({
            data: {
                user_id: user.id,
                ip_address: request.ip,
                user_agent: request.headers['user-agent'],
                success: true,
            },
        });
        return {
            user: {
                id: user.id,
                email: user.email,
                full_name: user.full_name,
                companyId: defaultCompany.company_id,
                roles,
            },
            accessToken,
        };
    });
    // POST /api/auth/refresh
    app.post('/auth/refresh', {
        schema: {
            tags: ['Auth'],
            summary: 'Refresh access token',
            body: zodToJsonSchema(refreshBodySchema),
            response: {
                200: zodToJsonSchema(refreshResponseSchema),
                401: zodToJsonSchema(errorResponseSchema),
            },
        },
        preHandler: [app.verifyRefresh],
    }, async (request, reply) => {
        const user = request.user;
        if (!user) {
            return reply.code(401).send({ error: 'Unauthorized', message: 'Invalid refresh token' });
        }
        // Verify session still exists and is valid
        const refreshToken = request.cookies?.refreshToken;
        if (!refreshToken) {
            return reply.code(401).send({ error: 'Unauthorized', message: 'Refresh token not found' });
        }
        const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
        const session = await app.prisma.userSession.findFirst({
            where: { token_hash: tokenHash },
        });
        if (!session || session.expires_at < new Date()) {
            app.clearRefreshTokenCookie(reply);
            return reply.code(401).send({ error: 'Unauthorized', message: 'Session expired' });
        }
        // Fetch current user with company
        const dbUser = await app.prisma.user.findUnique({
            where: { id: user.id },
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
        if (!dbUser || !dbUser.is_active) {
            app.clearRefreshTokenCookie(reply);
            return reply.code(401).send({ error: 'Unauthorized', message: 'User not found or inactive' });
        }
        const defaultCompany = dbUser.user_companies[0];
        if (!defaultCompany) {
            return reply.code(403).send({ error: 'Forbidden', message: 'No default company assigned' });
        }
        const roles = defaultCompany.roles ? [defaultCompany.roles.name] : [];
        // Generate new access token
        const accessToken = app.generateAccessToken({
            id: dbUser.id,
            email: dbUser.email,
            fullName: dbUser.full_name,
            companyId: defaultCompany.company_id,
            roles,
        });
        return { accessToken };
    });
    // POST /api/auth/logout
    app.post('/auth/logout', {
        schema: {
            tags: ['Auth'],
            summary: 'User logout',
            response: {
                200: zodToJsonSchema(logoutResponseSchema),
                401: zodToJsonSchema(errorResponseSchema),
            },
        },
        preHandler: [app.authenticate],
    }, async (request, reply) => {
        const refreshToken = request.cookies?.refreshToken;
        if (refreshToken) {
            const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
            await app.prisma.userSession.deleteMany({
                where: { token_hash: tokenHash },
            });
        }
        app.clearRefreshTokenCookie(reply);
        return { message: 'Logged out successfully' };
    });
    // GET /api/auth/me
    app.get('/auth/me', {
        schema: {
            tags: ['Auth'],
            summary: 'Get current user profile',
            response: {
                200: zodToJsonSchema(meResponseSchema),
                401: zodToJsonSchema(errorResponseSchema),
            },
        },
        preHandler: [app.authenticate],
    }, async (request, reply) => {
        const user = request.user;
        if (!user) {
            return reply.code(401).send({ error: 'Unauthorized', message: 'Authentication required' });
        }
        return {
            user: {
                id: user.id,
                email: user.email,
                full_name: user.fullName,
                companyId: user.companyId,
                roles: user.roles,
            },
        };
    });
}
//# sourceMappingURL=auth.js.map