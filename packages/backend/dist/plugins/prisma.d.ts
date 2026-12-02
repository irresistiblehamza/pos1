import { PrismaClient } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
declare module 'fastify' {
    interface FastifyInstance {
        prisma: PrismaClient;
    }
}
export declare const prismaPlugin: (app: FastifyInstance) => Promise<void>;
//# sourceMappingURL=prisma.d.ts.map