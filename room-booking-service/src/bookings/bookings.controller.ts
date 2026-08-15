import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';

import { BookingsService } from './bookings.service';
import {
  BookingResponse,
  CreateBookingDto,
  ListBookingsQuery,
  PaginatedBookings,
} from './dto';

@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookingsService: BookingsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body() dto: CreateBookingDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<BookingResponse> {
    return this.bookingsService.create(
      dto,
      idempotencyKey?.trim() || undefined,
    );
  }

  @Get()
  list(@Query() query: ListBookingsQuery): Promise<PaginatedBookings> {
    return this.bookingsService.list(query);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@Param('id') id: string): Promise<BookingResponse> {
    return this.bookingsService.cancel(id);
  }
}
