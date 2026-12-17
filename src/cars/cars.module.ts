import { Module } from '@nestjs/common';
import { DriversModule } from '../drivers/drivers.module.js';
import { CarsController } from './cars.controller.js';
import { CarsPublicController } from './cars-public.controller.js';
import { CarsService } from './cars.service.js';

@Module({
  imports: [DriversModule],
  controllers: [CarsController, CarsPublicController],
  providers: [CarsService],
  exports: [CarsService],
})
export class CarsModule {}
