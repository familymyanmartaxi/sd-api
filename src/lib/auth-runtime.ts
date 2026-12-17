export function isLocalAuthUrl(baseUrl: string | undefined): boolean {
  if (!baseUrl?.trim()) return true;
  try {
    const host = new URL(baseUrl).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}

export function isHttpsAuthUrl(baseUrl: string | undefined): boolean {
  if (!baseUrl?.trim()) return false;
  try {
    return new URL(baseUrl).protocol === 'https:';
  } catch {
    return false;
  }
}

export function parseOriginList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export const LOCAL_APP_ORIGINS = [
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:3001',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
] as const;

export function configuredAppOrigins(
  trustedOriginsEnv: string | undefined,
  corsOriginsEnv: string | undefined,
): string[] {
  return [
    ...new Set([
      ...LOCAL_APP_ORIGINS,
      ...parseOriginList(trustedOriginsEnv),
      ...parseOriginList(corsOriginsEnv),
    ]),
  ];
}

export function apiClientFirstPartyOrigin(input: {
  method: string;
  origin: string | null;
  referer: string | null;
  contentType: string | null;
  cookie: string | null;
  secFetchSite: string | null;
  secFetchMode: string | null;
  secFetchDest: string | null;
  authBaseUrl: string | undefined;
}): string | null {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(input.method.toUpperCase())) {
    return null;
  }
  if (input.origin !== null) return null;
  if (input.referer) return null;
  if (input.secFetchSite || input.secFetchMode || input.secFetchDest) {
    return null;
  }
  const base = input.authBaseUrl?.trim();
  if (!base) return null;
  try {
    return new URL(base).origin;
  } catch {
    return null;
  }
}

export function authCookieAttributes(authBaseUrl: string | undefined): {
  useSecureCookies: boolean;
  sameSite: 'lax' | 'none';
  secure: boolean;
} {
  const https = isHttpsAuthUrl(authBaseUrl);
  return {
    useSecureCookies: https,
    sameSite: https ? 'none' : 'lax',
    secure: https,
  };
}

export function isCorsOriginAllowed(input: {
  origin: string | undefined;
  nodeEnv: string | undefined;
  authBaseUrl: string | undefined;
  allowedOrigins: string[];
}): boolean {
  if (!input.origin) return true;
  if (input.allowedOrigins.includes(input.origin)) return true;
  if (
    input.origin.startsWith('sduser://') ||
    input.origin.startsWith('sddriver://') ||
    input.origin.startsWith('exp://')
  ) {
    return true;
  }
  return false;
}

export function shouldTrustProxy(input: {
  nodeEnv: string | undefined;
  trustProxy: string | undefined;
  authBaseUrl: string | undefined;
}): boolean {
  if (input.trustProxy === '0' || input.trustProxy === 'false') return false;
  if (input.trustProxy === '1' || input.trustProxy === 'true') return true;
  if (isHttpsAuthUrl(input.authBaseUrl)) return true;
  return input.nodeEnv === 'production';
}
