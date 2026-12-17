import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  AllowAnonymous,
  Session,
  type UserSession,
} from '@thallesp/nestjs-better-auth';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  driverBookingsQuerySchema,
  driverLoginBodySchema,
  emailBodySchema,
  updateDriverProfileSchema,
} from '../common/schemas/http.schemas.js';
import { assertDriverUserId } from '../lib/auth-helpers.js';
import { ImageService } from '../uploads/image.service.js';
import { DriversService } from './drivers.service.js';
import type { z } from 'zod';

@Controller()
export class DriversController {
  constructor(
    private readonly drivers: DriversService,
    private readonly images: ImageService,
  ) {}

  @Post('driver/validate-login')
  @AllowAnonymous()
  validateLogin(
    @Body(new ZodValidationPipe(emailBodySchema)) body: { email: string },
  ) {
    return this.drivers.validateLoginEmail(body.email);
  }

  /**
   * Driver App: email + password login for existing driver accounts.
   * Returns `{ token, driver }` — send `Authorization: Bearer <token>` on later calls.
   */
  @Post('driver/login')
  @AllowAnonymous()
  login(
    @Body(new ZodValidationPipe(driverLoginBodySchema))
    body: z.infer<typeof driverLoginBodySchema>,
  ) {
    return this.drivers.loginWithEmailPassword(body);
  }

  @Post('driver/register')
  @AllowAnonymous()
  registerDisabled() {
    throw new BadRequestException(
      'Driver registration is temporarily disabled. Contact support.',
    );
  }

  @Get('drivers/me')
  getMe(@Session() session: UserSession | null) {
    const userId = assertDriverUserId(session);
    return this.drivers.getMe(userId);
  }

  @Patch('drivers/me')
  updateMe(
    @Session() session: UserSession | null,
    @Body(new ZodValidationPipe(updateDriverProfileSchema))
    body: z.infer<typeof updateDriverProfileSchema>,
  ) {
    const userId = assertDriverUserId(session);
    return this.drivers.updateProfile(userId, body);
  }

  @Post('drivers/me/kpay-qr')
  @UseInterceptors(FileInterceptor('file'))
  async uploadKpayQr(
    @Session() session: UserSession | null,
    @UploadedFile() file: Express.Multer.File,
  ) {
    const userId = assertDriverUserId(session);
    if (!file) throw new BadRequestException('QR image file is required.');
    const url = await this.images.uploadOptimized(file, { purpose: 'qr' });
    return this.drivers.setKpayQr(userId, url);
  }

  @Get('drivers/me/dashboard')
  dashboard(
    @Session() session: UserSession | null,
    @Query(new ZodValidationPipe(driverBookingsQuerySchema))
    query: z.infer<typeof driverBookingsQuerySchema>,
  ) {
    const userId = assertDriverUserId(session);
    return this.drivers.dashboard(userId, query);
  }
}
