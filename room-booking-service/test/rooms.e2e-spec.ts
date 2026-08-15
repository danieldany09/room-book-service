import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';

import { createTestApp, truncateAll } from './utils/test-app';

describe('Rooms (e2e)', () => {
  let app: INestApplication;

  const postRoom = (body: object) =>
    request(app.getHttpServer()).post('/rooms').send(body);
  const getRooms = (query: Record<string, string> = {}) =>
    request(app.getHttpServer()).get('/rooms').query(query);

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await truncateAll(app);
  });

  describe('POST /rooms', () => {
    it('creates a room and returns it with an id', async () => {
      const response = await postRoom({
        name: 'Aurora',
        capacity: 8,
        floor: 3,
        amenities: ['tv', 'whiteboard'],
      }).expect(201);

      expect(response.body).toMatchObject({
        name: 'Aurora',
        capacity: 8,
        floor: 3,
        amenities: ['tv', 'whiteboard'],
      });
      expect(response.body.id).toBeDefined();
    });

    it('defaults amenities to an empty array', async () => {
      const response = await postRoom({
        name: 'Plain',
        capacity: 2,
        floor: 1,
      }).expect(201);

      expect(response.body.amenities).toEqual([]);
    });

    it('rejects a duplicate name', async () => {
      await postRoom({ name: 'Aurora', capacity: 4, floor: 1 }).expect(201);

      await postRoom({ name: 'Aurora', capacity: 4, floor: 1 }).expect(409);
    });

    it('treats names as unique case-insensitively', async () => {
      await postRoom({ name: 'Aurora', capacity: 4, floor: 1 }).expect(201);

      const response = await postRoom({
        name: 'AURORA',
        capacity: 4,
        floor: 1,
      }).expect(409);

      expect(response.body.error).toBe('ConflictError');
    });

    it('creates only one room when identical names race', async () => {
      const statuses = await Promise.all(
        Array.from({ length: 8 }, () =>
          postRoom({ name: 'Contended', capacity: 4, floor: 1 }).then(
            (response) => response.status,
          ),
        ),
      );

      expect(statuses.filter((status) => status === 201)).toHaveLength(1);

      const listed = await getRooms().expect(200);
      expect(listed.body).toHaveLength(1);
    });

    it.each([
      ['a whitespace-only name', { name: '   ', capacity: 4, floor: 1 }],
      ['capacity below 1', { name: 'Zero', capacity: 0, floor: 1 }],
      ['a missing capacity', { name: 'NoCapacity', floor: 1 }],
      ['a missing floor', { name: 'NoFloor', capacity: 4 }],
      ['an unknown property', { name: 'Typo', capcity: 4, floor: 1 }],
      [
        'an invalid timezone',
        { name: 'Zoned', capacity: 4, floor: 1, timezone: 'Mars/Olympus' },
      ],
    ])('rejects %s', async (_label, body) => {
      const response = await postRoom(body).expect(400);

      expect(response.body.error).toBe('ValidationError');
    });

    it('accepts an explicit IANA timezone', async () => {
      const response = await postRoom({
        name: 'Tokyo Room',
        capacity: 4,
        floor: 1,
        timezone: 'Asia/Tokyo',
      }).expect(201);

      expect(response.body.timezone).toBe('Asia/Tokyo');
    });
  });

  describe('GET /rooms', () => {
    beforeEach(async () => {
      await postRoom({
        name: 'Aurora',
        capacity: 8,
        floor: 3,
        amenities: ['tv', 'whiteboard'],
      });
      await postRoom({
        name: 'Bolt',
        capacity: 4,
        floor: 1,
        amenities: ['whiteboard'],
      });
      await postRoom({
        name: 'Cosmos',
        capacity: 20,
        floor: 5,
        amenities: ['tv', 'vc'],
      });
      await postRoom({ name: 'Dune', capacity: 2, floor: 1, amenities: [] });
    });

    const names = (body: Array<{ name: string }>) =>
      body.map((room) => room.name);

    it('returns every room when no filters are given', async () => {
      const response = await getRooms().expect(200);

      expect(names(response.body)).toEqual([
        'Aurora',
        'Bolt',
        'Cosmos',
        'Dune',
      ]);
    });

    it('filters by minCapacity', async () => {
      const response = await getRooms({ minCapacity: '5' }).expect(200);

      expect(names(response.body)).toEqual(['Aurora', 'Cosmos']);
    });

    it('filters by amenity', async () => {
      const response = await getRooms({ amenity: 'whiteboard' }).expect(200);

      expect(names(response.body)).toEqual(['Aurora', 'Bolt']);
    });

    it('applies both filters together', async () => {
      const response = await getRooms({
        minCapacity: '10',
        amenity: 'tv',
      }).expect(200);

      expect(names(response.body)).toEqual(['Cosmos']);
    });

    it('returns an empty array when nothing matches', async () => {
      const response = await getRooms({ amenity: 'sauna' }).expect(200);

      expect(response.body).toEqual([]);
    });

    it.each([
      ['a non-numeric minCapacity', { minCapacity: 'abc' }],
      ['a minCapacity below 1', { minCapacity: '0' }],
      ['an unknown query parameter', { bogus: '1' }],
    ])('rejects %s', async (_label, query) => {
      await getRooms(query as Record<string, string>).expect(400);
    });
  });
});
