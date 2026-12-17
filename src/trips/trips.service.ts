import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, SeatStatus, TripStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma.service.js';
import { DriversService } from '../drivers/drivers.service.js';
import { RoutesService } from '../routes/routes.service.js';
import { dayBoundsInAppTz } from '../lib/time.js';
import { decimalToNumber } from '../lib/refs.js';
import type { z } from 'zod';
import type {
  assignTripCarSchema,
  createTripSchema,
  tripSearchQuerySchema,
  tripsQuerySchema,
  updateTripSeatsSchema,
} from '../common/schemas/http.schemas.js';

@Injectable()
export class TripsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly drivers: DriversService,
    private readonly routes: RoutesService,
  ) {}

  private parseDate(input: string): Date {
    const d = new Date(input);
    if (Number.isNaN(d.getTime())) {
      throw new BadRequestException(`Invalid datetime: ${input}`);
    }
    return d;
  }

  async create(userId: string, body: z.infer<typeof createTripSchema>) {
    const driverId = await this.drivers.resolveDriverId(userId);

    let routeId = body.routeId;
    if (!routeId) {
      if (!body.fromCity || !body.toCity) {
        throw new BadRequestException(
          'Provide routeId or both fromCity and toCity.',
        );
      }
      const route = await this.routes.findOrCreate(body.fromCity, body.toCity);
      routeId = route.id;
    } else {
      const route = await this.prisma.route.findUnique({
        where: { id: routeId },
      });
      if (!route?.isActive) throw new NotFoundException('Route not found.');
    }

    let carId: string | undefined = body.carId;
    if (carId) {
      const car = await this.prisma.car.findFirst({
        where: { id: carId, driverId, isActive: true },
        include: { seats: { where: { isActive: true } } },
      });
      if (!car) throw new NotFoundException('Car not found for this driver.');
      if (car.seats.length === 0) {
        throw new BadRequestException('Car has no configured seats.');
      }
    }

    const departureAt = this.parseDate(body.departureAt);
    const arrivalAt = body.arrivalAt ? this.parseDate(body.arrivalAt) : null;

    return this.prisma.$transaction(async (tx) => {
      const trip = await tx.trip.create({
        data: {
          driverId,
          routeId: routeId!,
          carId: carId ?? null,
          departureAt,
          arrivalAt,
          pricePerSeat: body.pricePerSeat,
          notes: body.notes ?? undefined,
          status: carId ? TripStatus.ASSIGNED : TripStatus.PENDING,
        },
      });

      if (carId) {
        const carSeats = await tx.carSeat.findMany({
          where: { carId, isActive: true },
        });
        await tx.tripSeat.createMany({
          data: carSeats.map((s) => ({
            tripId: trip.id,
            carSeatId: s.id,
            seatLabel: s.seatLabel,
            status: SeatStatus.AVAILABLE,
          })),
        });
      }

      return tx.trip.findUniqueOrThrow({
        where: { id: trip.id },
        include: {
          route: true,
          car: true,
          seats: true,
          driver: {
            include: {
              user: { select: { name: true, image: true } },
            },
          },
        },
      });
    });
  }

  async assignCar(
    userId: string,
    tripId: string,
    body: z.infer<typeof assignTripCarSchema>,
  ) {
    const driverId = await this.drivers.resolveDriverId(userId);
    const trip = await this.prisma.trip.findFirst({
      where: { id: tripId, driverId },
      include: { seats: true },
    });
    if (!trip) throw new NotFoundException('Trip not found.');
    if (trip.status === 'COMPLETED' || trip.status === 'CANCELLED') {
      throw new BadRequestException('Cannot modify a finished trip.');
    }

    const car = await this.prisma.car.findFirst({
      where: { id: body.carId, driverId, isActive: true },
      include: { seats: { where: { isActive: true } } },
    });
    if (!car) throw new NotFoundException('Car not found.');
    if (car.seats.length === 0) {
      throw new BadRequestException('Car has no configured seats.');
    }

    const lockedSet = new Set(body.lockedSeatLabels);
    for (const label of lockedSet) {
      if (!car.seats.some((s) => s.seatLabel === label)) {
        throw new BadRequestException(`Unknown seat label: ${label}`);
      }
    }

    const bookedLabels = new Set(
      trip.seats
        .filter((s) => s.status === 'BOOKED' || s.status === 'RESERVED')
        .map((s) => s.seatLabel),
    );

    // Re-assigning to a different car is only allowed when no seats are taken.
    if (trip.carId && trip.carId !== car.id && bookedLabels.size > 0) {
      throw new BadRequestException(
        'Cannot change car while seats are reserved or booked.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      if (!trip.carId || trip.carId !== car.id) {
        await tx.tripSeat.deleteMany({ where: { tripId } });
        await tx.tripSeat.createMany({
          data: car.seats.map((s) => ({
            tripId,
            carSeatId: s.id,
            seatLabel: s.seatLabel,
            status: lockedSet.has(s.seatLabel)
              ? SeatStatus.LOCKED
              : SeatStatus.AVAILABLE,
          })),
        });
      } else {
        const seats = await tx.tripSeat.findMany({ where: { tripId } });
        for (const seat of seats) {
          if (seat.status === 'BOOKED' || seat.status === 'RESERVED') continue;
          const next = lockedSet.has(seat.seatLabel)
            ? SeatStatus.LOCKED
            : SeatStatus.AVAILABLE;
          if (seat.status !== next) {
            await tx.tripSeat.update({
              where: { id: seat.id },
              data: { status: next },
            });
          }
        }
      }

      return tx.trip.update({
        where: { id: tripId },
        data: {
          carId: car.id,
          status:
            trip.status === 'PENDING' ? TripStatus.ASSIGNED : trip.status,
        },
        include: {
          route: true,
          car: true,
          seats: { orderBy: [{ seatLabel: 'asc' }] },
        },
      });
    });
  }

  async updateSeatLocks(
    userId: string,
    tripId: string,
    body: z.infer<typeof updateTripSeatsSchema>,
  ) {
    const driverId = await this.drivers.resolveDriverId(userId);
    const trip = await this.prisma.trip.findFirst({
      where: { id: tripId, driverId },
      select: { carId: true },
    });
    if (!trip) throw new NotFoundException('Trip not found.');
    if (!trip.carId) {
      throw new BadRequestException(
        'Assign a car before locking seats on this trip.',
      );
    }
    return this.assignCar(userId, tripId, {
      carId: trip.carId,
      lockedSeatLabels: body.lockedSeatLabels,
    });
  }

  async listDriverTrips(
    userId: string,
    query: z.infer<typeof tripsQuerySchema>,
  ) {
    const driverId = await this.drivers.resolveDriverId(userId);
    const where: Prisma.TripWhereInput = { driverId };
    if (query.status) where.status = query.status;
    if (query.date) {
      const { start, end } = dayBoundsInAppTz(query.date);
      where.departureAt = { gte: start, lte: end };
    } else if (query.fromDate || query.toDate) {
      where.departureAt = {};
      if (query.fromDate) {
        where.departureAt.gte = dayBoundsInAppTz(query.fromDate).start;
      }
      if (query.toDate) {
        where.departureAt.lte = dayBoundsInAppTz(query.toDate).end;
      }
    }

    const page = query.page;
    const limit = query.limit;
    const [total, trips] = await this.prisma.$transaction([
      this.prisma.trip.count({ where }),
      this.prisma.trip.findMany({
        where,
        orderBy: { departureAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          route: true,
          car: true,
          seats: { select: { status: true, seatLabel: true } },
        },
      }),
    ]);

    return {
      page,
      limit,
      total,
      items: trips.map((t) => ({
        id: t.id,
        status: t.status,
        departureAt: t.departureAt,
        arrivalAt: t.arrivalAt,
        from: t.route.fromCity,
        to: t.route.toCity,
        pricePerSeat: decimalToNumber(t.pricePerSeat),
        car: t.car
          ? {
              plateNumber: t.car.plateNumber,
              brand: t.car.brand,
              model: t.car.model,
              carType: t.car.carType,
            }
          : null,
        bookedSeats: t.seats
          .filter((s) => s.status === 'BOOKED')
          .map((s) => s.seatLabel),
        lockedSeats: t.seats
          .filter((s) => s.status === 'LOCKED')
          .map((s) => s.seatLabel),
        seatSummary: {
          capacity: t.seats.length,
          booked: t.seats.filter((s) => s.status === 'BOOKED').length,
          locked: t.seats.filter((s) => s.status === 'LOCKED').length,
        },
      })),
    };
  }

  async getDriverTrip(userId: string, tripId: string) {
    const driverId = await this.drivers.resolveDriverId(userId);
    const trip = await this.prisma.trip.findFirst({
      where: { id: tripId, driverId },
      include: {
        route: true,
        car: { include: { seats: true } },
        seats: { orderBy: { seatLabel: 'asc' } },
        bookings: {
          include: {
            travellers: true,
            payment: true,
          },
        },
      },
    });
    if (!trip) throw new NotFoundException('Trip not found.');
    return trip;
  }

  async search(query: z.infer<typeof tripSearchQuerySchema>) {
    const { start, end } = dayBoundsInAppTz(query.departureDate);
    const where: Prisma.TripWhereInput = {
      status: { in: [TripStatus.ASSIGNED, TripStatus.IN_PROGRESS] },
      departureAt: { gte: start, lte: end },
      carId: { not: null },
      route: {
        fromCity: { equals: query.from.trim(), mode: 'insensitive' },
        toCity: { equals: query.to.trim(), mode: 'insensitive' },
        isActive: true,
      },
      driver: { isActive: true },
    };

    if (query.carId) {
      where.carId = query.carId;
    }

    const carFilters: Prisma.CarWhereInput = {};
    if (query.plateNumber?.trim()) {
      carFilters.plateNumber = {
        contains: query.plateNumber.trim(),
        mode: 'insensitive',
      };
    }
    if (query.car?.trim()) {
      const carTerm = query.car.trim();
      carFilters.OR = [
        { brand: { contains: carTerm, mode: 'insensitive' } },
        { model: { contains: carTerm, mode: 'insensitive' } },
        { carType: { contains: carTerm, mode: 'insensitive' } },
      ];
    }
    if (Object.keys(carFilters).length > 0) {
      where.car = carFilters;
    }

    const driverFilters: Prisma.DriverWhereInput = { isActive: true };
    if (query.driverId?.trim()) {
      driverFilters.id = query.driverId.trim();
    }
    if (query.driverName?.trim()) {
      driverFilters.user = {
        name: {
          contains: query.driverName.trim(),
          mode: 'insensitive',
        },
      };
    }
    where.driver = driverFilters;

    const trips = await this.prisma.trip.findMany({
      where,
      orderBy: { departureAt: 'asc' },
      include: {
        route: true,
        car: true,
        driver: {
          include: {
            user: { select: { name: true, image: true } },
          },
        },
      },
    });

    // Intentionally omit available seat counts from search results.
    return trips.map((t) => ({
      id: t.id,
      from: t.route.fromCity,
      to: t.route.toCity,
      departureAt: t.departureAt,
      arrivalAt: t.arrivalAt,
      pricePerSeat: decimalToNumber(t.pricePerSeat),
      car: {
        id: t.car!.id,
        plateNumber: t.car!.plateNumber,
        brand: t.car!.brand,
        model: t.car!.model,
        carType: t.car!.carType,
      },
      driver: {
        id: t.driver.id,
        name: t.driver.user.name,
        image: t.driver.user.image,
        rating: decimalToNumber(t.driver.rating),
        totalTrips: t.driver.totalTrips,
      },
      select: { tripId: t.id, action: 'SELECT' as const },
    }));
  }

  async getSeatMap(tripId: string) {
    const trip = await this.prisma.trip.findUnique({
      where: { id: tripId },
      include: {
        route: true,
        car: true,
        driver: {
          include: { user: { select: { name: true, image: true } } },
        },
        seats: {
          orderBy: { seatLabel: 'asc' },
          include: { carSeat: true },
        },
      },
    });
    if (!trip || !trip.carId) {
      throw new NotFoundException('Trip not found or car not assigned.');
    }

    // Hide reservation details from users — RESERVED appears as Booked.
    return {
      tripId: trip.id,
      from: trip.route.fromCity,
      to: trip.route.toCity,
      departureAt: trip.departureAt,
      arrivalAt: trip.arrivalAt,
      pricePerSeat: decimalToNumber(trip.pricePerSeat),
      car: {
        id: trip.car!.id,
        plateNumber: trip.car!.plateNumber,
        brand: trip.car!.brand,
        model: trip.car!.model,
        carType: trip.car!.carType,
        layoutRows: trip.car!.layoutRows,
        layoutCols: trip.car!.layoutCols,
      },
      driver: {
        id: trip.driver.id,
        name: trip.driver.user.name,
        image: trip.driver.user.image,
        rating: decimalToNumber(trip.driver.rating),
        totalTrips: trip.driver.totalTrips,
      },
      seats: trip.seats.map((s) => ({
        id: s.id,
        seatLabel: s.seatLabel,
        row: s.carSeat.row,
        col: s.carSeat.col,
        status:
          s.status === 'RESERVED'
            ? 'BOOKED'
            : s.status === 'AVAILABLE'
              ? 'AVAILABLE'
              : s.status === 'LOCKED'
                ? 'LOCKED'
                : 'BOOKED',
      })),
    };
  }

  async updateStatus(
    userId: string,
    tripId: string,
    status: TripStatus,
  ) {
    const driverId = await this.drivers.resolveDriverId(userId);
    const trip = await this.prisma.trip.findFirst({
      where: { id: tripId, driverId },
    });
    if (!trip) throw new NotFoundException('Trip not found.');

    const allowed: Record<string, TripStatus[]> = {
      PENDING: [TripStatus.ASSIGNED, TripStatus.CANCELLED],
      ASSIGNED: [
        TripStatus.IN_PROGRESS,
        TripStatus.COMPLETED,
        TripStatus.CANCELLED,
      ],
      IN_PROGRESS: [TripStatus.COMPLETED, TripStatus.CANCELLED],
      COMPLETED: [],
      CANCELLED: [],
    };
    if (!allowed[trip.status]?.includes(status)) {
      throw new BadRequestException(
        `Cannot transition trip from ${trip.status} to ${status}.`,
      );
    }

    return this.prisma.trip.update({
      where: { id: tripId },
      data: { status },
      include: { route: true, car: true },
    });
  }
}
