import { Global, Module } from '@nestjs/common';
import { ImageService } from './image.service.js';

@Global()
@Module({
  providers: [ImageService],
  exports: [ImageService],
})
export class UploadsModule {}
