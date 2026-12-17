import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { APIError } from 'better-auth/api';
import { PrismaService } from '../prisma.service.js';
import { auth } from '../lib/auth.js';
import { dayBoundsInAppTz, todayYmd } from '../lib/time.js';
import { decimalToNumber } from '../lib/refs.js';
import type { z } from 'zod';
import type {
  driverBookingsQuerySchema,
  driverLoginBodySchema,
  updateDriverProfileSchema,
} from '../common/schemas/http.schemas.js';

@Injectable()
export class DriversService {
  constructor(private readonly prisma: PrismaService) {}

  async resolveDriverId(userId: string): Promise<string> {
    const driver = await this.prisma.driver.findUnique({
      where: { userId },
      select: { id: true, isActive: true },
    });
    if (!driver || !driver.isActive) {
      throw new ForbiddenException('Driver profile not found or inactive.');
    }
    return driver.id;
  }

  async validateLoginEmail(email: string) {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        role: true,
        name: true,
        driver: { select: { id: true, isActive: true } },
      },
    });
    if (!user || user.role !== 'DRIVER' || !user.driver?.isActive) {
      throw new BadRequestException(
        'This email is not eligible for driver login.',
      );
    }
    return {
      eligible: true as const,
      name: user.name,
      driverId: user.driver.id,
    };
  }

  /**
   * Driver App login: email + password only (existing driver accounts).
   */
  async loginWithEmailPassword(
    body: z.infer<typeof driverLoginBodySchema>,
  ) {
    await this.validateLoginEmail(body.email);

    let signIn: { token?: string | null; user?: { id: string; role?: string } };
    try {
      signIn = (await auth.api.signInEmail({
        body: {
          email: body.email,
          password: body.password,
        },
      })) as { token?: string | null; user?: { id: string; role?: string } };
    } catch (err) {
      if (err instanceof APIError) {
        throw new UnauthorizedException('Invalid email or password.');
      }
      throw new UnauthorizedException('Invalid email or password.');
    }

    if (!signIn?.token || !signIn.user?.id) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    const role =
      typeof signIn.user.role === 'string'
        ? signIn.user.role.toUpperCase()
        : '';
    if (role !== 'DRIVER') {
      throw new ForbiddenException(
        'This app is for drivers only. Use a driver account.',
      );
    }

    const driver = await this.getMe(signIn.user.id);
    return {
      token: signIn.token,
      driver,
    };
  }

  async getMe(userId: string) {
    const driver = await this.prisma.driver.findUnique({
      where: { userId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            image: true,
            role: true,
          },
        },
        profile: true,
        payment: true,
        cars: {
          where: { isActive: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!driver) throw new NotFoundException('Driver not found.');
    return driver;
  }

  async updateProfile(
    userId: string,
    body: z.infer<typeof updateDriverProfileSchema>,
  ) {
    const driver = await this.prisma.driver.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!driver) throw new NotFoundException('Driver not found.');

    await this.prisma.$transaction(async (tx) => {
      if (
        body.name !== undefined ||
        body.phone !== undefined ||
        body.image !== undefined
      ) {
        await tx.user.update({
          where: { id: userId },
          data: {
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.phone !== undefined ? { phone: body.phone } : {}),
            ...(body.image !== undefined ? { image: body.image } : {}),
          },
        });
      }

      if (body.status !== undefined) {
        await tx.driver.update({
          where: { id: driver.id },
          data: { status: body.status },
        });
      }

      await tx.driverProfile.upsert({
        where: { driverId: driver.id },
        create: {
          driverId: driver.id,
          displayName: body.displayName,
          bio: body.bio ?? undefined,
          nrc: body.nrc ?? undefined,
          address: body.address ?? undefined,
          city: body.city ?? undefined,
          emergencyPhone: body.emergencyPhone ?? undefined,
        },
        update: {
          ...(body.displayName !== undefined
            ? { displayName: body.displayName }
            : {}),
          ...(body.bio !== undefined ? { bio: body.bio } : {}),
          ...(body.nrc !== undefined ? { nrc: body.nrc } : {}),
          ...(body.address !== undefined ? { address: body.address } : {}),
          ...(body.city !== undefined ? { city: body.city } : {}),
          ...(body.emergencyPhone !== undefined
            ? { emergencyPhone: body.emergencyPhone }
            : {}),
        },
      });

      if (
        body.kpayAccountName !== undefined ||
        body.kpayPhone !== undefined ||
        body.bankName !== undefined ||
        body.bankAccount !== undefined
      ) {
        await tx.driverPayment.upsert({
          where: { driverId: driver.id },
          create: {
            driverId: driver.id,
            kpayAccountName: body.kpayAccountName ?? undefined,
            kpayPhone: body.kpayPhone ?? undefined,
            bankName: body.bankName ?? undefined,
            bankAccount: body.bankAccount ?? undefined,
          },
          update: {
            ...(body.kpayAccountName !== undefined
              ? { kpayAccountName: body.kpayAccountName }
              : {}),
            ...(body.kpayPhone !== undefined
              ? { kpayPhone: body.kpayPhone }
              : {}),
            ...(body.bankName !== undefined ? { bankName: body.bankName } : {}),
            ...(body.bankAccount !== undefined
              ? { bankAccount: body.bankAccount }
              : {}),
          },
        });
      }
    });

    return this.getMe(userId);
  }

  async setKpayQr(userId: string, kpayQrUrl: string) {
    const driverId = await this.resolveDriverId(userId);
    await this.prisma.driverPayment.upsert({
      where: { driverId },
      create: { driverId, kpayQrUrl },
      update: { kpayQrUrl },
    });
    return this.prisma.driverPayment.findUnique({ where: { driverId } });
  }

  async dashboard(userId: string, query: z.infer<typeof driverBookingsQuerySchema>) {
    const driverId = await this.resolveDriverId(userId);
    const date = query.date ?? todayYmd();
    const { start, end } = dayBoundsInAppTz(date);
    const page = query.page;
    const limit = query.limit;

    const where = {
      driverId,
      departureAt: { gte: start, lte: end },
      ...(query.tripStatus ? { status: query.tripStatus } : {}),
    };

    const [total, trips] = await this.prisma.$transaction([
      this.prisma.trip.count({ where }),
      this.prisma.trip.findMany({
        where,
        orderBy: { departureAt: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          route: true,
          car: true,
          seats: { select: { status: true } },
          bookings: {
            where: query.status ? { status: query.status } : undefined,
            include: {
              travellers: true,
              payment: true,
              seats: { select: { seatLabel: true, status: true } },
            },
            orderBy: { createdAt: 'desc' },
          },
        },
      }),
    ]);

    return {
      date,
      page,
      limit,
      total,
      trips: trips.map((trip) => {
        const booked = trip.seats.filter((s) => s.status === 'BOOKED').length;
        const locked = trip.seats.filter((s) => s.status === 'LOCKED').length;
        const reserved = trip.seats.filter((s) => s.status === 'RESERVED').length;
        const capacity = trip.seats.length;
        return {
          id: trip.id,
          status: trip.status,
          departureAt: trip.departureAt,
          arrivalAt: trip.arrivalAt,
          pricePerSeat: decimalToNumber(trip.pricePerSeat),
          from: trip.route.fromCity,
          to: trip.route.toCity,
          car: trip.car
            ? {
                id: trip.car.id,
                plateNumber: trip.car.plateNumber,
                brand: trip.car.brand,
                model: trip.car.model,
                carType: trip.car.carType,
                seatCapacity: trip.car.seatCapacity,
              }
            : null,
          seats: {
            capacity,
            booked,
            locked,
            reserved,
            available: trip.seats.filter((s) => s.status === 'AVAILABLE')
              .length,
          },
          bookings: trip.bookings.map((b) => ({
            id: b.id,
            reference: b.reference,
            status: b.status,
            totalAmount: decimalToNumber(b.totalAmount),
            seatCount: b.seatCount,
            seats: b.seats.map((s) => s.seatLabel),
            travellers: b.travellers,
            paymentStatus: b.payment?.status ?? null,
            paymentMethod: b.payment?.method ?? null,
          })),
        };
      }),
    };
  }
}
