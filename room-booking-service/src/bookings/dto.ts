import { Transform, Type } from 'class-transformer';
import {
  IsEmail,
  IsISO8601,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { PAGINATION } from '../config/app.config';
import { BookingStatus } from './booking.entity';

export class CreateBookingDto {
  @IsString()
  @IsNotEmpty()
  roomId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(320)
  organizerEmail: string;

  @IsISO8601()
  startTime: string;

  @IsISO8601()
  endTime: string;
}

export class ListBookingsQuery {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  roomId?: string;

  @IsOptional()
  @IsISO8601()
  from?: string;

  @IsOptional()
  @IsISO8601()
  to?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PAGINATION.maxLimit)
  limit: number = PAGINATION.defaultLimit;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset: number = 0;
}

export interface BookingResponse {
  id: string;
  roomId: string;
  title: string;
  organizerEmail: string;
  startTime: string;
  endTime: string;
  status: BookingStatus;
  cancelledAt: string | null;
  createdAt: string;
}

export interface PaginatedBookings {
  items: BookingResponse[];
  total: number;
  limit: number;
  offset: number;
}
