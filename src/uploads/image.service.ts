import { Injectable, BadRequestException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { put, del } from '@vercel/blob';

const MAX_INPUT_BYTES = 10 * 1024 * 1024;

const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

type UploadPurpose = 'avatar' | 'document' | 'receipt' | 'qr' | 'car';

@Injectable()
export class ImageService {
  async uploadOptimized(
    file: Express.Multer.File,
    options: { purpose: UploadPurpose },
  ): Promise<string> {
    if (!file?.buffer) {
      throw new BadRequestException('No file provided');
    }
    const mime = file.mimetype ?? '';
    if (!ALLOWED_MIME.has(mime)) {
      throw new BadRequestException(
        `Unsupported image type: ${mime || '(missing)'}. Allowed: JPEG, PNG, WebP, GIF, AVIF`,
      );
    }
    if (file.size > MAX_INPUT_BYTES) {
      throw new BadRequestException('File too large. Max: 10 MB');
    }

    const { width, height } = this.getDimensions(options.purpose);
    let optimized: Buffer;
    try {
      optimized = await sharp(file.buffer)
        .rotate()
        .resize(width, height, {
          fit: options.purpose === 'qr' ? 'inside' : 'cover',
          position: 'center',
          withoutEnlargement: true,
        })
        .webp({ quality: 80 })
        .toBuffer();
    } catch {
      throw new BadRequestException(
        'Invalid or unsupported image data. Please use a clear JPEG or PNG.',
      );
    }

    const timestamp = Date.now();
    const safeName = file.originalname
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 60);
    const filename = `${options.purpose}/${timestamp}-${safeName}-${randomBytes(3).toString('hex')}.webp`;

    const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
    if (token) {
      const blob = await put(filename, optimized, {
        access: 'public',
        contentType: 'image/webp',
        token,
      });
      return blob.url;
    }

    return this.saveLocal(filename, optimized);
  }

  async deleteBlob(url: string): Promise<void> {
    try {
      if (url.includes('vercel-storage.com') || url.includes('blob.vercel')) {
        await del(url);
      }
    } catch {
      // ignore
    }
  }

  private async saveLocal(filename: string, buffer: Buffer): Promise<string> {
    const uploadsRoot = path.join(process.cwd(), 'uploads');
    const fullPath = path.join(uploadsRoot, filename);
    await mkdir(path.dirname(fullPath), { recursive: true });
    await writeFile(fullPath, buffer);
    const base =
      process.env.PUBLIC_BASE_URL?.replace(/\/$/, '') ||
      `http://localhost:${process.env.PORT ?? 3001}`;
    return `${base}/uploads/${filename}`;
  }

  private getDimensions(purpose: UploadPurpose): {
    width: number;
    height: number;
  } {
    switch (purpose) {
      case 'avatar':
        return { width: 256, height: 256 };
      case 'qr':
        return { width: 1024, height: 1024 };
      case 'receipt':
        return { width: 1200, height: 1600 };
      case 'car':
        return { width: 800, height: 600 };
      case 'document':
      default:
        return { width: 1200, height: 900 };
    }
  }

  /** Deterministic short hash for ticket QR payloads. */
  static ticketPayload(ticketRef: string, bookingRef: string): string {
    return createHash('sha256')
      .update(`${ticketRef}:${bookingRef}`)
      .digest('hex')
      .slice(0, 32);
  }
}
