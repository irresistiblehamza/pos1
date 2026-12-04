import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { prismaPlugin } from './plugins/prisma.js';
import { authPlugin } from './plugins/auth.js';
import { healthRoutes } from './routes/health.js';
import { authRoutes } from './routes/auth.js';
import { itemsRoutes } from './routes/items.js';
import { partiesRoutes } from './routes/parties.js';
import { warehousesRoutes } from './routes/warehouses.js';
import { stockRoutes } from './routes/stock.js';
import { vouchersRoutes } from './routes/vouchers.js';
import { syncRoutes } from './routes/sync.js';
import { usersRoutes } from './routes/users.js';
import { companySettingsRoutes } from './routes/company-settings.js';
import { partyGroupRoutes } from './routes/party-groups.js';

const app = Fastify({ logger: true });

// Register plugins
await app.register(cors, { origin: 'http://localhost:5173', credentials: true });
await app.register(prismaPlugin);
await app.register(authPlugin);

// Register routes with /api prefix
await app.register(async (api) => {
  await api.register(healthRoutes);
  await api.register(authRoutes);
  await api.register(itemsRoutes);
  await api.register(partiesRoutes);
  await api.register(warehousesRoutes);
  await api.register(stockRoutes);
  await api.register(vouchersRoutes);
  await api.register(syncRoutes);
  await api.register(usersRoutes);
await api.register(companySettingsRoutes);
await api.register(partyGroupRoutes);
}, { prefix: '/api' });

// Global Error Handler
app.setErrorHandler((error: unknown, request, reply) => {
  app.log.error(error);

  if (error instanceof Error && 'validation' in error) {
    return reply.code(400).send({
      error: 'Bad Request',
      message: error.message,
      issues: (error as { validation: unknown }).validation,
    });
  }

  // Prisma unique constraint error
  if (error instanceof Error && 'code' in error && (error as { code: string }).code === 'P2002') {
    return reply.code(409).send({ error: 'Conflict', message: 'Resource already exists' });
  }

  // Prisma record not found
  if (error instanceof Error && 'code' in error && (error as { code: string }).code === 'P2025') {
    return reply.code(404).send({ error: 'Not Found', message: 'Resource not found' });
  }

  reply.code(500).send({ error: 'Internal Server Error', message: 'Something went wrong' });
});

const port = Number(process.env.PORT) || 3000;
await app.listen({ port, host: '0.0.0.0' });

console.log(`Server listening on port ${port}`);
