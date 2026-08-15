import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { DataSource } from 'typeorm';

import {
  bookingPayload,
  createTestApp,
  ist,
  seedRoom,
  truncateAll,
} from './utils/test-app';

describe('Concurrency (e2e)', () => {
  let app: INestApplication;

  const burst = <T>(times: number, fn: () => Promise<T>): Promise<T[]> =>
    Promise.all(Array.from({ length: times }, fn));

  const tally = (statuses: number[]) =>
    statuses.reduce<Record<number, number>>(
      (acc, s) => ({ ...acc, [s]: (acc[s] ?? 0) + 1 }),
      {},
    );

  const confirmedCount = async (roomId: string): Promise<number> => {
    const rows = await app
      .get(DataSource)
      .query(
        `SELECT count(*)::int AS n FROM bookings WHERE "roomId" = $1 AND status = 'confirmed'`,
        [roomId],
      );

    return rows[0].n;
  };

  const postBooking = (body: object, key?: string) => {
    const call = request(app.getHttpServer()).post('/bookings');
    if (key) {
      call.set('Idempotency-Key', key);
    }
    return call.send(body);
  };

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await truncateAll(app);
  });

  describe('idempotency', () => {
    it('collapses 25 simultaneous requests with one key into a single booking', async () => {
      const room = await seedRoom(app);
      const payload = bookingPayload(room.id, ist('09:00'), ist('10:00'));

      const responses = await burst(25, () => postBooking(payload, 'burst'));

      expect(tally(responses.map((r) => r.status))).toEqual({ 201: 25 });

      const ids = new Set(responses.map((r) => r.body.id));
      expect(ids.size).toBe(1);
      expect(await confirmedCount(room.id)).toBe(1);
    });

    it('keeps organizers independent when they burst the same key at once', async () => {
      const room = await seedRoom(app);

      const [alice, bob] = await Promise.all([
        burst(10, () =>
          postBooking(
            bookingPayload(room.id, ist('09:00'), ist('10:00'), {
              organizerEmail: 'alice@example.com',
            }),
            'shared',
          ),
        ),
        burst(10, () =>
          postBooking(
            bookingPayload(room.id, ist('11:00'), ist('12:00'), {
              organizerEmail: 'bob@example.com',
            }),
            'shared',
          ),
        ),
      ]);

      const aliceIds = new Set(alice.map((r) => r.body.id));
      const bobIds = new Set(bob.map((r) => r.body.id));

      expect(aliceIds.size).toBe(1);
      expect(bobIds.size).toBe(1);
      expect([...aliceIds][0]).not.toBe([...bobIds][0]);
      expect(await confirmedCount(room.id)).toBe(2);
    });
  });

  describe('overlap', () => {
    it('stores one booking when 25 requests race for the same slot', async () => {
      const room = await seedRoom(app);
      const payload = bookingPayload(room.id, ist('09:00'), ist('10:00'));

      const statuses = (await burst(25, () => postBooking(payload))).map(
        (r) => r.status,
      );

      expect(tally(statuses)).toEqual({ 201: 1, 409: 24 });
      expect(await confirmedCount(room.id)).toBe(1);
    });

    it('stores one booking when racing requests merely overlap', async () => {
      const room = await seedRoom(app);
      const minutes = ['09:00', '09:05', '09:10', '09:15', '09:20', '09:25'];

      const statuses = (
        await Promise.all(
          minutes.map((start) =>
            postBooking(bookingPayload(room.id, ist(start), ist('10:00'))),
          ),
        )
      ).map((r) => r.status);

      expect(tally(statuses)).toEqual({ 201: 1, 409: 5 });
      expect(await confirmedCount(room.id)).toBe(1);
    });

    it('does not serialise bookings that cannot conflict', async () => {
      const room = await seedRoom(app);
      const others = await Promise.all([seedRoom(app), seedRoom(app)]);

      const responses = await Promise.all([
        postBooking(bookingPayload(room.id, ist('09:00'), ist('10:00'))),
        postBooking(bookingPayload(room.id, ist('10:00'), ist('11:00'))),
        postBooking(bookingPayload(room.id, ist('11:00'), ist('12:00'))),
        ...others.map((r) =>
          postBooking(bookingPayload(r.id, ist('09:00'), ist('10:00'))),
        ),
      ]);

      expect(tally(responses.map((r) => r.status))).toEqual({ 201: 5 });
    });
  });

  describe('room names', () => {
    it('creates one room when 15 requests race on the same name', async () => {
      const name = `Contended ${Date.now()}`;

      const statuses = (
        await burst(15, () =>
          request(app.getHttpServer())
            .post('/rooms')
            .send({ name, capacity: 5, floor: 1, amenities: [] }),
        )
      ).map((r) => r.status);

      expect(tally(statuses)).toEqual({ 201: 1, 409: 14 });

      const listed = await request(app.getHttpServer())
        .get('/rooms')
        .expect(200);
      expect(listed.body).toHaveLength(1);
    });

    it('creates one room when the racing names differ only by case', async () => {
      const base = `MixedCase ${Date.now()}`;
      const variants = [
        base,
        base.toUpperCase(),
        base.toLowerCase(),
        `  ${base}  `,
      ];

      const statuses = (
        await Promise.all(
          variants.map((name) =>
            request(app.getHttpServer())
              .post('/rooms')
              .send({ name, capacity: 5, floor: 1, amenities: [] }),
          ),
        )
      ).map((r) => r.status);

      expect(tally(statuses)).toEqual({ 201: 1, 409: 3 });
    });
  });

  describe('cancellation', () => {
    it('writes cancelledAt once when 10 cancels race', async () => {
      const room = await seedRoom(app);
      const booking = await postBooking(
        bookingPayload(room.id, ist('09:00'), ist('10:00')),
      ).expect(201);

      const responses = await burst(10, () =>
        request(app.getHttpServer())
          .post(`/bookings/${booking.body.id}/cancel`)
          .send(),
      );

      expect(tally(responses.map((r) => r.status))).toEqual({ 200: 10 });

      const timestamps = new Set(responses.map((r) => r.body.cancelledAt));
      expect(timestamps.size).toBe(1);
      expect(await confirmedCount(room.id)).toBe(0);
    });

    it('lets exactly one booking claim a slot being cancelled concurrently', async () => {
      const room = await seedRoom(app);
      const payload = bookingPayload(room.id, ist('09:00'), ist('10:00'));
      const booking = await postBooking(payload).expect(201);

      const [, ...rebooks] = await Promise.all([
        request(app.getHttpServer())
          .post(`/bookings/${booking.body.id}/cancel`)
          .send(),
        ...Array.from({ length: 5 }, () => postBooking(payload)),
      ]);

      const created = rebooks.filter((r) => r.status === 201);
      expect(created.length).toBeLessThanOrEqual(1);
      expect(await confirmedCount(room.id)).toBeLessThanOrEqual(1);
    });
  });
});
