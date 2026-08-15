import { Injectable } from '@nestjs/common';

import { parseInstant } from '../bookings/booking-rules';
import { ValidationError } from '../common/errors';
import { RoomUtilizationQuery, RoomUtilizationResponse } from './dto';
import { ReportsRepository } from './reports.repository';
import { businessHoursBetween, roundTo, utilizationRatio } from './utilization';

@Injectable()
export class ReportsService {
  constructor(private readonly reports: ReportsRepository) {}

  async roomUtilization(
    query: RoomUtilizationQuery,
  ): Promise<RoomUtilizationResponse[]> {
    const from = parseInstant(query.from, 'from', 'utc');
    const to = parseInstant(query.to, 'to', 'utc');

    if (from.getTime() >= to.getTime()) {
      throw new ValidationError('from must be before to');
    }

    const rows = await this.reports.bookedHoursByRoom(from, to);

    return rows.map((row) => {
      const businessHours = businessHoursBetween(from, to, row.timezone);

      return {
        roomId: row.roomId,
        roomName: row.roomName,
        totalBookingHours: roundTo(row.bookedHours, 2),
        utilizationPercent: roundTo(
          utilizationRatio(row.bookedHours, businessHours),
          4,
        ),
      };
    });
  }
}
