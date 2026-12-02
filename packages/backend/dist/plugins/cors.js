import fp from 'fastify-plugin';
import cors from '@fastify/cors';
export const corsPlugin = fp(async (app) => {
    await app.register(cors, {
        origin: ['http://localhost:5173'],
        credentials: true,
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization'],
    });
    app.log.info('CORS configured for localhost:5173 with credentials');
});
//# sourceMappingURL=cors.js.map