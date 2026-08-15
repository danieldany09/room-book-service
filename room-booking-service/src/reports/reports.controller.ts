import { Controller, Get, Query } from '@nestjs/common';

import { RoomUtilizationQuery, RoomUtilizationResponse } from './dto';
import { ReportsService } from './reports.service';

@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('room-utilization')
  roomUtilization(
    @Query() query: RoomUtilizationQuery,
  ): Promise<RoomUtilizationResponse[]> {
    return this.reportsService.roomUtilization(query);
  }
}
