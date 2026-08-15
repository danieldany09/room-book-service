import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DateTime } from 'luxon';
import * as request from 'supertest';
import { DataSource } from 'typeorm';

import { AppModule } from '../../src/app.module';

const ZONE = 'Asia/Kolkata';

function nextWeekday(target: number): string {
  let day = DateTime.now().setZone(ZONE).plus({ days: 1 }).startOf('day');

  while (day.weekday !== target) {
    day = day.plus({ days: 1 });
  }

  return day.toISODate() as string;
}

export const nextMonday = () => nextWeekday(1);
export const nextSaturday = () => nextWeekday(6);

export const addDays = (date: string, days: number): string =>
  DateTime.fromISO(date, { zone: ZONE }).plus({ days }).toISODate() as string;

export const ist = (time: string, date: string = nextMonday()) =>
  `${date}T${time}:00+05:30`;

export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication();

  await app.listen(0);

  return app;
}

export async function truncateAll(app: INestApplication): Promise<void> {
  await app
    .get(DataSource)
    .query('TRUNCATE "idempotency_keys", "bookings", "rooms" CASCADE');
}

let roomCounter = 0;

export interface SeededRoom {
  id: string;
  name: string;
  timezone: string;
}

export async function seedRoom(
  app: INestApplication,
  overrides: Record<string, unknown> = {},
): Promise<SeededRoom> {
  roomCounter += 1;

  const response = await request(app.getHttpServer())
    .post('/rooms')
    .send({
      name: `Room ${roomCounter}`,
      capacity: 8,
      floor: 1,
      amenities: ['tv'],
      ...overrides,
    })
    .expect(201);

  return response.body;
}

export function bookingPayload(
  roomId: string,
  startTime: string,
  endTime: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    roomId,
    title: 'Sprint review',
    organizerEmail: 'alice@example.com',
    startTime,
    endTime,
    ...overrides,
  };
}

export async function insertBookingDirectly(
  app: INestApplication,
  params: {
    roomId: string;
    startsInMinutes: number;
    durationMinutes?: number;
    status?: 'confirmed' | 'cancelled';
  },
): Promise<string> {
  const {
    roomId,
    startsInMinutes,
    durationMinutes = 30,
    status = 'confirmed',
  } = params;

  const rows = await app.get(DataSource).query(
    `
    INSERT INTO "bookings"
      ("roomId", "title", "organizerEmail", "startTime", "endTime", "status")
    VALUES
      ($1, 'Direct fixture', 'alice@example.com',
       now() + ($2 || ' minutes')::interval,
       now() + ($2 || ' minutes')::interval + ($3 || ' minutes')::interval,
       $4)
    RETURNING "id"
    `,
    [roomId, String(startsInMinutes), String(durationMinutes), status],
  );

  return rows[0].id;
}
