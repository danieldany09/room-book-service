import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';

import {
  bookingPayload,
  createTestApp,
  ist,
  nextSaturday,
  seedRoom,
  truncateAll,
} from './utils/test-app';

describe('POST /bookings (e2e)', () => {
  let app: INestApplication;
  let post: (body: object) => request.Test;

  beforeAll(async () => {
    app = await createTestApp();
    post = (body) => request(app.getHttpServer()).post('/bookings').send(body);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await truncateAll(app);
  });

  describe('happy path', () => {
    it('creates a confirmed booking', async () => {
      const room = await seedRoom(app);

      const response = await post(
        bookingPayload(room.id, ist('09:00'), ist('10:00')),
      ).expect(201);

      expect(response.body).toMatchObject({
        roomId: room.id,
        title: 'Sprint review',
        organizerEmail: 'alice@example.com',
        status: 'confirmed',
        cancelledAt: null,
      });
      expect(response.body.id).toBeDefined();
    });

    it('returns startTime and endTime as the instants that were requested', async () => {
      const room = await seedRoom(app);

      const response = await post(
        bookingPayload(room.id, ist('09:00'), ist('10:00')),
      ).expect(201);

      expect(response.body.startTime).toBe(
        new Date(ist('09:00')).toISOString(),
      );
      expect(new Date(response.body.startTime).getUTCHours()).toBe(3);
      expect(new Date(response.body.startTime).getUTCMinutes()).toBe(30);
    });
  });

  describe('overlap conflicts', () => {
    it('rejects an identical range with 409', async () => {
      const room = await seedRoom(app);
      await post(bookingPayload(room.id, ist('09:00'), ist('10:00'))).expect(
        201,
      );

      const response = await post(
        bookingPayload(room.id, ist('09:00'), ist('10:00')),
      ).expect(409);

      expect(response.body.error).toBe('ConflictError');
    });

    it.each([
      ['starting inside an existing booking', '09:30', '10:30'],
      ['ending inside an existing booking', '08:30', '09:30'],
      ['fully containing an existing booking', '08:15', '11:00'],
      ['fully contained by an existing booking', '09:15', '09:45'],
    ])('rejects a booking %s', async (_label, start, end) => {
      const room = await seedRoom(app);
      await post(bookingPayload(room.id, ist('09:00'), ist('10:00'))).expect(
        201,
      );

      await post(bookingPayload(room.id, ist(start), ist(end))).expect(409);
    });

    it('allows a booking that starts exactly when another ends', async () => {
      const room = await seedRoom(app);
      await post(bookingPayload(room.id, ist('09:00'), ist('10:00'))).expect(
        201,
      );

      await post(bookingPayload(room.id, ist('10:00'), ist('11:00'))).expect(
        201,
      );
    });

    it('allows a booking that ends exactly when another starts', async () => {
      const room = await seedRoom(app);
      await post(bookingPayload(room.id, ist('09:00'), ist('10:00'))).expect(
        201,
      );

      await post(bookingPayload(room.id, ist('08:00'), ist('09:00'))).expect(
        201,
      );
    });

    it('does not let one room block another', async () => {
      const roomA = await seedRoom(app);
      const roomB = await seedRoom(app);

      await post(bookingPayload(roomA.id, ist('09:00'), ist('10:00'))).expect(
        201,
      );
      await post(bookingPayload(roomB.id, ist('09:00'), ist('10:00'))).expect(
        201,
      );
    });

    it('keeps exactly one booking when many identical requests race', async () => {
      const room = await seedRoom(app);
      const payload = bookingPayload(room.id, ist('09:00'), ist('10:00'));

      const statuses = await Promise.all(
        Array.from({ length: 10 }, () =>
          post(payload).then((response) => response.status),
        ),
      );

      expect(statuses.filter((status) => status === 201)).toHaveLength(1);
      expect(statuses.filter((status) => status === 409)).toHaveLength(9);

      const listed = await request(app.getHttpServer())
        .get('/bookings')
        .expect(200);
      expect(listed.body.total).toBe(1);
    });
  });

  describe('unknown room', () => {
    it('returns 404 for a well-formed id that does not exist', async () => {
      const response = await post(
        bookingPayload(
          '11111111-1111-1111-1111-111111111111',
          ist('09:00'),
          ist('10:00'),
        ),
      ).expect(404);

      expect(response.body.error).toBe('NotFoundError');
    });

    it('returns 404 rather than 400 for an id that is not a uuid', async () => {
      await post(
        bookingPayload('not-a-uuid', ist('09:00'), ist('10:00')),
      ).expect(404);
    });
  });

  describe('validation', () => {
    it('rejects endTime before startTime', async () => {
      const room = await seedRoom(app);

      const response = await post(
        bookingPayload(room.id, ist('11:00'), ist('10:00')),
      ).expect(400);

      expect(response.body).toEqual({
        error: 'ValidationError',
        message: 'startTime must be before endTime',
      });
    });

    it.each([
      ['under 15 minutes', '09:00', '09:10'],
      ['over 4 hours', '09:00', '14:00'],
      ['before opening time', '07:00', '08:00'],
      ['after closing time', '19:00', '20:30'],
    ])('rejects a booking %s', async (_label, start, end) => {
      const room = await seedRoom(app);

      await post(bookingPayload(room.id, ist(start), ist(end))).expect(400);
    });

    it('rejects a weekend booking', async () => {
      const room = await seedRoom(app);
      const saturday = nextSaturday();

      const response = await post(
        bookingPayload(room.id, ist('09:00', saturday), ist('10:00', saturday)),
      ).expect(400);

      expect(response.body.message).toContain('Monday to Friday');
    });

    it('rejects an invalid organizer email', async () => {
      const room = await seedRoom(app);

      await post(
        bookingPayload(room.id, ist('09:00'), ist('10:00'), {
          organizerEmail: 'not-an-email',
        }),
      ).expect(400);
    });

    it('rejects an unparseable timestamp', async () => {
      const room = await seedRoom(app);

      await post(bookingPayload(room.id, 'tomorrow-ish', ist('10:00'))).expect(
        400,
      );
    });
  });

  describe('room timezone decides business hours', () => {
    it('accepts an instant that is 09:00 in Tokyo but 05:30 in Kolkata', async () => {
      const kolkata = await seedRoom(app);
      const tokyo = await seedRoom(app, { timezone: 'Asia/Tokyo' });

      const monday = ist('00:00').slice(0, 10);
      const startTime = `${monday}T00:00:00Z`;
      const endTime = `${monday}T01:00:00Z`;

      await post(bookingPayload(kolkata.id, startTime, endTime)).expect(400);
      await post(bookingPayload(tokyo.id, startTime, endTime)).expect(201);
    });
  });
});
