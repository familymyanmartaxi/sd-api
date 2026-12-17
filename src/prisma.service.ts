import { Injectable } from '@nestjs/common';
import { prisma } from './lib/db.js';
import type { PrismaClient } from './generated/prisma/client.js';

// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging, @typescript-eslint/no-empty-object-type
export interface PrismaService extends PrismaClient {}

@Injectable()
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
export class PrismaService {
  constructor() {
    return prisma as unknown as PrismaService;
  }
}
