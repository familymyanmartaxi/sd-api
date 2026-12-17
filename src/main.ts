import 'dotenv/config';
import { type NextFunction, type Request, type Response, json } from 'express';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import path from 'node:path';
import { AppModule } from './app.module.js';
import {
  configuredAppOrigins,
  isCorsOriginAllowed,
  shouldTrustProxy,
} from './lib/auth-runtime.js';
import { setupSwagger } from './swagger.js';

async function bootstrap() {
  const allowedOrigins = configuredAppOrigins(
    process.env.BETTER_AUTH_TRUSTED_ORIGINS,
    process.env.CORS_ORIGINS,
  );

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    cors: {
      origin: (origin, callback) => {
        if (
          isCorsOriginAllowed({
            origin,
            nodeEnv: process.env.NODE_ENV,
            authBaseUrl: process.env.BETTER_AUTH_URL,
            allowedOrigins,
          })
        ) {
          callback(null, true);
        } else {
          callback(new Error('Not allowed by CORS'));
        }
      },
      credentials: true,
    },
    bodyParser: false,
  });

  const expressApp = app.getHttpAdapter().getInstance() as {
    set?: (key: string, val: unknown) => void;
  };
  const trustProxy = shouldTrustProxy({
    nodeEnv: process.env.NODE_ENV,
    trustProxy: process.env.TRUST_PROXY,
    authBaseUrl: process.env.BETTER_AUTH_URL,
  });
  if (trustProxy && typeof expressApp.set === 'function') {
    expressApp.set('trust proxy', true);
  }

  app.useStaticAssets(path.join(process.cwd(), 'uploads'), {
    prefix: '/uploads/',
  });

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.originalUrl?.startsWith('/api/auth')) return next();
    return json()(req, res, next);
  });

  setupSwagger(app);

  const port = process.env.PORT ?? 3001;
  await app.listen(port);
  console.log(`SD API listening on ${port}`);
  console.log(`Swagger UI: http://localhost:${port}/docs`);
}

void bootstrap();
