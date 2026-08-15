import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { isUUID } from 'class-validator';
import { EntityManager, Repository } from 'typeorm';

import { Booking, IdempotencyKey } from './booking.entity';

export interface NewBooking {
  roomId: string;
  title: string;
  organizerEmail: string;
  startTime: Date;
  endTime: Date;
}

export interface ClaimedRequest {
  roomId: string;
  startTime: Date;
  endTime: Date;
}

export interface BookingFilters {
  roomId?: string;
  from?: Date;
  to?: Date;
  limit: number;
  offset: number;
}

@Injectable()
export class BookingsRepository {
  constructor(
    @InjectRepository(Booking)
    private readonly repository: Repository<Booking>,
    @InjectRepository(IdempotencyKey)
    private readonly keys: Repository<IdempotencyKey>,
  ) {}

  private scoped(manager?: EntityManager): Repository<Booking> {
    return manager ? manager.getRepository(Booking) : this.repository;
  }

  async hasConfirmedOverlap(
    roomId: string,
    startTime: Date,
    endTime: Date,
    manager?: EntityManager,
  ): Promise<boolean> {
    const count = await this.scoped(manager)
      .createQueryBuilder('booking')
      .where('booking.roomId = :roomId', { roomId })
      .andWhere('booking.status = :status', { status: 'confirmed' })
      .andWhere(
        `tstzrange(booking."startTime", booking."endTime", '[)') && tstzrange(:startTime, :endTime, '[)')`,
        { startTime, endTime },
      )
      .getCount();

    return count > 0;
  }

  async lockRoom(roomId: string, manager: EntityManager): Promise<void> {
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [roomId]);
  }

  async insert(data: NewBooking, manager?: EntityManager): Promise<Booking> {
    const repository = this.scoped(manager);

    return repository.save(
      repository.create({ ...data, status: 'confirmed', cancelledAt: null }),
    );
  }

  async findById(id: string): Promise<Booking | null> {
    if (!isUUID(id)) {
      return null;
    }

    return this.repository.findOne({ where: { id } });
  }

  async list(filters: BookingFilters): Promise<[Booking[], number]> {
    const query = this.repository.createQueryBuilder('booking');

    if (filters.roomId !== undefined) {
      query.andWhere('booking.roomId = :roomId', { roomId: filters.roomId });
    }

    if (filters.from !== undefined) {
      query.andWhere('booking.endTime > :from', { from: filters.from });
    }
    if (filters.to !== undefined) {
      query.andWhere('booking.startTime < :to', { to: filters.to });
    }

    return query
      .orderBy('booking.startTime', 'ASC')
      .addOrderBy('booking.id', 'ASC')
      .skip(filters.offset)
      .take(filters.limit)
      .getManyAndCount();
  }

  async cancelIfConfirmed(id: string): Promise<Booking | null> {
    const result = await this.repository.update(
      { id, status: 'confirmed' },
      { status: 'cancelled', cancelledAt: new Date() },
    );

    return result.affected ? this.findById(id) : null;
  }

  async claimKey(
    key: string,
    organizerEmail: string,
    request: ClaimedRequest,
    manager: EntityManager,
  ): Promise<void> {
    await manager.getRepository(IdempotencyKey).insert({
      key,
      organizerEmail,
      bookingId: null,
      requestRoomId: request.roomId,
      requestStartTime: request.startTime,
      requestEndTime: request.endTime,
    });
  }

  async attachKeyToBooking(
    key: string,
    organizerEmail: string,
    bookingId: string,
    manager: EntityManager,
  ): Promise<void> {
    await manager
      .getRepository(IdempotencyKey)
      .update({ key, organizerEmail }, { bookingId });
  }

  async findKey(
    key: string,
    organizerEmail: string,
  ): Promise<IdempotencyKey | null> {
    return this.keys.findOne({ where: { key, organizerEmail } });
  }
}
