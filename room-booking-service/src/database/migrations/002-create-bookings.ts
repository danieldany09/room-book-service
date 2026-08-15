import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateBookings1786665600000 implements MigrationInterface {
  name = 'CreateBookings1786665600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS btree_gist`);

    await queryRunner.query(`
      CREATE TABLE "bookings" (
        "id"             uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
        "roomId"         uuid         NOT NULL REFERENCES "rooms"("id") ON DELETE RESTRICT,
        "title"          varchar(200) NOT NULL,
        "organizerEmail" varchar(320) NOT NULL,
        "startTime"      timestamptz  NOT NULL,
        "endTime"        timestamptz  NOT NULL,
        "status"         varchar(16)  NOT NULL DEFAULT 'confirmed',
        "cancelledAt"    timestamptz,
        "createdAt"      timestamptz  NOT NULL DEFAULT now(),
        "updatedAt"      timestamptz  NOT NULL DEFAULT now(),
        CONSTRAINT "chk_bookings_status"     CHECK ("status" IN ('confirmed', 'cancelled')),
        CONSTRAINT "chk_bookings_time_order" CHECK ("startTime" < "endTime")
      )
    `);

    await queryRunner.query(`
      ALTER TABLE "bookings"
        ADD CONSTRAINT "ux_bookings_no_overlap"
        EXCLUDE USING gist (
          "roomId" WITH =,
          tstzrange("startTime", "endTime", '[)') WITH &&
        ) WHERE ("status" = 'confirmed')
    `);

    await queryRunner.query(`
      CREATE INDEX "ix_bookings_room_start" ON "bookings" ("roomId", "startTime")
    `);
    await queryRunner.query(`
      CREATE INDEX "ix_bookings_start" ON "bookings" ("startTime")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "bookings"`);
  }
}
