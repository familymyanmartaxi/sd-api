import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import { auth } from './lib/auth.js';
import { PrismaModule } from './prisma.module.js';
import { HealthController } from './health/health.controller.js';
import { UploadsModule } from './uploads/uploads.module.js';
import { UsersModule } from './users/users.module.js';
import { DriversModule } from './drivers/drivers.module.js';
import { CarsModule } from './cars/cars.module.js';
import { RoutesModule } from './routes/routes.module.js';
import { TripsModule } from './trips/trips.module.js';
import { BookingsModule } from './bookings/bookings.module.js';
import { EarningsModule } from './earnings/earnings.module.js';

const enableInProcessCron = process.env.ENABLE_IN_PROCESS_CRON !== 'false';

@Module({
  imports: [
    ConfigModule.forRoot(),
    PrismaModule,
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 300 }],
    }),
    ...(enableInProcessCron ? [ScheduleModule.forRoot()] : []),
    AuthModule.forRoot({ auth }),
    UploadsModule,
    UsersModule,
    DriversModule,
    CarsModule,
    RoutesModule,
    TripsModule,
    BookingsModule,
    EarningsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
