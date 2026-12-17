import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Patch,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { updateUserProfileSchema } from '../common/schemas/http.schemas.js';
import { assertUserUserId } from '../lib/auth-helpers.js';
import { ImageService } from '../uploads/image.service.js';
import { UsersService } from './users.service.js';
import type { z } from 'zod';

@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly images: ImageService,
  ) {}

  @Get('me')
  me(@Session() session: UserSession | null) {
    return this.users.getMe(assertUserUserId(session));
  }

  @Patch('me')
  update(
    @Session() session: UserSession | null,
    @Body(new ZodValidationPipe(updateUserProfileSchema))
    body: z.infer<typeof updateUserProfileSchema>,
  ) {
    return this.users.updateMe(assertUserUserId(session), body);
  }

  @Post('me/avatar')
  @UseInterceptors(FileInterceptor('file'))
  async avatar(
    @Session() session: UserSession | null,
    @UploadedFile() file: Express.Multer.File,
  ) {
    const userId = assertUserUserId(session);
    if (!file) throw new BadRequestException('Avatar file is required.');
    const url = await this.images.uploadOptimized(file, { purpose: 'avatar' });
    return this.users.updateMe(userId, { image: url });
  }
}
