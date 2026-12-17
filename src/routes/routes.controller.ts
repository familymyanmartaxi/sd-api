import { Body, Controller, Get, Post } from '@nestjs/common';
import {
  AllowAnonymous,
  Session,
  type UserSession,
} from '@thallesp/nestjs-better-auth';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { createRouteSchema } from '../common/schemas/http.schemas.js';
import { assertAdmin, assertDriverUserId } from '../lib/auth-helpers.js';
import { RoutesService } from './routes.service.js';
import type { z } from 'zod';

@Controller('routes')
export class RoutesController {
  constructor(private readonly routes: RoutesService) {}

  @Get()
  @AllowAnonymous()
  list() {
    return this.routes.list(true);
  }

  @Post()
  create(
    @Session() session: UserSession | null,
    @Body(new ZodValidationPipe(createRouteSchema))
    body: z.infer<typeof createRouteSchema>,
  ) {
    // Drivers and admins can upsert routes used by trips.
    try {
      assertAdmin(session);
    } catch {
      assertDriverUserId(session);
    }
    return this.routes.upsert(body);
  }
}
