import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import {
  ConflictError,
  NotFoundError,
  ValidationError,
  isExclusionViolation,
  isUniqueViolation,
} from '../common/errors';
import { MAX_IDEMPOTENCY_KEY_LENGTH } from '../config/app.config';
import { Room } from '../rooms/room.entity';
import { RoomsRepository } from '../rooms/rooms.repository';
import {
  assertCancellable,
  assertValidBookingWindow,
  parseInstant,
} from './booking-rules';
import { Booking, IdempotencyKey } from './booking.entity';
import { BookingsRepository } from './bookings.repository';
import {
  BookingResponse,
  CreateBookingDto,
  ListBookingsQuery,
  PaginatedBookings,
} from './dto';

const OVERLAP_MESSAGE =
  'The room is already booked for part of the requested time range';

interface ResolvedRequest {
  room: Room;
  startTime: Date;
  endTime: Date;
}

function claimsSameBooking(
  claimed: IdempotencyKey,
  resolved: ResolvedRequest,
): boolean {
  if (claimed.requestRoomId === null) {
    return true;
  }

  return (
    claimed.requestRoomId === resolved.room.id &&
    claimed.requestStartTime?.getTime() === resolved.startTime.getTime() &&
    claimed.requestEndTime?.getTime() === resolved.endTime.getTime()
  );
}

function toBookingResponse(booking: Booking): BookingResponse {
  return {
    id: booking.id,
    roomId: booking.roomId,
    title: booking.title,
    organizerEmail: booking.organizerEmail,
    startTime: booking.startTime.toISOString(),
    endTime: booking.endTime.toISOString(),
    status: booking.status,
    cancelledAt: booking.cancelledAt?.toISOString() ?? null,
    createdAt: booking.createdAt.toISOString(),
  };
}

@Injectable()
export class BookingsService {
  constructor(
    private readonly bookings: BookingsRepository,
    private readonly rooms: RoomsRepository,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async create(
    dto: CreateBookingDto,
    idempotencyKey?: string,
  ): Promise<BookingResponse> {
    if (!idempotencyKey) {
      const resolved = await this.resolveRequest(dto);

      return this.dataSource.transaction((manager) =>
        this.insertBooking(dto, resolved, manager),
      );
    }

    if (idempotencyKey.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
      throw new ValidationError(
        `Idempotency-Key must be ${MAX_IDEMPOTENCY_KEY_LENGTH} characters or fewer`,
      );
    }

    return this.createIdempotently(dto, idempotencyKey);
  }

  private async createIdempotently(
    dto: CreateBookingDto,
    idempotencyKey: string,
  ): Promise<BookingResponse> {
    const resolved = await this.resolveRequest(dto);

    try {
      return await this.dataSource.transaction(async (manager) => {
        await this.bookings.claimKey(
          idempotencyKey,
          dto.organizerEmail,
          {
            roomId: resolved.room.id,
            startTime: resolved.startTime,
            endTime: resolved.endTime,
          },
          manager,
        );

        const booking = await this.insertBooking(dto, resolved, manager);

        await this.bookings.attachKeyToBooking(
          idempotencyKey,
          dto.organizerEmail,
          booking.id,
          manager,
        );

        return booking;
      });
    } catch (error) {
      if (!isUniqueViolation(error, 'ux_idempotency_key_organizer')) {
        throw error;
      }

      const claimed = await this.bookings.findKey(
        idempotencyKey,
        dto.organizerEmail,
      );
      const existing = claimed?.bookingId
        ? await this.bookings.findById(claimed.bookingId)
        : null;

      if (!claimed || !existing) {
        throw new ConflictError(
          'A request with this Idempotency-Key is already in progress',
        );
      }

      if (!claimsSameBooking(claimed, resolved)) {
        throw new ConflictError(
          `Idempotency-Key "${idempotencyKey}" was already used for a different booking ` +
            `(room ${claimed.requestRoomId} from ${claimed.requestStartTime?.toISOString()} ` +
            `to ${claimed.requestEndTime?.toISOString()}). Use a new key.`,
        );
      }

      return toBookingResponse(existing);
    }
  }

  private async resolveRequest(
    dto: CreateBookingDto,
    manager?: EntityManager,
  ): Promise<ResolvedRequest> {
    const room = await this.rooms.findById(dto.roomId, manager);
    if (!room) {
      throw new NotFoundError(`Room "${dto.roomId}" does not exist`);
    }

    const startTime = parseInstant(dto.startTime, 'startTime', room.timezone);
    const endTime = parseInstant(dto.endTime, 'endTime', room.timezone);

    assertValidBookingWindow(startTime, endTime, room.timezone);

    return { room, startTime, endTime };
  }

  private async insertBooking(
    dto: CreateBookingDto,
    resolved: ResolvedRequest,
    manager: EntityManager,
  ): Promise<BookingResponse> {
    const { room, startTime, endTime } = resolved;

    await this.bookings.lockRoom(room.id, manager);

    if (
      await this.bookings.hasConfirmedOverlap(
        room.id,
        startTime,
        endTime,
        manager,
      )
    ) {
      throw new ConflictError(OVERLAP_MESSAGE);
    }

    try {
      const booking = await this.bookings.insert(
        {
          roomId: room.id,
          title: dto.title.trim(),
          organizerEmail: dto.organizerEmail,
          startTime,
          endTime,
        },
        manager,
      );

      return toBookingResponse(booking);
    } catch (error) {
      if (isExclusionViolation(error)) {
        throw new ConflictError(OVERLAP_MESSAGE);
      }
      throw error;
    }
  }

  async list(query: ListBookingsQuery): Promise<PaginatedBookings> {
    const [items, total] = await this.bookings.list({
      roomId: query.roomId,
      from: query.from ? parseInstant(query.from, 'from', 'utc') : undefined,
      to: query.to ? parseInstant(query.to, 'to', 'utc') : undefined,
      limit: query.limit,
      offset: query.offset,
    });

    return {
      items: items.map(toBookingResponse),
      total,
      limit: query.limit,
      offset: query.offset,
    };
  }

  async cancel(id: string): Promise<BookingResponse> {
    const booking = await this.bookings.findById(id);
    if (!booking) {
      throw new NotFoundError(`Booking "${id}" does not exist`);
    }

    if (booking.status === 'cancelled') {
      return toBookingResponse(booking);
    }

    assertCancellable(booking.startTime, new Date());

    const cancelled = await this.bookings.cancelIfConfirmed(id);
    if (cancelled) {
      return toBookingResponse(cancelled);
    }

    const current = await this.bookings.findById(id);
    if (!current) {
      throw new NotFoundError(`Booking "${id}" does not exist`);
    }

    return toBookingResponse(current);
  }
}
