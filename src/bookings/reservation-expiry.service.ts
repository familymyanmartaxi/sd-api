import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { BookingsService } from './bookings.service.js';

@Injectable()
export class ReservationExpiryService {
  private readonly logger = new Logger(ReservationExpiryService.name);

  constructor(private readonly bookings: BookingsService) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async handleExpiry() {
    try {
      const count = await this.bookings.releaseExpiredReservations();
      if (count > 0) {
        this.logger.log(`Released ${count} expired booking reservation(s).`);
      }
    } catch (err) {
      this.logger.warn(`Reservation expiry job failed: ${String(err)}`);
    }
  }
}
