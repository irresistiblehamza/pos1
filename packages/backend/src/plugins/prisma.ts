import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config({ path: path.resolve(fileURLToPath(import.meta.url), '../../../../.env') });

declare module 'fastify' {
  interface FastifyInstance {
    prisma: PrismaClient;
  }
}

function createPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL || "postgresql://postgres:000000@localhost:5432/pos_schema_test_20261129?schema=public";

  const pool = new Pool({
    connectionString,
    max: 10,
  });

  const adapter = new PrismaPg(pool);

  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
  });
}

export const prismaPlugin = fp(async (app: FastifyInstance) => {
  const prisma = createPrismaClient();

  app.decorate('prisma', prisma);

  app.addHook('onClose', async () => {
    await prisma.$disconnect();
  });

  app.log.info('Prisma client initialized');
});