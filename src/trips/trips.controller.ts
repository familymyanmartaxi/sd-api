import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  AllowAnonymous,
  Session,
  type UserSession,
} from '@thallesp/nestjs-better-auth';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  assignTripCarSchema,
  createTripSchema,
  tripSearchQuerySchema,
  tripsQuerySchema,
  updateTripSeatsSchema,
} from '../common/schemas/http.schemas.js';
import { assertDriverUserId } from '../lib/auth-helpers.js';
import { TripStatus } from '../generated/prisma/client.js';
import { TripsService } from './trips.service.js';
import type { z } from 'zod';

@Controller()
export class TripsController {
  constructor(private readonly trips: TripsService) {}

  @Post('drivers/me/trips')
  create(
    @Session() session: UserSession | null,
    @Body(new ZodValidationPipe(createTripSchema))
    body: z.infer<typeof createTripSchema>,
  ) {
    return this.trips.create(assertDriverUserId(session), body);
  }

  @Get('drivers/me/trips')
  list(
    @Session() session: UserSession | null,
    @Query(new ZodValidationPipe(tripsQuerySchema))
    query: z.infer<typeof tripsQuerySchema>,
  ) {
    return this.trips.listDriverTrips(assertDriverUserId(session), query);
  }

  @Get('drivers/me/trips/:tripId')
  getOne(
    @Session() session: UserSession | null,
    @Param('tripId') tripId: string,
  ) {
    return this.trips.getDriverTrip(assertDriverUserId(session), tripId);
  }

  @Post('drivers/me/trips/:tripId/assign-car')
  assignCar(
    @Session() session: UserSession | null,
    @Param('tripId') tripId: string,
    @Body(new ZodValidationPipe(assignTripCarSchema))
    body: z.infer<typeof assignTripCarSchema>,
  ) {
    return this.trips.assignCar(assertDriverUserId(session), tripId, body);
  }

  @Patch('drivers/me/trips/:tripId/seats')
  updateSeats(
    @Session() session: UserSession | null,
    @Param('tripId') tripId: string,
    @Body(new ZodValidationPipe(updateTripSeatsSchema))
    body: z.infer<typeof updateTripSeatsSchema>,
  ) {
    return this.trips.updateSeatLocks(
      assertDriverUserId(session),
      tripId,
      body,
    );
  }

  @Patch('drivers/me/trips/:tripId/status')
  updateStatus(
    @Session() session: UserSession | null,
    @Param('tripId') tripId: string,
    @Body() body: { status: TripStatus },
  ) {
    return this.trips.updateStatus(
      assertDriverUserId(session),
      tripId,
      body.status,
    );
  }

  @Get('trips/search')
  @AllowAnonymous()
  search(
    @Query(new ZodValidationPipe(tripSearchQuerySchema))
    query: z.infer<typeof tripSearchQuerySchema>,
  ) {
    return this.trips.search(query);
  }

  @Get('trips/:tripId/seats')
  @AllowAnonymous()
  seatMap(@Param('tripId') tripId: string) {
    return this.trips.getSeatMap(tripId);
  }
}
