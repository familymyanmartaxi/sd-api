import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from 'better-auth/api';
import { emailOTP, bearer } from 'better-auth/plugins';
import { expo } from '@better-auth/expo';
import dotenv from 'dotenv';
import { prisma } from './db.js';
import {
  apiClientFirstPartyOrigin,
  authCookieAttributes,
  configuredAppOrigins,
} from './auth-runtime.js';
import { normalizeRole } from './auth-helpers.js';

dotenv.config();

const authCookies = authCookieAttributes(process.env.BETTER_AUTH_URL);

const USER_APP_ORIGIN_PREFIX = 'sduser://';
const DRIVER_APP_ORIGIN_PREFIX = 'sddriver://';

type AuthCtx = {
  request?: Request;
  headers?: Headers | Record<string, string>;
};

function getHeaders(ctx: AuthCtx): Headers | null {
  const raw = ctx.request?.headers ?? ctx.headers;
  if (!raw) return null;
  return raw instanceof Headers ? raw : new Headers(raw as HeadersInit);
}

function getExpoOrigin(ctx: AuthCtx): string | null {
  const h = getHeaders(ctx);
  return h?.get('expo-origin') ?? null;
}

function isMobileAppRequest(ctx: AuthCtx): boolean {
  const h = getHeaders(ctx);
  if (!h) return false;
  const origin = h.get('expo-origin') ?? '';
  if (
    origin.startsWith(USER_APP_ORIGIN_PREFIX) ||
    origin.startsWith(DRIVER_APP_ORIGIN_PREFIX)
  ) {
    return true;
  }
  return h.get('x-skip-oauth-proxy') === 'true';
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- better-auth return type pulls non-portable better-call paths
export const auth: any = betterAuth({
  database: prismaAdapter(prisma, {
    provider: 'postgresql',
  }),
  basePath: '/api/auth',
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  trustedOrigins: [
    ...configuredAppOrigins(
      process.env.BETTER_AUTH_TRUSTED_ORIGINS,
      process.env.CORS_ORIGINS,
    ),
    'sddriver://',
    'sduser://',
    ...(process.env.NODE_ENV === 'development'
      ? [
          'exp://*/*',
          'exp://10.0.0.*:*/*',
          'exp://192.168.*.*:*/*',
          'exp://172.*.*.*:*/*',
          'exp://localhost:*/*',
        ]
      : []),
  ],
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false,
  },
  user: {
    additionalFields: {
      role: {
        type: 'string',
        input: false,
        defaultValue: 'USER',
        transform: {
          input: (v: unknown) =>
            typeof v === 'string' ? v.toUpperCase() : 'USER',
        },
      },
      phone: {
        type: 'string',
        required: false,
      },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 180,
    updateAge: 60 * 60 * 24,
    cookieCache: {
      enabled: false,
    },
  },
  advanced: {
    useSecureCookies: authCookies.useSecureCookies,
    defaultCookieAttributes: {
      sameSite: authCookies.sameSite,
      secure: authCookies.secure,
    },
    ipAddress: {
      ipAddressHeaders: [
        'cf-connecting-ip',
        'true-client-ip',
        'x-real-ip',
        'x-forwarded-for',
      ],
    },
  },
  plugins: [
    {
      id: 'api-client-origin',
      async onRequest(request: Request) {
        const supplied = apiClientFirstPartyOrigin({
          method: request.method,
          origin: request.headers.get('origin'),
          referer: request.headers.get('referer'),
          contentType: request.headers.get('content-type'),
          cookie: request.headers.get('cookie'),
          secFetchSite: request.headers.get('sec-fetch-site'),
          secFetchMode: request.headers.get('sec-fetch-mode'),
          secFetchDest: request.headers.get('sec-fetch-dest'),
          authBaseUrl: process.env.BETTER_AUTH_URL,
        });
        if (!supplied) return;
        const headers = new Headers(request.headers);
        headers.set('origin', supplied);
        return { request: new Request(request, { headers }) };
      },
    },
    bearer(),
    expo(),
    emailOTP({
      async sendVerificationOTP({ email, otp, type }) {
        // Dev-friendly: log OTP. Wire Resend/SMS later.
        console.info(`[auth OTP] type=${type} email=${email} otp=${otp}`);
      },
    }),
  ],
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      const expoOrigin = getExpoOrigin(ctx);
      const isMobile = isMobileAppRequest(ctx);

      // Temporarily disable public sign-up for drivers (and general email sign-up
      // that would create driver accounts). Users may still register as USER.
      if (
        ctx.path === '/sign-up/email' ||
        ctx.path === '/sign-up/email-otp'
      ) {
        const body = ctx.body as { role?: string } | undefined;
        const requestedRole = normalizeRole(body?.role);
        if (requestedRole === 'DRIVER') {
          throw new APIError('FORBIDDEN', {
            message:
              'Driver registration is temporarily disabled. Contact support.',
          });
        }
      }

      if (ctx.path === '/get-session' && isMobile) {
        const session = await getSessionFromCtx(ctx, {
          disableCookieCache: true,
          disableRefresh: true,
        });
        if (session) {
          const role = normalizeRole(session.user?.role);
          if (
            expoOrigin?.startsWith(USER_APP_ORIGIN_PREFIX) &&
            role !== 'USER' &&
            role !== 'ADMIN'
          ) {
            throw new APIError('FORBIDDEN', {
              message: 'This app is for passengers only.',
            });
          }
          if (
            expoOrigin?.startsWith(DRIVER_APP_ORIGIN_PREFIX) &&
            role !== 'DRIVER'
          ) {
            throw new APIError('FORBIDDEN', {
              message: 'This app is for drivers only.',
            });
          }
        }
      }

      // Block driver OTP sign-in when driver profile is missing/inactive.
      if (ctx.path === '/email-otp/send-verification-otp') {
        const body = ctx.body as { email?: string; type?: string } | undefined;
        if (body?.type === 'sign-in' && body.email) {
          const email = body.email.trim().toLowerCase();
          const user = await prisma.user.findUnique({
            where: { email },
            select: { id: true, role: true },
          });
          if (user && normalizeRole(user.role) === 'DRIVER') {
            const driver = await prisma.driver.findUnique({
              where: { userId: user.id },
              select: { isActive: true },
            });
            if (!driver || !driver.isActive) {
              throw new APIError('FORBIDDEN', {
                message: 'Your driver account is not active.',
              });
            }
          }
        }
      }
    }),
  },
});
