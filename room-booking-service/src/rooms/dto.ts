import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateRoomDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @IsInt()
  @Min(1, { message: 'capacity must be at least 1' })
  capacity: number;

  @IsInt()
  floor: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  amenities?: string[];

  @IsOptional()
  @IsString()
  timezone?: string;
}

export class ListRoomsQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  minCapacity?: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  amenity?: string;
}

export interface RoomResponse {
  id: string;
  name: string;
  capacity: number;
  floor: number;
  amenities: string[];
  timezone: string;
  createdAt: string;
}
