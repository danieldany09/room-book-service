import { Injectable } from '@nestjs/common';
import { IANAZone } from 'luxon';

import {
  ConflictError,
  ValidationError,
  isUniqueViolation,
} from '../common/errors';
import { defaultRoomTimezone } from '../config/app.config';
import { CreateRoomDto, ListRoomsQuery, RoomResponse } from './dto';
import { Room } from './room.entity';
import { RoomsRepository } from './rooms.repository';

function toRoomResponse(room: Room): RoomResponse {
  return {
    id: room.id,
    name: room.name,
    capacity: room.capacity,
    floor: room.floor,
    amenities: room.amenities ?? [],
    timezone: room.timezone,
    createdAt: room.createdAt.toISOString(),
  };
}

@Injectable()
export class RoomsService {
  constructor(private readonly rooms: RoomsRepository) {}

  async create(dto: CreateRoomDto): Promise<RoomResponse> {
    const name = dto.name.trim();
    const timezone = dto.timezone ?? defaultRoomTimezone();

    if (!IANAZone.isValidZone(timezone)) {
      throw new ValidationError(
        'timezone must be a valid IANA timezone (e.g. "Asia/Kolkata")',
      );
    }

    if (await this.rooms.existsByNameInsensitive(name)) {
      throw new ConflictError(`A room named "${name}" already exists.`);
    }

    try {
      const room = await this.rooms.insert({
        name,
        capacity: dto.capacity,
        floor: dto.floor,
        amenities: dto.amenities ?? [],
        timezone,
      });

      return toRoomResponse(room);
    } catch (error) {
      if (isUniqueViolation(error, 'ux_rooms_name_lower')) {
        throw new ConflictError(`A room named "${name}" already exists.`);
      }
      throw error;
    }
  }

  async list(query: ListRoomsQuery): Promise<RoomResponse[]> {
    const rooms = await this.rooms.list({
      minCapacity: query.minCapacity,
      amenity: query.amenity,
    });

    return rooms.map(toRoomResponse);
  }
}
