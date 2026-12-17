import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { UserSession } from '@thallesp/nestjs-better-auth';

export function normalizeRole(role: unknown): string {
  if (typeof role === 'string') return role.toUpperCase();
  return '';
}

export function requireSession(session: UserSession | null): UserSession {
  if (!session?.user?.id) {
    throw new UnauthorizedException('Authentication required.');
  }
  return session;
}

export function assertDriverUserId(session: UserSession | null): string {
  const s = requireSession(session);
  if (normalizeRole(s.user.role) !== 'DRIVER') {
    throw new ForbiddenException('Only drivers can access this endpoint.');
  }
  return s.user.id;
}

export function assertUserUserId(session: UserSession | null): string {
  const s = requireSession(session);
  const role = normalizeRole(s.user.role);
  if (role !== 'USER' && role !== 'ADMIN') {
    throw new ForbiddenException('Only riders can access this endpoint.');
  }
  return s.user.id;
}

/** Optional rider user id — guests / non-riders return null (use accessToken instead). */
export function optionalRiderUserId(session: UserSession | null): string | null {
  if (!session?.user?.id) return null;
  const role = normalizeRole(session.user.role);
  if (role === 'USER' || role === 'ADMIN') return session.user.id;
  return null;
}

export function readBookingAccessToken(input: {
  header?: string | string[] | undefined;
  query?: string | undefined;
  body?: string | undefined | null;
}): string | null {
  const fromHeader = Array.isArray(input.header)
    ? input.header[0]
    : input.header;
  const token = (fromHeader || input.query || input.body || '').trim();
  return token.length > 0 ? token : null;
}

export function assertAdmin(session: UserSession | null): string {
  const s = requireSession(session);
  if (normalizeRole(s.user.role) !== 'ADMIN') {
    throw new ForbiddenException('Admin access required.');
  }
  return s.user.id;
}
