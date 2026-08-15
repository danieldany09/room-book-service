import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddIdempotencyRequest1786838400000 implements MigrationInterface {
  name = 'AddIdempotencyRequest1786838400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "idempotency_keys"
        ADD COLUMN "requestRoomId"    uuid,
        ADD COLUMN "requestStartTime" timestamptz,
        ADD COLUMN "requestEndTime"   timestamptz
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "idempotency_keys"
        DROP COLUMN "requestRoomId",
        DROP COLUMN "requestStartTime",
        DROP COLUMN "requestEndTime"
    `);
  }
}
