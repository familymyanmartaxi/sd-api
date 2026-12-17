import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { endOfDay, startOfDay } from 'date-fns';

export function appTimezone(): string {
  return process.env.APP_TIMEZONE?.trim() || 'Asia/Yangon';
}

/** Start/end of a calendar day in the app timezone, as UTC Date values. */
export function dayBoundsInAppTz(dateInput: string | Date): {
  start: Date;
  end: Date;
} {
  const tz = appTimezone();
  const ymd =
    typeof dateInput === 'string'
      ? dateInput.slice(0, 10)
      : formatInTimeZone(dateInput, tz, 'yyyy-MM-dd');
  const localMidnight = fromZonedTime(`${ymd}T00:00:00`, tz);
  return {
    start: startOfDay(localMidnight),
    end: endOfDay(localMidnight),
  };
}

export function todayYmd(): string {
  return formatInTimeZone(new Date(), appTimezone(), 'yyyy-MM-dd');
}

export function reservationMinutes(): number {
  const n = Number(process.env.SEAT_RESERVATION_MINUTES ?? 15);
  return Number.isFinite(n) && n > 0 ? n : 15;
}

export function commissionPercent(): number {
  const n = Number(process.env.DRIVER_COMMISSION_PERCENT ?? 0);
  if (!Number.isFinite(n) || n < 0) return 0;
  if (n > 100) return 100;
  return n;
}
