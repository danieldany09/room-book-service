import { DateTime } from 'luxon';

import { BUSINESS_HOURS } from '../config/app.config';

const MS_PER_HOUR = 3_600_000;

export function businessHoursBetween(
  from: Date,
  to: Date,
  timezone: string,
): number {
  const rangeStart = from.getTime();
  const rangeEnd = to.getTime();
  if (rangeEnd <= rangeStart) {
    return 0;
  }

  const workingDays = BUSINESS_HOURS.workingWeekdays as readonly number[];
  let cursor = DateTime.fromJSDate(from, { zone: timezone }).startOf('day');
  if (!cursor.isValid) {
    return 0;
  }

  let hours = 0;

  while (cursor.toMillis() < rangeEnd) {
    if (workingDays.includes(cursor.weekday)) {
      const opens = cursor.set({
        hour: BUSINESS_HOURS.startHour,
        minute: 0,
        second: 0,
        millisecond: 0,
      });
      const closes = cursor.set({
        hour: BUSINESS_HOURS.endHour,
        minute: 0,
        second: 0,
        millisecond: 0,
      });

      const start = Math.max(opens.toMillis(), rangeStart);
      const end = Math.min(closes.toMillis(), rangeEnd);

      if (end > start) {
        hours += (end - start) / MS_PER_HOUR;
      }
    }

    cursor = cursor.plus({ days: 1 }).startOf('day');
  }

  return hours;
}

export function utilizationRatio(
  bookedHours: number,
  businessHours: number,
): number {
  if (businessHours <= 0) {
    return 0;
  }

  return bookedHours / businessHours;
}

export function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;

  return Math.round(value * factor) / factor;
}
