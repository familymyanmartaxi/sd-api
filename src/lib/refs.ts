import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export function generateBookingReference(): string {
  return `SDW${String(randomInt(100000, 999999))}${String(randomInt(10, 99))}`;
}

export function generateTicketReference(): string {
  return `SDT${String(randomInt(100000, 999999))}${String(randomInt(10, 99))}`;
}

/** 256-bit URL-safe token for guest booking access. */
export function generateBookingAccessToken(): string {
  return randomBytes(32).toString('base64url');
}

export function secureTokenEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return timingSafeEqual(aBuf, bBuf);
}

export function decimalToNumber(value: unknown): number {
  if (value == null) return 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return Number(value);
  if (
    typeof value === 'object' &&
    value !== null &&
    'toNumber' in value &&
    typeof (value as { toNumber: () => number }).toNumber === 'function'
  ) {
    return (value as { toNumber: () => number }).toNumber();
  }
  return Number(value);
}
