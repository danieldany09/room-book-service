import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateIdempotencyKeys1786752000000 implements MigrationInterface {
  name = 'CreateIdempotencyKeys1786752000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "idempotency_keys" (
        "id"             uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
        "key"            varchar(255) NOT NULL,
        "organizerEmail" varchar(320) NOT NULL,
        "bookingId"      uuid         REFERENCES "bookings"("id") ON DELETE CASCADE,
        "createdAt"      timestamptz  NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "ux_idempotency_key_organizer"
        ON "idempotency_keys" ("organizerEmail", "key")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "idempotency_keys"`);
  }
}
