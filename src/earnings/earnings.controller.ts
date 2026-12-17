import { Controller, Get, Query } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { dateFilterQuerySchema } from '../common/schemas/http.schemas.js';
import { assertDriverUserId } from '../lib/auth-helpers.js';
import { EarningsService } from './earnings.service.js';
import type { z } from 'zod';

@Controller('drivers/me/earnings')
export class EarningsController {
  constructor(private readonly earnings: EarningsService) {}

  @Get()
  list(
    @Session() session: UserSession | null,
    @Query(new ZodValidationPipe(dateFilterQuerySchema))
    query: z.infer<typeof dateFilterQuerySchema>,
  ) {
    return this.earnings.list(assertDriverUserId(session), query);
  }
}
