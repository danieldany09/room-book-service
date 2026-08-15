# Design

NestJS + TypeORM + PostgreSQL 16.

The guiding decision throughout: **the database owns the hard invariants.** Overlap
prevention and idempotency are both correctness properties under concurrency, and
neither can be guaranteed by application code that reads and then writes. Service
code still performs friendly pre-checks so callers get readable errors on the
common path, but the constraint is always the actual guarantee.

---

## 1. Layering

```
HTTP  →  controller  →  service  →  repository  →  Postgres
                          ↑
                    pure rule modules
```

| Layer | Responsibility | Never does |
|---|---|---|
| Controller | Bind route, let `ValidationPipe` build the DTO, delegate | Business rules |
| Service | Business rules, orchestration, error translation | Write SQL / touch a QueryBuilder |
| Repository | All SQL for one aggregate | Decide policy |
| `booking-rules.ts`, `utilization.ts` | Pure functions of their arguments | Touch DB, Nest, or HTTP |

The pure rule modules exist so the time logic — the fiddliest part of the brief —
is testable without a database. They import nothing from Nest and nothing from
TypeORM.

Every feature is the same five files, named after the layer they belong to:

```
dto.ts  ->  controller  ->  service  ->  repository        (+ entity, module)
```

`BookingsService` injects the `DataSource` directly to open the transaction that
idempotent creation needs. An earlier version wrapped it in a `TransactionRunner`
provider to keep TypeORM out of the service, but the service already handles an
`EntityManager`, so the wrapper hid nothing and only added a file.

---

## 2. Data model

### `rooms`

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` PK | `gen_random_uuid()` |
| `name` | `varchar(120)` | Unique case-insensitively |
| `capacity` | `integer` | `CHECK (capacity >= 1)` |
| `floor` | `integer` | |
| `amenities` | `text[]` | GIN indexed |
| `timezone` | `varchar(64)` | IANA zone; see Assumptions |
| `createdAt` / `updatedAt` | `timestamptz` | |

```sql
CREATE UNIQUE INDEX ux_rooms_name_lower ON rooms (LOWER(name));
CREATE INDEX ix_rooms_amenities ON rooms USING GIN (amenities);
```

Case-insensitive uniqueness lives in a functional index rather than a service-level
`SELECT`, because two concurrent creates can both pass that check.

### `bookings`

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` PK | |
| `roomId` | `uuid` | FK → `rooms(id)` `ON DELETE RESTRICT` |
| `title` | `varchar(200)` | |
| `organizerEmail` | `varchar(320)` | |
| `startTime` / `endTime` | `timestamptz` | Absolute instants |
| `status` | `varchar(16)` | `CHECK (status IN ('confirmed','cancelled'))` |
| `cancelledAt` | `timestamptz` | Null until cancelled |

Also `CHECK ("startTime" < "endTime")` — redundant with the service rule by design,
so no future code path (a bulk import, a manual fix) can write a backwards booking.

`timestamptz` stores an absolute instant. "08:00–20:00" is a *wall-clock* rule, so
instants are converted into the room's timezone before the rule is applied. The
same UTC instant is legal for a Tokyo room and illegal for a Kolkata one.

### `idempotency_keys`

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` PK | |
| `key` | `varchar(255)` | Value of the `Idempotency-Key` header |
| `organizerEmail` | `varchar(320)` | Scope — see §5 |
| `bookingId` | `uuid` | FK → `bookings(id)` `ON DELETE CASCADE` |
| `createdAt` | `timestamptz` | |

```sql
CREATE UNIQUE INDEX ux_idempotency_key_organizer
  ON idempotency_keys ("organizerEmail", "key");
```

### Migrations, not `synchronize`

`synchronize` is permanently off. It cannot express `CREATE EXTENSION btree_gist`
or an `EXCLUDE` constraint, so it would silently drop the very thing that makes
overlap prevention correct. All schema changes go through migrations, including in
the test database.

```
src/database/migrations/
  001-create-rooms.ts              class CreateRooms1786579200000
  002-create-bookings.ts           class CreateBookings1786665600000
  003-create-idempotency-keys.ts   class CreateIdempotencyKeys1786752000000
```

Filenames are sequential so the directory reads in execution order. The class
names keep millisecond timestamps because TypeORM derives ordering from
`parseInt(className.substr(-13))` and throws if it is not a number — a class named
`CreateRooms001` fails at startup. Filenames do not affect ordering, so they are
free to be readable while the classes satisfy the framework.

**No pre/post deploy split.** That convention separates backward-compatible
changes that run before new code ships (add a nullable column) from destructive
cleanup that runs after it is live (drop the old column), enabling zero-downtime
expand/contract deploys. All three migrations here are initial schema creation and
must run before the service accepts traffic, so there is nothing for a "post"
phase to hold. Worth noting that folders alone would not implement the split
either: TypeORM resolves its migration glob into a single timestamp-ordered pass,
so genuine phases need two configs and two run commands. Left flat until a
migration actually needs to run after deploy.

---

## 3. How overlaps are prevented

A `SELECT` for conflicts followed by an `INSERT` is a check-then-act race: two
concurrent requests both see a free slot and both insert. No amount of service-layer
care fixes this. Postgres has an exact tool for it:

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE bookings
  ADD CONSTRAINT ux_bookings_no_overlap
  EXCLUDE USING gist (
    "roomId" WITH =,
    tstzrange("startTime", "endTime", '[)') WITH &&
  ) WHERE ("status" = 'confirmed');
```

Three parts, each load-bearing:

- **`btree_gist`** supplies the gist operator class for `uuid`, letting one
  constraint combine "same room" (`=`) with "overlapping range" (`&&`).
- **`'[)'` half-open ranges** mean a booking ending at 10:00 and one starting at
  10:00 do **not** conflict. With `'[]'` the service would reject every
  back-to-back meeting.
- **`WHERE (status = 'confirmed')`** is a partial predicate, so cancelled rows
  leave the index entirely. This is how "cancelled bookings must not block new
  bookings" is satisfied — not by filtering in application code.

The service additionally runs `hasConfirmedOverlap()`, which mirrors the constraint
exactly (same half-open ranges, same status filter). That exists purely to return a
clear `409` message on the ordinary path. When it loses a race, the insert raises
SQLSTATE `23P01` and the service maps that to the same `409`.

**Verified:** 20 simultaneous identical requests produce exactly one stored row —
all 20 pass the pre-check, so the constraint is demonstrably what prevents the
duplicate.

---

## 4. Error handling

Every response uses one shape:

```json
{ "error": "ValidationError", "message": "startTime must be before endTime" }
```

Services throw plain domain errors that know nothing about HTTP beyond a status
number — `ValidationError` (400), `NotFoundError` (404), `ConflictError` (409).
They import nothing from Nest, which is what lets them be unit-tested without an
HTTP stack.

A single global filter (`DomainExceptionFilter`) is the only place that touches the
response, and it normalises three sources into that one contract:

| Source | Handling |
|---|---|
| `DomainError` | Uses its own `status` and `code` |
| `HttpException` | Status mapped to a name; `ValidationPipe`'s `string[]` messages joined into one sentence |
| Anything else | `500 InternalServerError`, real error logged server-side, nothing internal leaked |

Because the filter catches everything, even framework-generated failures conform —
an unknown route returns `{"error":"NotFoundError","message":"Cannot GET /nope"}`.

Postgres error codes are translated at the service boundary: `23505` (unique) →
`409`, `23P01` (exclusion) → `409`. A driver error never escapes as a 500.

---

## 5. How idempotency works

`POST /bookings` honours an `Idempotency-Key` header. The key row and the booking
row are written **in one transaction**, and the key is claimed **before** the
booking is inserted.

```
BEGIN
  INSERT INTO idempotency_keys (key, organizerEmail)   -- may block or conflict
  ... validate, check overlap, INSERT INTO bookings ...
  UPDATE idempotency_keys SET bookingId = <new booking>
COMMIT
```

**The ordering is the whole design.** If the booking were inserted first, two
concurrent same-key requests would both reach the booking insert and the second
would collide with the *overlap* constraint — returning `409 overlap` instead of
replaying the first booking. Claiming the key first means the second request
blocks on `ux_idempotency_key_organizer` before it can attempt any booking.

On a unique violation (`23505`) the service reads the stored `bookingId` and
returns that booking.

Two properties follow from committing both rows together:

- **A failed request does not burn the key.** If validation rejects the booking,
  the transaction rolls back and the claim disappears, so the same key can be
  retried with a corrected payload. Committing the claim separately would poison
  the key permanently.
- **A crash cannot leave a key reserved with no booking.** There is no window in
  which one exists without the other.

**Key scope is `(organizerEmail, key)`** — the brief's suggested simplification,
documented here as required. Two organizers may independently use `"retry-1"`
without colliding.

Scoping per organizer rather than globally is deliberate. A global key namespace
means one client's `"retry-1"` returns *another* client's booking — a cross-tenant
leak plus a silently lost write — and real callers do send keys like `1`, `retry`
and `test`. Per-organizer scoping makes that collision impossible; the blast radius
of a poorly chosen key is the organizer's own requests. `organizerEmail` is already
in every request body, so the namespace costs nothing extra.

Because the email *is* the namespace, it is normalised (trimmed and lowercased) at
the DTO boundary. Without that, `Alice@x.com` and `alice@x.com` are two organizers,
and the same person replaying one key would get two bookings.

Two trade-offs remain. A key is meaningless across organizers, so a gateway
retrying on behalf of a different organizer would not deduplicate. And
`organizerEmail` is an unauthenticated body field — this service has no auth — so it
is a *claimed* identity, not a verified one. With authentication, the scope should
be the authenticated account id rather than anything the caller supplies.

**Replays return `201`**, the same status as the original. The brief specifies the
booking that comes back but not the status code, and one code path is simpler than
branching. `200` would be equally defensible.

**A key is bound to the booking it created.** When the key is claimed we also
record `requestRoomId`, `requestStartTime` and `requestEndTime`. On replay those
are compared against the incoming request:

| Replay | Result |
|---|---|
| Same room and time range | `201` with the original booking |
| Different room or time range | `409`, naming what the key was originally used for |

Without this, a key reused for a *different* booking returned the first one with
`201` — the caller sees success while the booking it asked for is silently
discarded. That is worse than an error, because nothing surfaces the loss. The
brief only defines behaviour for *identical* requests, so this goes beyond it, but
the silent-loss failure mode is bad enough to be worth closing.

Only the three fields that *identify* a booking are compared, not the whole
payload. A corrected title still replays rather than being rejected, which keeps
the common retry case working. A full body hash would be stricter and cheaper to
store, but when it fires an opaque digest mismatch tells an operator nothing —
these columns say exactly what differed.

Rows written before this was added carry nulls and are treated as matching, since
there is nothing to compare them against.

---

## 6. How concurrency is handled

No application-level locks, no retry loops, no polling. Three distinct races, each
resolved by the database:

| Race | Mechanism | Result |
|---|---|---|
| Two bookings for the same room and time | `EXCLUDE` constraint | One `201`, rest `409` |
| Two rooms with the same name | `UNIQUE INDEX` on `LOWER(name)` | One `201`, rest `409` |
| Two requests with the same idempotency key | `UNIQUE INDEX`, second blocks on the index | One booking, both get it |

The idempotency case relies on documented Postgres behaviour: an insert that
duplicates an *uncommitted* key waits on the holding transaction. If that
transaction commits, the waiter gets `23505` and replays its result. If it rolls
back, the waiter's insert simply succeeds. That is free, correct concurrency
control — we never had to choose between a lock's limitations and a retry loop.

**Cancellation** uses a conditional update rather than read-then-write:

```sql
UPDATE bookings SET status='cancelled', cancelledAt=now()
 WHERE id = $1 AND status = 'confirmed'
```

Two simultaneous cancels therefore produce exactly one write; the loser sees
`affected = 0`, re-reads, and returns the same result. `cancelledAt` is never
overwritten.

### Limitations, stated plainly

- **In-flight requests genuinely block.** While request A holds an uncommitted
  key, B waits at the index. That wait is bounded by a `statement_timeout`
  (default 15s, `DB_STATEMENT_TIMEOUT_MS`) so a stalled request cannot make its
  peers wait indefinitely. On timeout Postgres raises `57014`, which currently
  surfaces as a `500`; mapping it to a `503` would be the natural refinement.
- **Blocking consumes a pooled connection.** Each waiting request holds its
  connection for the duration. The pool is sized at 20 (`DB_POOL_MAX`) to leave
  headroom above the concurrency the tests exercise; a burst larger than the
  pool would queue at the application layer.
- **Overlap serialises per room, not globally.** The gist index locks only
  conflicting ranges, so unrelated rooms never contend — but two requests for the
  same room and overlapping times are serialised by design.
- **`idempotency_keys` grows unboundedly.** Production would age rows out with a
  scheduled job; there is no TTL here.
- **Read-then-write in `cancel()`.** The status is read before the conditional
  update. The update is the authority, so the read is only an optimisation for
  producing `404` and the already-cancelled no-op.

---

## 7. Utilization report

```
utilizationPercent = booked hours in [from, to]  ÷  business hours in [from, to]
```

`GET /reports/room-utilization?from=&to=` — both required.

### Numerator — booked hours, clipped

Computed in SQL so clipping is declarative:

```sql
SELECT r.id, r.name, r.timezone,
       COALESCE(SUM(
         EXTRACT(EPOCH FROM (
           LEAST(b."endTime", $2) - GREATEST(b."startTime", $1)
         ))
       ) FILTER (WHERE b.id IS NOT NULL), 0) / 3600.0 AS "bookedHours"
FROM rooms r
LEFT JOIN bookings b
       ON b."roomId" = r.id
      AND b.status = 'confirmed'
      AND b."startTime" < $2
      AND b."endTime"   > $1
GROUP BY r.id, r.name, r.timezone
ORDER BY r.name;
```

`LEAST`/`GREATEST` do the clipping the brief asks about: a booking starting before
`from` or ending after `to` contributes only its overlapping portion.

The `FILTER` clause is not decoration. **`LEAST`/`GREATEST` ignore NULLs rather
than propagating them**, so on a `LEFT JOIN` miss `GREATEST(NULL, $1)` collapses to
`$1` and the expression degrades to `to - from` — reporting every room with no
bookings as 100% utilised. This shipped briefly and was caught by the "no bookings
in range" test; there is now a named regression test for it.

The `LEFT JOIN` keeps rooms with no bookings in the output at `0` rather than
dropping them.

### Denominator — business hours, per room

`businessHoursBetween(from, to, timezone)` walks **local calendar days**, and for
each Mon–Fri day intersects that day's `08:00–20:00` window with `[from, to]`.

It walks days rather than doing arithmetic on absolute time because business hours
are wall-clock: across a DST transition the same 08:00–20:00 window is a different
number of elapsed hours. Luxon's `set({ hour })` on a local day handles that;
`from + 12h` would not.

**The denominator is per room.** For `Mon 00:00Z → Sat 00:00Z`, a Kolkata room sees
60h (5 × 12) while a Tokyo room sees 59h — its window opens at 09:00 JST on the
first day, losing an hour. A single shared denominator would misreport every room
outside the default zone.

### Formula assumptions

1. **`utilizationPercent` is a fraction, not 0–100.** The brief's example is
   `0.45`, and `3h / 12h` returns `0.25`.
2. **Only `confirmed` bookings count.** Cancelled bookings contribute zero,
   consistent with them not blocking new bookings.
3. **Zero business hours yields `0`, not an error or `NaN`.** A weekend-only range
   has nothing to divide by; `0` is the only sensible answer.
4. **Bookings are clipped to `[from, to]`, not to business hours.** Since bookings
   can only be created inside business hours, the two are equivalent for
   API-created data. Rows inserted directly could in principle exceed 1.0.
5. **`from` must precede `to`** → `400`. The formula is meaningless otherwise.
6. **Bare timestamps in `from`/`to` are read as UTC.** The range spans every room,
   so there is no single room timezone to adopt.
7. **Rounding:** `totalBookingHours` to 2 decimals, `utilizationPercent` to 4.

---

## 8. Assumptions and deliberate choices

| Decision | Reasoning |
|---|---|
| **`rooms.timezone`, optional, defaults to `DEFAULT_ROOM_TIMEZONE`** | The brief's request body has no timezone field, but its rules say "room's local time". Spec-shaped payloads are unaffected; the local-time rule becomes real rather than assumed |
| **Bare ISO timestamps resolve in the room's timezone** | `"2026-08-17T09:00:00"` is ambiguous. `new Date()` would read it in the *server's* zone, so the same request would behave differently on a laptop and in CI. An explicit offset is always honoured as written |
| **Duplicate room name → `409`, not `400`** | A collision with existing state, not a malformed request |
| **Unknown `roomId` → `404` even when not a UUID** | The brief says unknown room is `404`. `@IsUUID()` would make `"abc"` a `400`. The repository returns `null` for malformed ids, which also prevents `22P02` leaking as a `500` |
| **Unknown request fields → `400`** | `forbidNonWhitelisted`. Turns a `capcity` typo into a clear error instead of a silently ignored field. Stricter than the brief requires |
| **Inputs normalised at the DTO boundary** | `organizerEmail` is trimmed and lowercased because it is the idempotency namespace; `name` is trimmed so a whitespace-only name fails validation rather than being stored blank. Normalising once at the edge beats remembering to do it at each call site |
| **`Idempotency-Key` capped at 255 chars → `400`** | Matches the column width. Without the check the insert overflowed `varchar(255)` and the driver error surfaced as a `500` |
| **`GET /bookings` uses overlap semantics for `from`/`to`** | A meeting already under way when the window opens is "in" the range |
| **`GET /bookings` returns cancelled bookings too** | The brief specifies no status filter |
| **`limit` defaults to 20, capped at 100** | The brief asks for `limit`/`offset` but sets no bounds. Our choice |
| **Amenity filter is case-sensitive** | The brief requires case-insensitivity for room *names* only. Exact match also uses the GIN index |
| **Only the brief's seven endpoints exist** | An earlier `GET /health` was removed; `GET /rooms` already proves the service can reach Postgres |
| **`DB_HOST` defaults to `127.0.0.1`** | Node may resolve `localhost` to `::1` while Docker publishes IPv4 only |

---

## 9. Testing strategy

**135 tests: 58 unit, 77 integration.**

Unit tests cover the pure rule modules with no database, so the time logic runs in
milliseconds. Integration tests run against a real `room_booking_test` database
built by the same migrations as production — which matters, because `synchronize`
would omit the `EXCLUDE` constraint and the overlap tests would then pass for the
wrong reason.

The global `ValidationPipe` and exception filter are registered as `APP_PIPE` /
`APP_FILTER` providers inside `AppModule`, so the integration tests inherit the
exact validation and error contract that ships just by importing it. There is no
second copy of that wiring in the test harness to drift out of step.

**On overlap tests.** Overlap is tested at both levels, because the two levels
prove different things.

`rangesOverlap()` in `booking-rules.ts` states the half-open `[start, end)` rule in
plain code and is unit tested across ten cases — identical, starting-inside,
ending-inside, containing, contained, both back-to-back boundaries, fully
disjoint either side, and symmetry. That is the *specification*.

The `EXCLUDE` constraint is the *enforcement*, so the integration suite covers the
same shapes through the API plus a 10-request race that no unit test can express.
Worth being explicit that a passing `rangesOverlap` test would not catch the
constraint being dropped — only the integration tests would.

Test dates are computed relative to today rather than hardcoded, so a fixed date
cannot drift into the past and trip the cancellation cut-off — failing the suite on
a calendar rather than a code change.
