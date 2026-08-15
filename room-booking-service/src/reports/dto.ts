import { IsISO8601 } from 'class-validator';

export class RoomUtilizationQuery {
  @IsISO8601()
  from: string;

  @IsISO8601()
  to: string;
}

export interface RoomUtilizationResponse {
  roomId: string;
  roomName: string;
  totalBookingHours: number;
  utilizationPercent: number;
}
