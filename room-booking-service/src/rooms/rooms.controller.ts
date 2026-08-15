import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
} from '@nestjs/common';

import { CreateRoomDto, ListRoomsQuery, RoomResponse } from './dto';
import { RoomsService } from './rooms.service';

@Controller('rooms')
export class RoomsController {
  constructor(private readonly roomsService: RoomsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(@Body() dto: CreateRoomDto): Promise<RoomResponse> {
    return this.roomsService.create(dto);
  }

  @Get()
  list(@Query() query: ListRoomsQuery): Promise<RoomResponse[]> {
    return this.roomsService.list(query);
  }
}
