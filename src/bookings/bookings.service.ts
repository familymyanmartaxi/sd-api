import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  BookingStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  SeatStatus,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma.service.js';
import { commissionPercent, reservationMinutes } from '../lib/time.js';
import {
  decimalToNumber,
  generateBookingAccessToken,
  generateBookingReference,
  generateTicketReference,
} from '../lib/refs.js';
import { ImageService } from '../uploads/image.service.js';
import type { z } from 'zod';
import type {
  createBookingSchema,
  myBookingsQuerySchema,
} from '../common/schemas/http.schemas.js';

type BookingAccess = {
  userId?: string | null;
  accessToken?: string | null;
};

@Injectable()
export class BookingsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, body: z.infer<typeof createBookingSchema>) {
    const seatLabels = [...new Set(body.seatLabels)];
    if (seatLabels.length !== body.travellers.length) {
      throw new BadRequestException(
        'Each selected seat must have exactly one traveller.',
      );
    }
    const travellerSeats = body.travellers.map((t) => t.seatLabel);
    for (const label of seatLabels) {
      if (!travellerSeats.includes(label)) {
        throw new BadRequestException(`Missing traveller for seat ${label}.`);
      }
    }
    if (new Set(travellerSeats).size !== travellerSeats.length) {
      throw new BadRequestException('Duplicate traveller seat labels.');
    }

    const trip = await this.prisma.trip.findUnique({
      where: { id: body.tripId },
      include: {
        route: true,
        car: true,
        driver: {
          include: {
            user: { select: { name: true, phone: true, image: true } },
            payment: true,
          },
        },
      },
    });
    if (!trip || !trip.carId) {
      throw new NotFoundException('Trip not found or car not assigned.');
    }
    if (trip.status !== 'ASSIGNED' && trip.status !== 'IN_PROGRESS') {
      throw new BadRequestException('Trip is not open for booking.');
    }

    const now = new Date();
    const reservedUntil = new Date(
      now.getTime() + reservationMinutes() * 60_000,
    );
    const pricePerSeat = decimalToNumber(trip.pricePerSeat);
    const totalAmount = pricePerSeat * seatLabels.length;
    const contactPhone = body.travellers[0]!.phone.trim();
    const accessToken = generateBookingAccessToken();

    const booking = await this.prisma.$transaction(async (tx) => {
      await this.releaseExpiredInTx(tx, trip.id, now);

      const seats = await tx.tripSeat.findMany({
        where: {
          tripId: trip.id,
          seatLabel: { in: seatLabels },
        },
      });
      if (seats.length !== seatLabels.length) {
        throw new BadRequestException('One or more seats are invalid.');
      }
      for (const seat of seats) {
        if (seat.status !== SeatStatus.AVAILABLE) {
          throw new BadRequestException(
            `Seat ${seat.seatLabel} is not available.`,
          );
        }
      }

      let reference = generateBookingReference();
      for (let i = 0; i < 5; i++) {
        const clash = await tx.booking.findUnique({ where: { reference } });
        if (!clash) break;
        reference = generateBookingReference();
      }

      const created = await tx.booking.create({
        data: {
          reference,
          accessToken,
          contactPhone,
          userId,
          tripId: trip.id,
          status: BookingStatus.PENDING_PAYMENT,
          pricePerSeat,
          seatCount: seatLabels.length,
          totalAmount,
          reservedUntil,
          payment: {
            create: {
              method: body.paymentMethod as PaymentMethod,
              amount: totalAmount,
              status: PaymentStatus.PENDING,
            },
          },
        },
      });

      for (const seat of seats) {
        const updated = await tx.tripSeat.updateMany({
          where: {
            id: seat.id,
            status: SeatStatus.AVAILABLE,
          },
          data: {
            status: SeatStatus.RESERVED,
            reservedUntil,
            reservedByBookingId: created.id,
            bookingId: created.id,
          },
        });
        if (updated.count !== 1) {
          throw new BadRequestException(
            `Seat ${seat.seatLabel} was just taken. Please select another seat.`,
          );
        }
      }

      for (const traveller of body.travellers) {
        const seat = seats.find((s) => s.seatLabel === traveller.seatLabel)!;
        await tx.bookingTraveller.create({
          data: {
            bookingId: created.id,
            tripSeatId: seat.id,
            fullName: traveller.fullName,
            phone: traveller.phone,
            nrc: traveller.nrc ?? undefined,
            gender: traveller.gender ?? undefined,
            email: traveller.email ?? undefined,
          },
        });
      }

      return created;
    });

    return this.getSummaryForAccess({ userId }, booking.id);
  }

  async getSummaryForAccess(access: BookingAccess, bookingId: string) {
    const booking = await this.loadBooking(bookingId);
    this.assertCanAccessBooking(booking, access);
    return this.toSummary(booking, { includeAccessToken: false });
  }

  async myBookings(
    userId: string,
    query: z.infer<typeof myBookingsQuerySchema>,
  ) {
    const now = new Date();
    const where: Prisma.BookingWhereInput = { userId };
    if (query.filter === 'UPCOMING') {
      where.status = {
        in: [
          BookingStatus.PENDING_PAYMENT,
          BookingStatus.AWAITING_VERIFICATION,
          BookingStatus.CONFIRMED,
        ],
      };
      where.trip = { departureAt: { gte: now } };
    } else if (query.filter === 'COMPLETED') {
      where.OR = [
        { status: BookingStatus.COMPLETED },
        {
          status: BookingStatus.CONFIRMED,
          trip: { departureAt: { lt: now }, status: 'COMPLETED' },
        },
      ];
    } else if (query.filter === 'CANCELLED') {
      where.status = {
        in: [BookingStatus.CANCELLED, BookingStatus.EXPIRED],
      };
    }

    const [total, items] = await this.prisma.$transaction([
      this.prisma.booking.count({ where }),
      this.prisma.booking.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        include: {
          trip: {
            include: {
              route: true,
              car: true,
              driver: {
                include: {
                  user: { select: { name: true, phone: true, image: true } },
                  payment: true,
                },
              },
            },
          },
          travellers: { include: { tripSeat: true, ticket: true } },
          payment: { include: { slips: { orderBy: { uploadedAt: 'desc' } } } },
          tickets: true,
          seats: true,
        },
      }),
    ]);

    return {
      page: query.page,
      limit: query.limit,
      total,
      items: items.map((b) =>
        this.toSummary(b, { includeAccessToken: false }),
      ),
    };
  }

  async cancel(access: BookingAccess, bookingId: string, reason?: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: { payment: true },
    });
    if (!booking) throw new NotFoundException('Booking not found.');
    this.assertCanAccessBooking(booking, access);

    if (
      booking.status === BookingStatus.CONFIRMED ||
      booking.status === BookingStatus.COMPLETED
    ) {
      throw new BadRequestException(
        'Confirmed bookings cannot be cancelled from the app. Contact support.',
      );
    }
    if (
      booking.status === BookingStatus.CANCELLED ||
      booking.status === BookingStatus.EXPIRED
    ) {
      return this.getSummaryForAccess(access, bookingId);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.booking.update({
        where: { id: bookingId },
        data: {
          status: BookingStatus.CANCELLED,
          cancelledAt: new Date(),
          cancelReason: reason,
          reservedUntil: null,
        },
      });
      await tx.tripSeat.updateMany({
        where: {
          bookingId,
          status: { in: [SeatStatus.RESERVED, SeatStatus.BOOKED] },
        },
        data: {
          status: SeatStatus.AVAILABLE,
          reservedUntil: null,
          reservedByBookingId: null,
          bookingId: null,
        },
      });
      if (booking.payment) {
        await tx.payment.update({
          where: { id: booking.payment.id },
          data: { status: PaymentStatus.FAILED },
        });
      }
    });

    return this.getSummaryForAccess(access, bookingId);
  }

  async uploadSlip(
    access: BookingAccess,
    bookingId: string,
    imageUrl: string,
    opts: { amount?: number; note?: string | null; paymentRef?: string | null },
  ) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: { payment: true },
    });
    if (!booking) throw new NotFoundException('Booking not found.');
    this.assertCanAccessBooking(booking, access);

    if (
      booking.status === BookingStatus.EXPIRED ||
      booking.status === BookingStatus.CANCELLED
    ) {
      throw new BadRequestException(
        'This booking has expired or was cancelled.',
      );
    }
    if (booking.status === BookingStatus.CONFIRMED) {
      throw new BadRequestException('Booking is already paid and confirmed.');
    }
    if (
      booking.reservedUntil &&
      booking.reservedUntil < new Date() &&
      booking.status === BookingStatus.PENDING_PAYMENT
    ) {
      await this.expireBooking(bookingId);
      throw new BadRequestException(
        'Reservation expired. Please create a new booking.',
      );
    }
    if (!booking.payment) {
      throw new BadRequestException('Payment record missing.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.paymentSlip.create({
        data: {
          paymentId: booking.payment!.id,
          imageUrl,
          amount: opts.amount,
          note: opts.note ?? undefined,
        },
      });
      await tx.payment.update({
        where: { id: booking.payment!.id },
        data: {
          status: PaymentStatus.AWAITING_VERIFICATION,
          paymentRef: opts.paymentRef ?? undefined,
        },
      });
      await tx.booking.update({
        where: { id: bookingId },
        data: { status: BookingStatus.AWAITING_VERIFICATION },
      });
    });

    return this.getSummaryForAccess(access, bookingId);
  }

  async verifyPayment(
    actor: { userId: string; asDriver?: boolean; asAdmin?: boolean },
    bookingId: string,
    approve: boolean,
    rejectReason?: string | null,
  ) {
    const booking = await this.loadBooking(bookingId);
    if (!booking.payment) {
      throw new BadRequestException('Payment not found.');
    }

    if (actor.asDriver) {
      const driver = await this.prisma.driver.findUnique({
        where: { userId: actor.userId },
      });
      if (!driver || booking.trip.driverId !== driver.id) {
        throw new ForbiddenException('Not your trip booking.');
      }
    } else if (!actor.asAdmin) {
      throw new ForbiddenException('Not allowed to verify payments.');
    }

    if (booking.payment.status === PaymentStatus.VERIFIED) {
      throw new BadRequestException('Payment already verified.');
    }
    if (booking.status === BookingStatus.EXPIRED) {
      throw new BadRequestException('Cannot verify an expired booking.');
    }
    if (booking.payment.status !== PaymentStatus.AWAITING_VERIFICATION) {
      throw new BadRequestException(
        'Payment is not awaiting verification. Upload a slip first.',
      );
    }
    if (
      booking.reservedUntil &&
      booking.reservedUntil < new Date() &&
      booking.status !== BookingStatus.AWAITING_VERIFICATION
    ) {
      throw new BadRequestException('Reservation expired.');
    }

    if (!approve) {
      await this.prisma.$transaction(async (tx) => {
        await tx.payment.update({
          where: { id: booking.payment!.id },
          data: {
            status: PaymentStatus.REJECTED,
            rejectedAt: new Date(),
            rejectReason: rejectReason ?? 'Rejected',
            verifiedBy: actor.userId,
          },
        });
        await tx.booking.update({
          where: { id: bookingId },
          data: { status: BookingStatus.PENDING_PAYMENT },
        });
      });
      return this.loadBooking(bookingId).then((b) =>
        this.toSummary(b, { includeAccessToken: false }),
      );
    }

    const commission = commissionPercent();
    const gross = decimalToNumber(booking.totalAmount);
    const net = Number(((gross * (100 - commission)) / 100).toFixed(2));

    await this.prisma.$transaction(async (tx) => {
      const pay = await tx.payment.updateMany({
        where: {
          id: booking.payment!.id,
          status: PaymentStatus.AWAITING_VERIFICATION,
        },
        data: {
          status: PaymentStatus.VERIFIED,
          verifiedAt: new Date(),
          verifiedBy: actor.userId,
        },
      });
      if (pay.count !== 1) {
        throw new BadRequestException('Payment already processed.');
      }

      await tx.booking.update({
        where: { id: bookingId },
        data: {
          status: BookingStatus.CONFIRMED,
          confirmedAt: new Date(),
          reservedUntil: null,
        },
      });

      await tx.tripSeat.updateMany({
        where: {
          bookingId,
          status: SeatStatus.RESERVED,
        },
        data: {
          status: SeatStatus.BOOKED,
          reservedUntil: null,
        },
      });

      for (const traveller of booking.travellers) {
        const existing = await tx.eTicket.findUnique({
          where: { travellerId: traveller.id },
        });
        if (existing) continue;
        let ticketRef = generateTicketReference();
        for (let i = 0; i < 5; i++) {
          const clash = await tx.eTicket.findUnique({ where: { ticketRef } });
          if (!clash) break;
          ticketRef = generateTicketReference();
        }
        await tx.eTicket.create({
          data: {
            ticketRef,
            bookingId,
            travellerId: traveller.id,
            qrPayload: ImageService.ticketPayload(
              ticketRef,
              booking.reference,
            ),
          },
        });
      }

      await tx.driverEarning.upsert({
        where: { bookingId },
        create: {
          driverId: booking.trip.driverId,
          tripId: booking.tripId,
          bookingId,
          grossAmount: gross,
          commissionPct: commission,
          netAmount: net,
        },
        update: {},
      });
    });

    return this.loadBooking(bookingId).then((b) =>
      this.toSummary(b, { includeAccessToken: false }),
    );
  }

  async getTicket(ticketRef: string, access: BookingAccess) {
    const ticket = await this.prisma.eTicket.findUnique({
      where: { ticketRef },
      include: {
        traveller: { include: { tripSeat: true } },
        booking: {
          include: {
            trip: {
              include: {
                route: true,
                car: true,
                driver: {
                  include: {
                    user: { select: { name: true, phone: true } },
                  },
                },
              },
            },
            payment: true,
          },
        },
      },
    });
    if (!ticket) throw new NotFoundException('E-ticket not found.');
    this.assertCanAccessBooking(ticket.booking, access);

    return {
      ticketRef: ticket.ticketRef,
      qrPayload: ticket.qrPayload,
      issuedAt: ticket.issuedAt,
      bookingReference: ticket.booking.reference,
      paymentStatus: ticket.booking.payment?.status ?? null,
      from: ticket.booking.trip.route.fromCity,
      to: ticket.booking.trip.route.toCity,
      departureAt: ticket.booking.trip.departureAt,
      arrivalAt: ticket.booking.trip.arrivalAt,
      driverName: ticket.booking.trip.driver.user.name,
      driverPhone: ticket.booking.trip.driver.user.phone,
      plateNumber: ticket.booking.trip.car?.plateNumber ?? null,
      seatLabel: ticket.traveller.tripSeat.seatLabel,
      traveller: {
        fullName: ticket.traveller.fullName,
        phone: ticket.traveller.phone,
        nrc: ticket.traveller.nrc,
        gender: ticket.traveller.gender,
      },
    };
  }

  async releaseExpiredReservations(): Promise<number> {
    const now = new Date();
    const expired = await this.prisma.booking.findMany({
      where: {
        status: {
          in: [
            BookingStatus.PENDING_PAYMENT,
            BookingStatus.AWAITING_VERIFICATION,
          ],
        },
        reservedUntil: { lt: now },
        payment: {
          status: {
            notIn: [PaymentStatus.VERIFIED],
          },
        },
      },
      select: { id: true },
      take: 200,
    });
    for (const b of expired) {
      await this.expireBooking(b.id);
    }
    return expired.length;
  }

  private assertCanAccessBooking(
    booking: { userId: string | null; accessToken: string },
    access: BookingAccess,
  ) {
    if (!access.userId) {
      throw new UnauthorizedException('Authentication required.');
    }
    if (booking.userId && booking.userId === access.userId) {
      return;
    }
    throw new ForbiddenException('Not your booking.');
  }

  private async expireBooking(bookingId: string) {
    await this.prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: { payment: true },
      });
      if (!booking) return;
      if (
        booking.status === BookingStatus.CONFIRMED ||
        booking.status === BookingStatus.COMPLETED ||
        booking.payment?.status === PaymentStatus.VERIFIED
      ) {
        return;
      }
      await tx.booking.update({
        where: { id: bookingId },
        data: {
          status: BookingStatus.EXPIRED,
          cancelledAt: new Date(),
          cancelReason: 'Reservation expired',
          reservedUntil: null,
        },
      });
      await tx.tripSeat.updateMany({
        where: {
          bookingId,
          status: SeatStatus.RESERVED,
        },
        data: {
          status: SeatStatus.AVAILABLE,
          reservedUntil: null,
          reservedByBookingId: null,
          bookingId: null,
        },
      });
      if (
        booking.payment &&
        (booking.payment.status as PaymentStatus) !== PaymentStatus.VERIFIED
      ) {
        await tx.payment.update({
          where: { id: booking.payment.id },
          data: { status: PaymentStatus.FAILED },
        });
      }
    });
  }

  private async releaseExpiredInTx(
    tx: Prisma.TransactionClient,
    tripId: string,
    now: Date,
  ) {
    const expiredSeats = await tx.tripSeat.findMany({
      where: {
        tripId,
        status: SeatStatus.RESERVED,
        reservedUntil: { lt: now },
      },
    });
    for (const seat of expiredSeats) {
      if (seat.bookingId) {
        const booking = await tx.booking.findUnique({
          where: { id: seat.bookingId },
          include: { payment: true },
        });
        if (
          booking &&
          booking.payment?.status !== PaymentStatus.VERIFIED &&
          booking.status !== BookingStatus.CONFIRMED
        ) {
          await tx.booking.update({
            where: { id: booking.id },
            data: {
              status: BookingStatus.EXPIRED,
              cancelledAt: now,
              cancelReason: 'Reservation expired',
              reservedUntil: null,
            },
          });
          if (booking.payment) {
            await tx.payment.update({
              where: { id: booking.payment.id },
              data: { status: PaymentStatus.FAILED },
            });
          }
        }
      }
      await tx.tripSeat.update({
        where: { id: seat.id },
        data: {
          status: SeatStatus.AVAILABLE,
          reservedUntil: null,
          reservedByBookingId: null,
          bookingId: null,
        },
      });
    }
  }

  private async loadBooking(bookingId: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        trip: {
          include: {
            route: true,
            car: true,
            driver: {
              include: {
                user: { select: { name: true, phone: true, image: true } },
                payment: true,
              },
            },
          },
        },
        travellers: { include: { tripSeat: true, ticket: true } },
        payment: { include: { slips: { orderBy: { uploadedAt: 'desc' } } } },
        tickets: true,
        seats: true,
      },
    });
    if (!booking) throw new NotFoundException('Booking not found.');
    return booking;
  }

  private toSummary(
    booking: Awaited<ReturnType<BookingsService['loadBooking']>>,
    opts: { includeAccessToken: boolean },
  ) {
    return {
      id: booking.id,
      reference: booking.reference,
      ...(opts.includeAccessToken
        ? { accessToken: booking.accessToken }
        : {}),
      contactPhone: booking.contactPhone,
      status: booking.status,
      reservedUntil: booking.reservedUntil,
      confirmedAt: booking.confirmedAt,
      from: booking.trip.route.fromCity,
      to: booking.trip.route.toCity,
      departureAt: booking.trip.departureAt,
      arrivalAt: booking.trip.arrivalAt,
      driver: {
        id: booking.trip.driver.id,
        name: booking.trip.driver.user.name,
        phone: booking.trip.driver.user.phone,
        image: booking.trip.driver.user.image,
      },
      car: booking.trip.car
        ? {
            plateNumber: booking.trip.car.plateNumber,
            brand: booking.trip.car.brand,
            model: booking.trip.car.model,
            carType: booking.trip.car.carType,
          }
        : null,
      seats: booking.seats.map((s) => s.seatLabel),
      travellers: booking.travellers.map((t) => ({
        id: t.id,
        fullName: t.fullName,
        phone: t.phone,
        nrc: t.nrc,
        gender: t.gender,
        email: t.email,
        seatLabel: t.tripSeat.seatLabel,
        ticketRef: t.ticket?.ticketRef ?? null,
      })),
      pricePerSeat: decimalToNumber(booking.pricePerSeat),
      seatCount: booking.seatCount,
      totalAmount: decimalToNumber(booking.totalAmount),
      payment: booking.payment
        ? {
            id: booking.payment.id,
            method: booking.payment.method,
            status: booking.payment.status,
            amount: decimalToNumber(booking.payment.amount),
            paymentRef: booking.payment.paymentRef,
            slips: booking.payment.slips.map((s) => ({
              id: s.id,
              imageUrl: s.imageUrl,
              amount: s.amount ? decimalToNumber(s.amount) : null,
              note: s.note,
              uploadedAt: s.uploadedAt,
            })),
          }
        : null,
      paymentInstructions: {
        method: booking.payment?.method ?? 'KPAY',
        amount: decimalToNumber(booking.totalAmount),
        kpayQrUrl: booking.trip.driver.payment?.kpayQrUrl ?? null,
        kpayAccountName:
          booking.trip.driver.payment?.kpayAccountName ?? null,
        kpayPhone: booking.trip.driver.payment?.kpayPhone ?? null,
        message:
          'Transfer the total amount using the driver KPay QR, then upload your payment slip. Booking is confirmed only after verification.',
      },
      tickets: booking.tickets.map((t) => ({
        ticketRef: t.ticketRef,
        travellerId: t.travellerId,
        issuedAt: t.issuedAt,
      })),
    };
  }
}
