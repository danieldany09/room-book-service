import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';

import {
  bookingPayload,
  createTestApp,
  insertBookingDirectly,
  ist,
  seedRoom,
  truncateAll,
} from './utils/test-app';

describe('Booking cancellation (e2e)', () => {
  let app: INestApplication;

  const cancel = (id: string) =>
    request(app.getHttpServer()).post(`/bookings/${id}/cancel`).send();
  const createBooking = (body: object) =>
    request(app.getHttpServer()).post('/bookings').send(body);

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await truncateAll(app);
  });

  describe('happy path', () => {
    it('cancels a booking that is far enough away', async () => {
      const room = await seedRoom(app);
      const booking = await createBooking(
        bookingPayload(room.id, ist('09:00'), ist('10:00')),
      ).expect(201);

      const response = await cancel(booking.body.id).expect(200);

      expect(response.body.status).toBe('cancelled');
      expect(response.body.cancelledAt).not.toBeNull();
      expect(response.body.id).toBe(booking.body.id);
    });

    it('is a no-op when the booking is already cancelled', async () => {
      const room = await seedRoom(app);
      const booking = await createBooking(
        bookingPayload(room.id, ist('09:00'), ist('10:00')),
      ).expect(201);

      const first = await cancel(booking.body.id).expect(200);
      const second = await cancel(booking.body.id).expect(200);

      expect(second.body.status).toBe('cancelled');
      expect(second.body.cancelledAt).toBe(first.body.cancelledAt);
    });

    it('writes only once when two cancels race', async () => {
      const room = await seedRoom(app);
      const booking = await createBooking(
        bookingPayload(room.id, ist('09:00'), ist('10:00')),
      ).expect(201);

      const [a, b] = await Promise.all([
        cancel(booking.body.id),
        cancel(booking.body.id),
      ]);

      expect(a.status).toBe(200);
      expect(b.status).toBe(200);
      expect(a.body.cancelledAt).toBe(b.body.cancelledAt);
    });
  });

  describe('the grace period', () => {
    it.each([10, 30, 59])(
      'refuses to cancel a booking starting in %i minutes',
      async (startsInMinutes) => {
        const room = await seedRoom(app);
        const id = await insertBookingDirectly(app, {
          roomId: room.id,
          startsInMinutes,
          durationMinutes: 1,
        });

        const response = await cancel(id).expect(400);

        expect(response.body.error).toBe('ValidationError');
        expect(response.body.message).toContain('60 minutes before it starts');
      },
    );

    it.each([61, 120])(
      'allows cancelling a booking starting in %i minutes',
      async (startsInMinutes) => {
        const room = await seedRoom(app);
        const id = await insertBookingDirectly(app, {
          roomId: room.id,
          startsInMinutes,
          durationMinutes: 1,
        });

        const response = await cancel(id).expect(200);
        expect(response.body.status).toBe('cancelled');
      },
    );

    it('refuses to cancel a booking that has already started', async () => {
      const room = await seedRoom(app);
      const id = await insertBookingDirectly(app, {
        roomId: room.id,
        startsInMinutes: -30,
        durationMinutes: 60,
      });

      await cancel(id).expect(400);
    });

    it('still treats an already-cancelled booking past the cut-off as a no-op', async () => {
      const room = await seedRoom(app);
      const id = await insertBookingDirectly(app, {
        roomId: room.id,
        startsInMinutes: 10,
        durationMinutes: 1,
        status: 'cancelled',
      });

      const response = await cancel(id).expect(200);
      expect(response.body.status).toBe('cancelled');
    });
  });

  describe('cancelled bookings free the slot', () => {
    it('lets a new booking reuse a cancelled booking’s time range', async () => {
      const room = await seedRoom(app);
      const payload = bookingPayload(room.id, ist('09:00'), ist('10:00'));

      const booking = await createBooking(payload).expect(201);
      await createBooking(payload).expect(409);

      await cancel(booking.body.id).expect(200);

      const replacement = await createBooking(payload).expect(201);
      expect(replacement.body.id).not.toBe(booking.body.id);
    });
  });

  describe('unknown bookings', () => {
    it('returns 404 for an id that does not exist', async () => {
      const response = await cancel(
        '11111111-1111-1111-1111-111111111111',
      ).expect(404);

      expect(response.body.error).toBe('NotFoundError');
    });

    it('returns 404 for an id that is not a uuid', async () => {
      await cancel('not-a-uuid').expect(404);
    });
  });
});
