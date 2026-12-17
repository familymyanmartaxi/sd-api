import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  createBookingSchema,
  myBookingsQuerySchema,
  uploadPaymentSlipSchema,
  verifyPaymentSchema,
} from '../common/schemas/http.schemas.js';
import {
  assertAdmin,
  assertDriverUserId,
  assertUserUserId,
} from '../lib/auth-helpers.js';
import { ImageService } from '../uploads/image.service.js';
import { BookingsService } from './bookings.service.js';
import type { z } from 'zod';

@Controller()
export class BookingsController {
  constructor(
    private readonly bookings: BookingsService,
    private readonly images: ImageService,
  ) {}

  /** Authenticated riders only — creates booking + travellers and reserves seats. */
  @Post('bookings')
  create(
    @Session() session: UserSession | null,
    @Body(new ZodValidationPipe(createBookingSchema))
    body: z.infer<typeof createBookingSchema>,
  ) {
    return this.bookings.create(assertUserUserId(session), body);
  }

  @Get('bookings/me')
  myBookings(
    @Session() session: UserSession | null,
    @Query(new ZodValidationPipe(myBookingsQuerySchema))
    query: z.infer<typeof myBookingsQuerySchema>,
  ) {
    return this.bookings.myBookings(assertUserUserId(session), query);
  }

  @Get('bookings/:bookingId')
  getOne(
    @Session() session: UserSession | null,
    @Param('bookingId') bookingId: string,
  ) {
    return this.bookings.getSummaryForAccess(
      { userId: assertUserUserId(session) },
      bookingId,
    );
  }

  @Post('bookings/:bookingId/cancel')
  cancel(
    @Session() session: UserSession | null,
    @Param('bookingId') bookingId: string,
    @Body() body: { reason?: string },
  ) {
    return this.bookings.cancel(
      { userId: assertUserUserId(session) },
      bookingId,
      body?.reason,
    );
  }

  @Post('bookings/:bookingId/payment-slip')
  @UseInterceptors(FileInterceptor('file'))
  async uploadSlip(
    @Session() session: UserSession | null,
    @Param('bookingId') bookingId: string,
    @UploadedFile() file: Express.Multer.File,
    @Body(new ZodValidationPipe(uploadPaymentSlipSchema))
    body: z.infer<typeof uploadPaymentSlipSchema>,
  ) {
    if (!file) throw new BadRequestException('Payment slip image is required.');
    const url = await this.images.uploadOptimized(file, { purpose: 'receipt' });
    return this.bookings.uploadSlip(
      { userId: assertUserUserId(session) },
      bookingId,
      url,
      body,
    );
  }

  @Post('drivers/me/bookings/:bookingId/verify-payment')
  driverVerify(
    @Session() session: UserSession | null,
    @Param('bookingId') bookingId: string,
    @Body(new ZodValidationPipe(verifyPaymentSchema))
    body: z.infer<typeof verifyPaymentSchema>,
  ) {
    return this.bookings.verifyPayment(
      { userId: assertDriverUserId(session), asDriver: true },
      bookingId,
      body.approve,
      body.rejectReason,
    );
  }

  @Post('admin/bookings/:bookingId/verify-payment')
  adminVerify(
    @Session() session: UserSession | null,
    @Param('bookingId') bookingId: string,
    @Body(new ZodValidationPipe(verifyPaymentSchema))
    body: z.infer<typeof verifyPaymentSchema>,
  ) {
    return this.bookings.verifyPayment(
      { userId: assertAdmin(session), asAdmin: true },
      bookingId,
      body.approve,
      body.rejectReason,
    );
  }

  @Get('tickets/:ticketRef')
  getTicket(
    @Session() session: UserSession | null,
    @Param('ticketRef') ticketRef: string,
  ) {
    const userId = assertUserUserId(session);
    return this.bookings.getTicket(ticketRef, { userId });
  }
}
