# Meeting Room Booking Service

A booking API for meeting rooms: room management, bookings with time-window rules,
idempotent creation, cancellation with a grace period, and a utilization report.

NestJS · TypeORM · PostgreSQL 16 · Jest

See [DESIGN.md](./DESIGN.md) for the data model, how overlaps and idempotency are
enforced, and the utilization formula.

---

## Requirements

- Node.js 18+
- Docker (for PostgreSQL)

## Setup

```bash
npm install
cp .env.example .env          # defaults match docker-compose.yml
docker compose up -d --wait   # PostgreSQL on host port 5434
npm run migration:run         # create the schema
```

## Run

```bash
npm run start:dev             # watch mode
npm run build && npm start    # or compiled
```

Listens on `http://localhost:3001`. Verify it is up and connected:

```bash
curl http://localhost:3001/rooms
# []
```

## Tests

```bash
npm run test:all     # everything (135 tests)

npm run test:unit    # 58 unit tests, no database needed
npm run test:e2e     # 77 integration tests, needs Postgres running
```

`test:e2e` creates the `room_booking_test` database automatically and runs
migrations against it, so no manual setup is required beyond having the container
up. It never touches your development database. Integration tests run serially
(`maxWorkers: 1`) because they share one database and truncate between cases.

| Suite | Covers |
|---|---|
| `src/bookings/booking-rules.spec.ts` | overlap, duration, working hours, business hours, timezone handling, cancellation cut-off |
| `src/reports/utilization.spec.ts` | business-hour clipping, per-timezone denominators, divide-by-zero |
| `test/rooms.e2e-spec.ts` | creation, case-insensitive uniqueness, filters |
| `test/bookings.e2e-spec.ts` | happy path, overlap conflicts, concurrency race |
| `test/idempotency.e2e-spec.ts` | replay, concurrent keys, per-organizer scope, restart persistence |
| `test/cancellation.e2e-spec.ts` | grace period, no-op re-cancel, freeing the slot |
| `test/reports.e2e-spec.ts` | clipping, empty rooms, weekend ranges |

---

## API

A ready-to-import Postman collection covering all seven endpoints and their failure
cases lives at [`postman_collection.json`](./postman_collection.json). Import it,
start the service, and run it top-to-bottom — it captures ids between requests and
computes booking dates at request time, so it never goes stale.

All errors share one shape:

```json
{ "error": "ValidationError", "message": "startTime must be before endTime" }
```

### `POST /rooms` → `201`

```json
{ "name": "Aurora", "capacity": 8, "floor": 3, "amenities": ["tv", "whiteboard"] }
```

`name` is unique case-insensitively (`409` on collision), `capacity >= 1`.
Optionally accepts `timezone` (IANA, e.g. `"Asia/Tokyo"`), defaulting to
`DEFAULT_ROOM_TIMEZONE` — see DESIGN.md §8.

### `GET /rooms` → `200`

Optional `minCapacity` (int) and `amenity` (string). Returns an array.

```bash
curl "http://localhost:3001/rooms?minCapacity=6&amenity=tv"
```

### `POST /bookings` → `201`

```json
{
  "roomId": "…",
  "title": "Sprint review",
  "organizerEmail": "alice@example.com",
  "startTime": "2026-08-17T09:00:00+05:30",
  "endTime": "2026-08-17T10:00:00+05:30"
}
```

Rules: `startTime < endTime`, duration 15 minutes to 4 hours, Mon–Fri 08:00–20:00
in the **room's** local time, no overlap with confirmed bookings for that room.

`400` validation · `409` overlap · `404` unknown room. Returns `status: "confirmed"`.

Back-to-back bookings are allowed — ranges are half-open, so `09:00–10:00` and
`10:00–11:00` do not conflict.

### `POST /bookings` with `Idempotency-Key` → `201`

```bash
curl -X POST http://localhost:3001/bookings \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: retry-1' \
  -d '{ … }'
```

Replaying a key returns the original booking with no duplicate. Concurrent requests
with one key still create exactly one booking. Keys are scoped **per organizer** and
persisted, so replays survive a process restart. A rejected request does not consume
the key. See DESIGN.md §5.

### `GET /bookings` → `200`

Optional `roomId`, `from`/`to` (ISO-8601), `limit` (default 20, max 100), `offset`.

```json
{ "items": [ … ], "total": 42, "limit": 20, "offset": 0 }
```

### `POST /bookings/{id}/cancel` → `200`

Allowed up to 1 hour before `startTime`; later attempts return `400`. Cancelling an
already-cancelled booking is a no-op returning the existing booking. Cancelled
bookings stop blocking new ones.

### `GET /reports/room-utilization` → `200`

`from` and `to` are both **required**.

```bash
curl "http://localhost:3001/reports/room-utilization?from=2026-08-17T00:00:00Z&to=2026-08-22T00:00:00Z"
```

```json
[ { "roomId": "…", "roomName": "Aurora", "totalBookingHours": 12.5, "utilizationPercent": 0.45 } ]
```

`utilizationPercent` is a **fraction** (`0.45` = 45%), matching the brief. Bookings
partially overlapping the range are clipped; rooms with no bookings appear with
zeros. See DESIGN.md §7.

---

## Configuration

Set in `.env` (see `.env.example`):

| Variable | Default | Notes |
|---|---|---|
| `PORT` | `3001` | |
| `DB_HOST` | `127.0.0.1` | IPv4 literal — Node may resolve `localhost` to `::1`, which Docker does not publish |
| `DB_PORT` | `5434` | Matches `docker-compose.yml` |
| `DB_USER` / `DB_PASSWORD` | `app` / `app` | |
| `DB_NAME` | `room_booking` | Overridden to `room_booking_test` by the e2e suite |
| `DB_LOGGING` | `false` | `true` echoes every SQL statement |
| `DB_POOL_MAX` | `20` | Connection pool size |
| `DB_STATEMENT_TIMEOUT_MS` | `15000` | Bounds how long a query may wait, so a stalled idempotent request cannot block its peers indefinitely |
| `DEFAULT_ROOM_TIMEZONE` | `Asia/Kolkata` | Fallback for rooms created without one |

Business rules (business hours, duration bounds, cancellation grace period,
pagination defaults) are constants in `src/config/app.config.ts` rather than
environment variables, so validation and the utilization report cannot disagree
about them.

## Migrations

```bash
npm run migration:run              # apply
npm run migration:revert           # roll back the newest
npm run typeorm -- migration:show  # list
```

```
src/database/migrations/
  001-create-rooms.ts              class CreateRooms1786579200000
  002-create-bookings.ts           class CreateBookings1786665600000
  003-create-idempotency-keys.ts   class CreateIdempotencyKeys1786752000000
```

Files are numbered sequentially so the folder reads in execution order. **The
class names keep their millisecond timestamps deliberately** — TypeORM derives a
migration's order from `parseInt(className.substr(-13))` and throws
`"migration name is wrong"` if that is not a number, so a class named
`CreateRooms001` would break startup. Filenames play no part in ordering, which is
why they are free to be readable. When adding a migration, keep both: a sequential
filename and a timestamped class.

`synchronize` is permanently disabled. The schema depends on the `btree_gist`
extension and an `EXCLUDE` constraint, neither of which TypeORM's schema
synchroniser can express — it would drop the constraint that makes overlap
prevention correct. Details in DESIGN.md §2.

## Project layout

Each feature is the same five files, in the order a request travels:

```
rooms/
  dto.ts                request shapes (validation) + response shape
  rooms.controller.ts   routes only
  rooms.service.ts      business rules
  rooms.repository.ts   all SQL
  rooms.module.ts       wiring
  room.entity.ts        table definition

bookings/               same five, plus:
  booking-rules.ts      pure time rules (no DB) — unit tested
  booking-rules.spec.ts

reports/                same five, plus:
  utilization.ts        pure utilization maths (no DB) — unit tested
  utilization.spec.ts

common/
  errors.ts             domain errors + Postgres error helpers
  exception.filter.ts   turns any error into { error, message }
config/
  app.config.ts         business-rule constants
  database.config.ts    connection options (app + CLI + tests)
database/migrations/    001, 002, 003
test/                   integration suites + harness
```
