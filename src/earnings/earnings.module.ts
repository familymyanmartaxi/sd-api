import { Module } from '@nestjs/common';
import { DriversModule } from '../drivers/drivers.module.js';
import { EarningsController } from './earnings.controller.js';
import { EarningsService } from './earnings.service.js';

@Module({
  imports: [DriversModule],
  controllers: [EarningsController],
  providers: [EarningsService],
})
export class EarningsModule {}
