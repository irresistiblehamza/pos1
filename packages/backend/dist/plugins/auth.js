import fp from 'fastify-plugin';
import fastifyJwt from '@fastify/jwt';
import fastifyCookie from '@fastify/cookie';
const ACCESS_TOKEN_SECRET = process.env.ACCESS_TOKEN_SECRET || 'dev-access-secret-change-in-production';
const REFRESH_TOKEN_SECRET = process.env.REFRESH_TOKEN_SECRET || 'dev-refresh-secret-change-in-production';
const ACCESS_TOKEN_EXPIRY = '15m';
const REFRESH_TOKEN_EXPIRY = '7d';
export const authPlugin = fp(async (app) => {
    // Register cookie plugin first
    await app.register(fastifyCookie, {
        secret: process.env.COOKIE_SECRET || 'dev-cookie-secret-change-in-production',
        hook: 'onRequest',
        parseOptions: {},
    });
    // Register JWT plugin
    await app.register(fastifyJwt, {
        secret: {
            private: ACCESS_TOKEN_SECRET,
            public: ACCESS_TOKEN_SECRET,
        },
        sign: {
            expiresIn: ACCESS_TOKEN_EXPIRY,
        },
        verify: {
            algorithms: ['HS256'],
        },
        cookie: {
            cookieName: 'accessToken',
            signed: false,
        },
    });
    // Decorate with authentication helpers
    app.decorate('authenticate', async (request, reply) => {
        try {
            await request.jwtVerify();
            const payload = request.user;
            request.user = payload;
        }
        catch (err) {
            reply.code(401).send({ error: 'Unauthorized', message: 'Invalid or expired access token' });
        }
    });
    app.decorate('verifyRefresh', async (request, reply) => {
        const refreshToken = request.cookies?.refreshToken;
        if (!refreshToken) {
            reply.code(401).send({ error: 'Unauthorized', message: 'Refresh token not found' });
            return;
        }
        try {
            const decoded = app.jwt.verify(refreshToken, {
                secret: REFRESH_TOKEN_SECRET,
            });
            request.user = {
                id: decoded.id,
                email: decoded.email,
                fullName: '',
                companyId: '',
                roles: [],
            };
        }
        catch (err) {
            reply.code(401).send({ error: 'Unauthorized', message: 'Invalid or expired refresh token' });
        }
    });
    // Helper to generate access token
    app.decorate('generateAccessToken', (user) => {
        return app.jwt.sign({
            id: user.id,
            email: user.email,
            fullName: user.fullName,
            companyId: user.companyId,
            roles: user.roles,
        }, { expiresIn: ACCESS_TOKEN_EXPIRY });
    });
    // Helper to generate refresh token
    app.decorate('generateRefreshToken', (userId, email) => {
        return app.jwt.sign({
            id: userId,
            email,
            fullName: '',
            companyId: '',
            roles: [],
        }, { secret: REFRESH_TOKEN_SECRET, expiresIn: REFRESH_TOKEN_EXPIRY });
    });
    // Helper to set refresh token cookie
    app.decorate('setRefreshTokenCookie', (reply, token) => {
        reply.setCookie('refreshToken', token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            path: '/',
            maxAge: 7 * 24 * 60 * 60, // 7 days
        });
    });
    // Helper to clear refresh token cookie
    app.decorate('clearRefreshTokenCookie', (reply) => {
        reply.clearCookie('refreshToken', {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            path: '/',
        });
    });
    app.log.info('Auth plugin initialized with JWT + HTTP-only cookies');
});
//# sourceMappingURL=auth.js.map