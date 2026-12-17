import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, TripStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma.service.js';
import { DriversService } from '../drivers/drivers.service.js';
import { dayBoundsInAppTz } from '../lib/time.js';
import type { z } from 'zod';
import type {
  createCarSchema,
  publicCarListQuerySchema,
  updateCarSchema,
} from '../common/schemas/http.schemas.js';

const COL_LABELS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

@Injectable()
export class CarsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly drivers: DriversService,
  ) {}

  private buildDefaultSeats(rows: number, cols: number, capacity: number) {
    const seats: { seatLabel: string; row: number; col: number }[] = [];
    for (let r = 1; r <= rows; r++) {
      for (let c = 1; c <= cols; c++) {
        if (seats.length >= capacity) break;
        const colLabel = COL_LABELS[c - 1] ?? String(c);
        seats.push({ seatLabel: `${colLabel}${r}`, row: r, col: c });
      }
    }
    if (seats.length < capacity) {
      throw new BadRequestException(
        `layoutRows×layoutCols (${rows}×${cols}) cannot fit seatCapacity ${capacity}.`,
      );
    }
    return seats;
  }

  /**
   * Public car list for User App trip search picker.
   * Returns plateNumber + driverName (no seat availability counts).
   */
  async listPublic(query: z.infer<typeof publicCarListQuerySchema>) {
    const where: Prisma.CarWhereInput = {
      isActive: true,
      driver: { isActive: true },
    };

    if (query.plateNumber?.trim()) {
      where.plateNumber = {
        contains: query.plateNumber.trim(),
        mode: 'insensitive',
      };
    }

    if (query.driverName?.trim()) {
      where.driver = {
        isActive: true,
        user: {
          name: {
            contains: query.driverName.trim(),
            mode: 'insensitive',
          },
        },
      };
    }

    const hasRouteFilter = Boolean(
      query.from?.trim() && query.to?.trim() && query.departureDate,
    );
    if (hasRouteFilter) {
      const { start, end } = dayBoundsInAppTz(query.departureDate!);
      where.trips = {
        some: {
          status: { in: [TripStatus.ASSIGNED, TripStatus.IN_PROGRESS] },
          departureAt: { gte: start, lte: end },
          route: {
            fromCity: {
              equals: query.from!.trim(),
              mode: 'insensitive',
            },
            toCity: {
              equals: query.to!.trim(),
              mode: 'insensitive',
            },
            isActive: true,
          },
        },
      };
    } else {
      // Default: only cars that currently have at least one bookable trip.
      where.trips = {
        some: {
          status: { in: [TripStatus.ASSIGNED, TripStatus.IN_PROGRESS] },
          departureAt: { gte: new Date() },
        },
      };
    }

    const page = query.page;
    const limit = query.limit;
    const [total, cars] = await this.prisma.$transaction([
      this.prisma.car.count({ where }),
      this.prisma.car.findMany({
        where,
        orderBy: [{ plateNumber: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          plateNumber: true,
          brand: true,
          model: true,
          carType: true,
          driverId: true,
          driver: {
            select: {
              id: true,
              user: { select: { name: true } },
            },
          },
        },
      }),
    ]);

    return {
      page,
      limit,
      total,
      items: cars.map((car) => ({
        carId: car.id,
        plateNumber: car.plateNumber,
        driverId: car.driver.id,
        driverName: car.driver.user.name,
        brand: car.brand,
        model: car.model,
        carType: car.carType,
        /** Convenience label for UI dropdowns: "YGN-1234 · Aung Ko Ko" */
        label: `${car.plateNumber} · ${car.driver.user.name}`,
      })),
    };
  }

  async list(userId: string) {
    const driverId = await this.drivers.resolveDriverId(userId);
    return this.prisma.car.findMany({
      where: { driverId },
      include: {
        seats: { orderBy: [{ row: 'asc' }, { col: 'asc' }] },
        _count: { select: { trips: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async getOwned(userId: string, carId: string) {
    const driverId = await this.drivers.resolveDriverId(userId);
    const car = await this.prisma.car.findFirst({
      where: { id: carId, driverId },
      include: {
        seats: { orderBy: [{ row: 'asc' }, { col: 'asc' }] },
      },
    });
    if (!car) throw new NotFoundException('Car not found.');
    return car;
  }

  async create(userId: string, body: z.infer<typeof createCarSchema>) {
    const driverId = await this.drivers.resolveDriverId(userId);
    const existing = await this.prisma.car.findUnique({
      where: {
        driverId_plateNumber: {
          driverId,
          plateNumber: body.plateNumber,
        },
      },
    });
    if (existing) {
      throw new BadRequestException('A car with this plate number already exists.');
    }

    const seatDefs =
      body.seats && body.seats.length > 0
        ? body.seats
        : this.buildDefaultSeats(
            body.layoutRows,
            body.layoutCols,
            body.seatCapacity,
          );

    if (seatDefs.length !== body.seatCapacity) {
      throw new BadRequestException(
        `seats length (${seatDefs.length}) must equal seatCapacity (${body.seatCapacity}).`,
      );
    }

    return this.prisma.car.create({
      data: {
        driverId,
        plateNumber: body.plateNumber,
        brand: body.brand,
        model: body.model,
        carType: body.carType,
        color: body.color,
        seatCapacity: body.seatCapacity,
        layoutRows: body.layoutRows,
        layoutCols: body.layoutCols,
        imageUrl: body.imageUrl ?? undefined,
        seats: {
          create: seatDefs.map((s) => ({
            seatLabel: s.seatLabel,
            row: s.row,
            col: s.col,
          })),
        },
      },
      include: {
        seats: { orderBy: [{ row: 'asc' }, { col: 'asc' }] },
      },
    });
  }

  async update(
    userId: string,
    carId: string,
    body: z.infer<typeof updateCarSchema>,
  ) {
    await this.getOwned(userId, carId);
    return this.prisma.car.update({
      where: { id: carId },
      data: {
        ...(body.plateNumber !== undefined
          ? { plateNumber: body.plateNumber }
          : {}),
        ...(body.brand !== undefined ? { brand: body.brand } : {}),
        ...(body.model !== undefined ? { model: body.model } : {}),
        ...(body.carType !== undefined ? { carType: body.carType } : {}),
        ...(body.color !== undefined ? { color: body.color } : {}),
        ...(body.seatCapacity !== undefined
          ? { seatCapacity: body.seatCapacity }
          : {}),
        ...(body.layoutRows !== undefined
          ? { layoutRows: body.layoutRows }
          : {}),
        ...(body.layoutCols !== undefined
          ? { layoutCols: body.layoutCols }
          : {}),
        ...(body.imageUrl !== undefined ? { imageUrl: body.imageUrl } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
      },
      include: {
        seats: { orderBy: [{ row: 'asc' }, { col: 'asc' }] },
      },
    });
  }
}
