import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRooms1786579200000 implements MigrationInterface {
  name = 'CreateRooms1786579200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "rooms" (
        "id"        uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
        "name"      varchar(120) NOT NULL,
        "capacity"  integer      NOT NULL,
        "floor"     integer      NOT NULL,
        "amenities" text[]       NOT NULL DEFAULT '{}',
        "timezone"  varchar(64)  NOT NULL,
        "createdAt" timestamptz  NOT NULL DEFAULT now(),
        "updatedAt" timestamptz  NOT NULL DEFAULT now(),
        CONSTRAINT "chk_rooms_capacity_positive" CHECK ("capacity" >= 1)
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "ux_rooms_name_lower" ON "rooms" (LOWER("name"))
    `);

    await queryRunner.query(`
      CREATE INDEX "ix_rooms_amenities" ON "rooms" USING GIN ("amenities")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "rooms"`);
  }
}
