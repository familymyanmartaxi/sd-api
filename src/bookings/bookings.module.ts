import { Module } from '@nestjs/common';
import { BookingsController } from './bookings.controller.js';
import { BookingsService } from './bookings.service.js';
import { ReservationExpiryService } from './reservation-expiry.service.js';

@Module({
  controllers: [BookingsController],
  providers: [BookingsService, ReservationExpiryService],
  exports: [BookingsService],
})
export class BookingsModule {}
