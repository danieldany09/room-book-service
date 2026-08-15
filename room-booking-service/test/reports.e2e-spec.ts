import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';

import {
  addDays,
  bookingPayload,
  createTestApp,
  ist,
  nextMonday,
  seedRoom,
  truncateAll,
} from './utils/test-app';

describe('GET /reports/room-utilization (e2e)', () => {
  let app: INestApplication;
  const monday = nextMonday();
  const saturday = addDays(monday, 5);
  const sunday = addDays(monday, 6);

  const report = (from: string, to: string) =>
    request(app.getHttpServer())
      .get('/reports/room-utilization')
      .query({ from, to });

  const createBooking = (body: object) =>
    request(app.getHttpServer()).post('/bookings').send(body);

  interface UtilizationRow {
    roomId: string;
    roomName: string;
    totalBookingHours: number;
    utilizationPercent: number;
  }

  const forRoom = (body: UtilizationRow[], name: string) =>
    body.find((row) => row.roomName === name);

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await truncateAll(app);
  });

  describe('response shape', () => {
    it('returns a flat array with the four documented fields', async () => {
      await seedRoom(app, { name: 'Solo' });

      const response = await report(
        ist('08:00', monday),
        ist('20:00', monday),
      ).expect(200);

      expect(Array.isArray(response.body)).toBe(true);
      expect(Object.keys(response.body[0]).sort()).toEqual([
        'roomId',
        'roomName',
        'totalBookingHours',
        'utilizationPercent',
      ]);
    });

    it('lists rooms ordered by name', async () => {
      await seedRoom(app, { name: 'Zulu' });
      await seedRoom(app, { name: 'Alpha' });

      const response = await report(
        ist('08:00', monday),
        ist('20:00', monday),
      ).expect(200);

      expect(
        response.body.map((row: { roomName: string }) => row.roomName),
      ).toEqual(['Alpha', 'Zulu']);
    });
  });

  describe('no bookings in range', () => {
    it('includes the room with zeros rather than omitting it', async () => {
      await seedRoom(app, { name: 'Empty' });

      const response = await report(
        ist('08:00', monday),
        ist('20:00', monday),
      ).expect(200);

      expect(forRoom(response.body, 'Empty')).toMatchObject({
        totalBookingHours: 0,
        utilizationPercent: 0,
      });
    });

    it('does not report an unbooked room as fully booked', async () => {
      await seedRoom(app, { name: 'Empty' });

      const response = await report(
        `${monday}T00:00:00Z`,
        `${saturday}T00:00:00Z`,
      ).expect(200);

      expect(forRoom(response.body, 'Empty')?.totalBookingHours).toBe(0);
    });
  });

  describe('a booked room inside one business day', () => {
    beforeEach(async () => {
      const room = await seedRoom(app, { name: 'Booked' });
      await createBooking(
        bookingPayload(room.id, ist('09:00', monday), ist('12:00', monday)),
      ).expect(201);
    });

    it('reports booked hours and utilization as a fraction', async () => {
      const response = await report(
        ist('08:00', monday),
        ist('20:00', monday),
      ).expect(200);

      expect(forRoom(response.body, 'Booked')).toMatchObject({
        totalBookingHours: 3,
        utilizationPercent: 0.25,
      });
    });

    it('clips a booking that starts before the range', async () => {
      const response = await report(
        ist('11:00', monday),
        ist('13:00', monday),
      ).expect(200);

      expect(forRoom(response.body, 'Booked')).toMatchObject({
        totalBookingHours: 1,
        utilizationPercent: 0.5,
      });
    });

    it('clips a booking that ends after the range', async () => {
      const response = await report(
        ist('08:00', monday),
        ist('10:00', monday),
      ).expect(200);

      expect(forRoom(response.body, 'Booked')).toMatchObject({
        totalBookingHours: 1,
        utilizationPercent: 0.5,
      });
    });

    it('clips on both sides when the range sits inside the booking', async () => {
      const response = await report(
        ist('10:00', monday),
        ist('11:00', monday),
      ).expect(200);

      expect(forRoom(response.body, 'Booked')).toMatchObject({
        totalBookingHours: 1,
        utilizationPercent: 1,
      });
    });

    it('reports zero for a range that misses the booking entirely', async () => {
      const response = await report(
        ist('13:00', monday),
        ist('16:00', monday),
      ).expect(200);

      expect(forRoom(response.body, 'Booked')).toMatchObject({
        totalBookingHours: 0,
        utilizationPercent: 0,
      });
    });

    it('excludes cancelled bookings from booked hours', async () => {
      const listed = await request(app.getHttpServer())
        .get('/bookings')
        .expect(200);
      await request(app.getHttpServer())
        .post(`/bookings/${listed.body.items[0].id}/cancel`)
        .expect(200);

      const response = await report(
        ist('08:00', monday),
        ist('20:00', monday),
      ).expect(200);

      expect(forRoom(response.body, 'Booked')).toMatchObject({
        totalBookingHours: 0,
        utilizationPercent: 0,
      });
    });
  });

  describe('ranges with no business hours', () => {
    it('returns 0 for a weekend-only range instead of dividing by zero', async () => {
      const room = await seedRoom(app, { name: 'Weekend' });
      void room;

      const response = await report(
        `${saturday}T00:00:00Z`,
        `${sunday}T23:00:00Z`,
      ).expect(200);

      const row = forRoom(response.body, 'Weekend');
      expect(row?.utilizationPercent).toBe(0);
      expect(Number.isFinite(row?.utilizationPercent)).toBe(true);
    });
  });

  describe('business hours follow each room timezone', () => {
    it('gives a Tokyo room a different denominator than a Kolkata room', async () => {
      const kolkata = await seedRoom(app, { name: 'Kolkata' });
      const tokyo = await seedRoom(app, {
        name: 'Tokyo',
        timezone: 'Asia/Tokyo',
      });

      await createBooking(
        bookingPayload(kolkata.id, ist('09:00', monday), ist('10:00', monday)),
      ).expect(201);
      await createBooking(
        bookingPayload(tokyo.id, `${monday}T01:00:00Z`, `${monday}T02:00:00Z`),
      ).expect(201);

      const response = await report(
        `${monday}T00:00:00Z`,
        `${saturday}T00:00:00Z`,
      ).expect(200);

      expect(forRoom(response.body, 'Kolkata')?.utilizationPercent).toBe(
        0.0167,
      );
      expect(forRoom(response.body, 'Tokyo')?.utilizationPercent).toBe(0.0169);
    });
  });

  describe('required parameters', () => {
    it('rejects a missing from and to', async () => {
      await request(app.getHttpServer())
        .get('/reports/room-utilization')
        .expect(400);
    });

    it('rejects a missing to', async () => {
      await request(app.getHttpServer())
        .get('/reports/room-utilization')
        .query({ from: `${monday}T00:00:00Z` })
        .expect(400);
    });

    it('rejects from after to', async () => {
      const response = await report(
        `${saturday}T00:00:00Z`,
        `${monday}T00:00:00Z`,
      ).expect(400);

      expect(response.body.message).toBe('from must be before to');
    });

    it('rejects an unparseable timestamp', async () => {
      await report('nonsense', `${monday}T00:00:00Z`).expect(400);
    });
  });
});
