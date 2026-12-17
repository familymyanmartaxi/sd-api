import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';
import type { z } from 'zod';
import type { createRouteSchema } from '../common/schemas/http.schemas.js';

@Injectable()
export class RoutesService {
  constructor(private readonly prisma: PrismaService) {}

  list(activeOnly = true) {
    return this.prisma.route.findMany({
      where: activeOnly ? { isActive: true } : undefined,
      orderBy: [{ fromCity: 'asc' }, { toCity: 'asc' }],
    });
  }

  async upsert(body: z.infer<typeof createRouteSchema>) {
    return this.prisma.route.upsert({
      where: {
        fromCity_toCity: {
          fromCity: body.fromCity,
          toCity: body.toCity,
        },
      },
      create: {
        fromCity: body.fromCity,
        toCity: body.toCity,
        distanceKm: body.distanceKm,
        durationMins: body.durationMins,
      },
      update: {
        distanceKm: body.distanceKm,
        durationMins: body.durationMins,
        isActive: true,
      },
    });
  }

  async findOrCreate(fromCity: string, toCity: string) {
    return this.prisma.route.upsert({
      where: { fromCity_toCity: { fromCity, toCity } },
      create: { fromCity, toCity },
      update: {},
    });
  }
}
