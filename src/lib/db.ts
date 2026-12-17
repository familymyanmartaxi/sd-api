import 'dotenv/config';
import { PrismaClient } from '../generated/prisma/client.js';
import { PrismaPg } from '@prisma/adapter-pg';

const databaseUrl = process.env.DATABASE_URL ?? '';

const transactionOptions = { maxWait: 10_000, timeout: 30_000 };

/**
 * Single Prisma client for Better Auth and Nest PrismaService.
 */
export const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
  transactionOptions,
});
