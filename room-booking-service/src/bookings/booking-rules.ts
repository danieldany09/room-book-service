import { DateTime } from 'luxon';

import { ValidationError } from '../common/errors';
import {
  BOOKING_DURATION,
  BUSINESS_HOURS,
  CANCELLATION_GRACE_MINUTES,
} from '../config/app.config';

const MS_PER_MINUTE = 60_000;

export function parseInstant(
  raw: string,
  field: string,
  timezone: string,
): Date {
  const parsed = DateTime.fromISO(raw, { zone: timezone, setZone: true });

  if (!parsed.isValid) {
    throw new ValidationError(`${field} must be a valid ISO-8601 date-time`);
  }

  return parsed.toJSDate();
}

export function assertValidBookingWindow(
  start: Date,
  end: Date,
  timezone: string,
): void {
  if (start.getTime() >= end.getTime()) {
    throw new ValidationError('startTime must be before endTime');
  }

  assertDuration(start, end);

  const localStart = DateTime.fromJSDate(start, { zone: timezone });
  const localEnd = DateTime.fromJSDate(end, { zone: timezone });

  assertSameLocalDay(localStart, localEnd, timezone);
  assertWorkingDay(localStart, timezone);
  assertWithinBusinessHours(localStart, localEnd, timezone);
}

export function assertCancellable(startTime: Date, now: Date): void {
  const cutoff =
    startTime.getTime() - CANCELLATION_GRACE_MINUTES * MS_PER_MINUTE;

  if (now.getTime() > cutoff) {
    throw new ValidationError(
      `A booking can only be cancelled up to ${CANCELLATION_GRACE_MINUTES} minutes before it starts`,
    );
  }
}

function assertDuration(start: Date, end: Date): void {
  const minutes = (end.getTime() - start.getTime()) / MS_PER_MINUTE;

  if (minutes < BOOKING_DURATION.minMinutes) {
    throw new ValidationError(
      `Booking duration must be at least ${BOOKING_DURATION.minMinutes} minutes`,
    );
  }

  if (minutes > BOOKING_DURATION.maxMinutes) {
    throw new ValidationError(
      `Booking duration must not exceed ${BOOKING_DURATION.maxMinutes} minutes`,
    );
  }
}

function assertSameLocalDay(
  start: DateTime,
  end: DateTime,
  timezone: string,
): void {
  if (!start.hasSame(end, 'day')) {
    throw new ValidationError(
      `startTime and endTime must fall on the same day in the room timezone (${timezone})`,
    );
  }
}

function assertWorkingDay(local: DateTime, timezone: string): void {
  const workingDays = BUSINESS_HOURS.workingWeekdays as readonly number[];

  if (!workingDays.includes(local.weekday)) {
    throw new ValidationError(
      `Bookings are only allowed Monday to Friday in the room timezone (${timezone})`,
    );
  }
}

function assertWithinBusinessHours(
  start: DateTime,
  end: DateTime,
  timezone: string,
): void {
  if (minutesIntoDay(start) < BUSINESS_HOURS.startHour * 60) {
    throw new ValidationError(
      `Bookings must start at or after ${formatHour(BUSINESS_HOURS.startHour)} in the room timezone (${timezone})`,
    );
  }

  if (minutesIntoDay(end) > BUSINESS_HOURS.endHour * 60) {
    throw new ValidationError(
      `Bookings must end at or before ${formatHour(BUSINESS_HOURS.endHour)} in the room timezone (${timezone})`,
    );
  }
}

export function rangesOverlap(
  aStart: Date,
  aEnd: Date,
  bStart: Date,
  bEnd: Date,
): boolean {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}

function minutesIntoDay(local: DateTime): number {
  return local.hour * 60 + local.minute + local.second / 60;
}

function formatHour(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}
