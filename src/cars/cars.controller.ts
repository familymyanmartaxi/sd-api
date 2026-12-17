import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  createCarSchema,
  updateCarSchema,
} from '../common/schemas/http.schemas.js';
import { assertDriverUserId } from '../lib/auth-helpers.js';
import { ImageService } from '../uploads/image.service.js';
import { CarsService } from './cars.service.js';
import type { z } from 'zod';

@Controller('drivers/me/cars')
export class CarsController {
  constructor(
    private readonly cars: CarsService,
    private readonly images: ImageService,
  ) {}

  @Get()
  list(@Session() session: UserSession | null) {
    return this.cars.list(assertDriverUserId(session));
  }

  @Get(':carId')
  get(
    @Session() session: UserSession | null,
    @Param('carId') carId: string,
  ) {
    return this.cars.getOwned(assertDriverUserId(session), carId);
  }

  @Post()
  create(
    @Session() session: UserSession | null,
    @Body(new ZodValidationPipe(createCarSchema))
    body: z.infer<typeof createCarSchema>,
  ) {
    return this.cars.create(assertDriverUserId(session), body);
  }

  @Patch(':carId')
  update(
    @Session() session: UserSession | null,
    @Param('carId') carId: string,
    @Body(new ZodValidationPipe(updateCarSchema))
    body: z.infer<typeof updateCarSchema>,
  ) {
    return this.cars.update(assertDriverUserId(session), carId, body);
  }

  @Post(':carId/image')
  @UseInterceptors(FileInterceptor('file'))
  async uploadImage(
    @Session() session: UserSession | null,
    @Param('carId') carId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    const userId = assertDriverUserId(session);
    if (!file) throw new BadRequestException('Image file is required.');
    const url = await this.images.uploadOptimized(file, { purpose: 'car' });
    return this.cars.update(userId, carId, { imageUrl: url });
  }
}
