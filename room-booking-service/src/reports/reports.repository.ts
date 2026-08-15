import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { Room } from '../rooms/room.entity';

export interface RoomBookedHours {
  roomId: string;
  roomName: string;
  timezone: string;
  bookedHours: number;
}

@Injectable()
export class ReportsRepository {
  constructor(
    @InjectRepository(Room)
    private readonly rooms: Repository<Room>,
  ) {}

  async bookedHoursByRoom(from: Date, to: Date): Promise<RoomBookedHours[]> {
    const rows: Array<Record<string, string>> = await this.rooms.query(
      `
      SELECT
        r."id"       AS "roomId",
        r."name"     AS "roomName",
        r."timezone" AS "timezone",
        COALESCE(SUM(
          EXTRACT(EPOCH FROM (
            LEAST(b."endTime", $2::timestamptz)
            - GREATEST(b."startTime", $1::timestamptz)
          ))
        ) FILTER (WHERE b."id" IS NOT NULL), 0) / 3600.0 AS "bookedHours"
      FROM "rooms" r
      LEFT JOIN "bookings" b
             ON b."roomId"    = r."id"
            AND b."status"    = 'confirmed'
            AND b."startTime" < $2::timestamptz
            AND b."endTime"   > $1::timestamptz
      GROUP BY r."id", r."name", r."timezone"
      ORDER BY r."name" ASC
      `,
      [from, to],
    );

    return rows.map((row) => ({
      roomId: row.roomId,
      roomName: row.roomName,
      timezone: row.timezone,
      bookedHours: Number(row.bookedHours),
    }));
  }
}
