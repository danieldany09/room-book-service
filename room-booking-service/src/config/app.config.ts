export const BUSINESS_HOURS = {
  startHour: 8,
  endHour: 20,
  workingWeekdays: [1, 2, 3, 4, 5],
} as const;

export const BOOKING_DURATION = {
  minMinutes: 15,
  maxMinutes: 4 * 60,
} as const;

export const CANCELLATION_GRACE_MINUTES = 60;

export const MAX_IDEMPOTENCY_KEY_LENGTH = 255;

export const PAGINATION = {
  defaultLimit: 20,
  maxLimit: 100,
} as const;

export function defaultRoomTimezone(
  env: NodeJS.ProcessEnv = process.env,
): string {
  return env.DEFAULT_ROOM_TIMEZONE ?? 'Asia/Kolkata';
}

export function appPort(env: NodeJS.ProcessEnv = process.env): number {
  return Number(env.PORT ?? 3001);
}
