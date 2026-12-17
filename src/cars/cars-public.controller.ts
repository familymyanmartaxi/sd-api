import { Controller, Get, Query } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { publicCarListQuerySchema } from '../common/schemas/http.schemas.js';
import { CarsService } from './cars.service.js';
import type { z } from 'zod';

/**
 * Public car picker for the User App trip search form.
 * Returns plate number + driver name (no seat counts).
 */
@Controller('cars')
export class CarsPublicController {
  constructor(private readonly cars: CarsService) {}

  @Get()
  @AllowAnonymous()
  list(
    @Query(new ZodValidationPipe(publicCarListQuerySchema))
    query: z.infer<typeof publicCarListQuerySchema>,
  ) {
    return this.cars.listPublic(query);
  }
}
