import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { isUUID } from 'class-validator';
import { EntityManager, Repository } from 'typeorm';

import { Room } from './room.entity';

export interface NewRoom {
  name: string;
  capacity: number;
  floor: number;
  amenities: string[];
  timezone: string;
}

export interface RoomFilters {
  minCapacity?: number;
  amenity?: string;
}

@Injectable()
export class RoomsRepository {
  constructor(
    @InjectRepository(Room)
    private readonly repository: Repository<Room>,
  ) {}

  async existsByNameInsensitive(name: string): Promise<boolean> {
    const count = await this.repository
      .createQueryBuilder('room')
      .where('LOWER(room.name) = LOWER(:name)', { name })
      .getCount();

    return count > 0;
  }

  async insert(data: NewRoom): Promise<Room> {
    return this.repository.save(this.repository.create(data));
  }

  async findById(id: string, manager?: EntityManager): Promise<Room | null> {
    if (!isUUID(id)) {
      return null;
    }

    const repository = manager ? manager.getRepository(Room) : this.repository;

    return repository.findOne({ where: { id } });
  }

  async list(filters: RoomFilters): Promise<Room[]> {
    const query = this.repository.createQueryBuilder('room');

    if (filters.minCapacity !== undefined) {
      query.andWhere('room.capacity >= :minCapacity', {
        minCapacity: filters.minCapacity,
      });
    }

    if (filters.amenity !== undefined) {
      query.andWhere('room.amenities @> ARRAY[:amenity]::text[]', {
        amenity: filters.amenity,
      });
    }

    return query.orderBy('room.name', 'ASC').getMany();
  }
}
