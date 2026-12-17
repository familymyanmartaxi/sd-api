import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma.service.js';
import { DriversService } from '../drivers/drivers.service.js';
import { dayBoundsInAppTz } from '../lib/time.js';
import { decimalToNumber } from '../lib/refs.js';
import type { z } from 'zod';
import type { dateFilterQuerySchema } from '../common/schemas/http.schemas.js';

@Injectable()
export class EarningsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly drivers: DriversService,
  ) {}

  async list(userId: string, query: z.infer<typeof dateFilterQuerySchema>) {
    const driverId = await this.drivers.resolveDriverId(userId);
    const where: Prisma.DriverEarningWhereInput = { driverId };

    if (query.date) {
      const { start, end } = dayBoundsInAppTz(query.date);
      where.earnedAt = { gte: start, lte: end };
    } else if (query.fromDate || query.toDate) {
      where.earnedAt = {};
      if (query.fromDate) {
        where.earnedAt.gte = dayBoundsInAppTz(query.fromDate).start;
      }
      if (query.toDate) {
        where.earnedAt.lte = dayBoundsInAppTz(query.toDate).end;
      }
    }

    const [total, items, aggregates] = await this.prisma.$transaction([
      this.prisma.driverEarning.count({ where }),
      this.prisma.driverEarning.findMany({
        where,
        orderBy: { earnedAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        include: {
          booking: {
            include: {
              payment: true,
              seats: true,
              travellers: true,
            },
          },
          trip: {
            include: {
              route: true,
              car: true,
            },
          },
        },
      }),
      this.prisma.driverEarning.aggregate({
        where,
        _sum: { netAmount: true, grossAmount: true },
      }),
    ]);

    return {
      page: query.page,
      limit: query.limit,
      total,
      totalNet: decimalToNumber(aggregates._sum.netAmount),
      totalGross: decimalToNumber(aggregates._sum.grossAmount),
      items: items.map((e) => ({
        id: e.id,
        earnedAt: e.earnedAt,
        grossAmount: decimalToNumber(e.grossAmount),
        commissionPct: decimalToNumber(e.commissionPct),
        netAmount: decimalToNumber(e.netAmount),
        booking: {
          id: e.booking.id,
          reference: e.booking.reference,
          status: e.booking.status,
          paymentStatus: e.booking.payment?.status ?? null,
          seats: e.booking.seats.map((s) => s.seatLabel),
          travellers: e.booking.travellers.map((t) => ({
            fullName: t.fullName,
            phone: t.phone,
          })),
        },
        trip: {
          id: e.trip.id,
          from: e.trip.route.fromCity,
          to: e.trip.route.toCity,
          departureAt: e.trip.departureAt,
          plateNumber: e.trip.car?.plateNumber ?? null,
          status: e.trip.status,
        },
      })),
    };
  }
}
