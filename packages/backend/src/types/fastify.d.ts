import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { PrismaClient } from '@prisma/client';
import { JWTPayload } from '@fastify/jwt';

// Extend FastifyInstance with our custom properties
declare module 'fastify' {
  interface FastifyInstance {
    prisma: PrismaClient;
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    verifyRefresh: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    generateAccessToken: (payload: AuthUser) => string;
    generateRefreshToken: (userId: string, email: string) => string;
    setRefreshTokenCookie: (reply: FastifyReply, token: string) => void;
    clearRefreshTokenCookie: (reply: FastifyReply) => void;
  }

  interface FastifyRequest {
    user?: AuthUser;
  }
}

// Extend JWT payload
declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: AuthUser;
    user: AuthUser;
  }
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  companyId: string;
  roles: string[];
}