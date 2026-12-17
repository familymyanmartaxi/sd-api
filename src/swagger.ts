import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';

export function loadOpenApiDocument(): Record<string, unknown> {
  const filePath = path.join(process.cwd(), 'docs', 'openapi.json');
  return JSON.parse(readFileSync(filePath, 'utf8')) as Record<string, unknown>;
}

/**
 * Mount Swagger UI at `/docs` and raw OpenAPI JSON at `/docs-json`.
 * Spec lives in `docs/openapi.json` (covers Zod-validated routes).
 */
export function setupSwagger(app: INestApplication): void {
  // Always re-read so edits to docs/openapi.json show up after a browser refresh
  // without requiring a Nest restart (Swagger UI loads from /docs-json).
  const expressApp = app.getHttpAdapter().getInstance() as {
    get: (
      route: string,
      handler: (req: unknown, res: { json: (body: unknown) => void }) => void,
    ) => void;
  };
  expressApp.get('/docs-json', (_req, res) => {
    res.json(loadOpenApiDocument());
  });

  SwaggerModule.setup('docs', app, loadOpenApiDocument() as never, {
    swaggerOptions: {
      persistAuthorization: true,
      docExpansion: 'list',
      filter: true,
      tagsSorter: 'alpha',
      url: '/docs-json',
    },
    customSiteTitle: 'SD API Docs',
  });
}
