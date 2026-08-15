import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';

import {
  bookingPayload,
  createTestApp,
  ist,
  seedRoom,
  truncateAll,
} from './utils/test-app';

describe('Idempotent booking creation (e2e)', () => {
  let app: INestApplication;

  const post = (body: object, key?: string) => {
    const call = request(app.getHttpServer()).post('/bookings');

    if (key) {
      call.set('Idempotency-Key', key);
    }

    return call.send(body);
  };

  const totalBookings = async () => {
    const response = await request(app.getHttpServer())
      .get('/bookings')
      .expect(200);

    return response.body.total;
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

  it('returns the same booking when a key is replayed', async () => {
    const room = await seedRoom(app);
    const payload = bookingPayload(room.id, ist('09:00'), ist('10:00'));

    const first = await post(payload, 'key-alpha').expect(201);
    const replay = await post(payload, 'key-alpha').expect(201);

    expect(replay.body.id).toBe(first.body.id);
    expect(await totalBookings()).toBe(1);
  });

  it('creates no duplicates when requests with one key arrive concurrently', async () => {
    const room = await seedRoom(app);
    const payload = bookingPayload(room.id, ist('09:00'), ist('10:00'));

    const responses = await Promise.all(
      Array.from({ length: 10 }, () => post(payload, 'key-beta')),
    );

    const ids = new Set(responses.map((response) => response.body.id));
    expect(ids.size).toBe(1);
    expect(await totalBookings()).toBe(1);
  });

  it('scopes keys per organizer, so two organizers may reuse one key', async () => {
    const room = await seedRoom(app);

    const alice = await post(
      bookingPayload(room.id, ist('09:00'), ist('10:00'), {
        organizerEmail: 'alice@example.com',
      }),
      'shared-key',
    ).expect(201);

    const bob = await post(
      bookingPayload(room.id, ist('11:00'), ist('12:00'), {
        organizerEmail: 'bob@example.com',
      }),
      'shared-key',
    ).expect(201);

    expect(alice.body.id).not.toBe(bob.body.id);
    expect(await totalBookings()).toBe(2);
  });

  it('treats the organizer email case-insensitively', async () => {
    const room = await seedRoom(app);
    const slot = [ist('09:00'), ist('10:00')] as const;

    const first = await post(
      bookingPayload(room.id, ...slot, { organizerEmail: 'alice@example.com' }),
      'case-key',
    ).expect(201);

    const replay = await post(
      bookingPayload(room.id, ...slot, { organizerEmail: 'Alice@Example.com' }),
      'case-key',
    ).expect(201);

    expect(replay.body.id).toBe(first.body.id);
    expect(await totalBookings()).toBe(1);
  });

  it('stores the organizer email normalised', async () => {
    const room = await seedRoom(app);

    const response = await post(
      bookingPayload(room.id, ist('09:00'), ist('10:00'), {
        organizerEmail: '  Alice@Example.COM  ',
      }),
    ).expect(201);

    expect(response.body.organizerEmail).toBe('alice@example.com');
  });

  describe('a key is bound to the booking it created', () => {
    it('rejects reuse of a key for a different time', async () => {
      const room = await seedRoom(app);

      await post(
        bookingPayload(room.id, ist('09:00'), ist('10:00')),
        'bound-key',
      ).expect(201);

      const response = await post(
        bookingPayload(room.id, ist('14:00'), ist('15:00')),
        'bound-key',
      ).expect(409);

      expect(response.body.error).toBe('ConflictError');
      expect(response.body.message).toContain('different booking');
      expect(await totalBookings()).toBe(1);
    });

    it('rejects reuse of a key for a different room', async () => {
      const roomA = await seedRoom(app);
      const roomB = await seedRoom(app);
      const slot = [ist('09:00'), ist('10:00')] as const;

      await post(bookingPayload(roomA.id, ...slot), 'room-key').expect(201);
      await post(bookingPayload(roomB.id, ...slot), 'room-key').expect(409);

      expect(await totalBookings()).toBe(1);
    });

    it('still replays when only the title differs', async () => {
      const room = await seedRoom(app);
      const slot = [ist('09:00'), ist('10:00')] as const;

      const first = await post(
        bookingPayload(room.id, ...slot, { title: 'Standup' }),
        'title-key',
      ).expect(201);

      const replay = await post(
        bookingPayload(room.id, ...slot, { title: 'Standup (edited)' }),
        'title-key',
      ).expect(201);

      expect(replay.body.id).toBe(first.body.id);
      expect(replay.body.title).toBe('Standup');
    });

    it('accepts the second booking under a different key', async () => {
      const room = await seedRoom(app);

      await post(
        bookingPayload(room.id, ist('09:00'), ist('10:00')),
        'key-one',
      ).expect(201);
      await post(
        bookingPayload(room.id, ist('14:00'), ist('15:00')),
        'key-two',
      ).expect(201);

      expect(await totalBookings()).toBe(2);
    });
  });

  it('rejects a key longer than the column allows', async () => {
    const room = await seedRoom(app);

    const response = await post(
      bookingPayload(room.id, ist('09:00'), ist('10:00')),
      'k'.repeat(300),
    ).expect(400);

    expect(response.body.error).toBe('ValidationError');
  });

  it('treats a blank key header as no key at all', async () => {
    const room = await seedRoom(app);
    const payload = bookingPayload(room.id, ist('09:00'), ist('10:00'));

    await post(payload, '   ').expect(201);
    await post(payload, '   ').expect(409);
  });

  it('leaves the key reusable after a rejected request', async () => {
    const room = await seedRoom(app);

    await post(
      bookingPayload(room.id, ist('09:00'), ist('09:05')),
      'key-gamma',
    ).expect(400);

    await post(
      bookingPayload(room.id, ist('09:00'), ist('10:00')),
      'key-gamma',
    ).expect(201);

    expect(await totalBookings()).toBe(1);
  });

  it('still enforces overlap rules when a different key is used', async () => {
    const room = await seedRoom(app);
    const payload = bookingPayload(room.id, ist('09:00'), ist('10:00'));

    await post(payload, 'key-one').expect(201);

    await post(payload, 'key-two').expect(409);
  });

  it('behaves like an ordinary request when no key is supplied', async () => {
    const room = await seedRoom(app);
    const payload = bookingPayload(room.id, ist('09:00'), ist('10:00'));

    await post(payload).expect(201);
    await post(payload).expect(409);
  });

  it('persists the key so a replay survives a process restart', async () => {
    const room = await seedRoom(app);
    const payload = bookingPayload(room.id, ist('09:00'), ist('10:00'));

    const first = await post(payload, 'key-restart').expect(201);

    const rebuilt = await createTestApp();

    try {
      const replay = await request(rebuilt.getHttpServer())
        .post('/bookings')
        .set('Idempotency-Key', 'key-restart')
        .send(payload)
        .expect(201);

      expect(replay.body.id).toBe(first.body.id);
    } finally {
      await rebuilt.close();
    }

    expect(await totalBookings()).toBe(1);
  });
});
