import { Module } from '@nestjs/common';
import { DriversModule } from '../drivers/drivers.module.js';
import { RoutesModule } from '../routes/routes.module.js';
import { TripsController } from './trips.controller.js';
import { TripsService } from './trips.service.js';

@Module({
  imports: [DriversModule, RoutesModule],
  controllers: [TripsController],
  providers: [TripsService],
  exports: [TripsService],
})
export class TripsModule {}
