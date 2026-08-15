import { DataSource } from 'typeorm';

import { buildDataSourceOptions } from '../src/config/database.config';

const TEST_DB = process.env.TEST_DB_NAME ?? 'room_booking_test';

export default async function globalSetup(): Promise<void> {
  const admin = new DataSource(
    buildDataSourceOptions({ ...process.env, DB_NAME: 'postgres' }),
  );
  await admin.initialize();

  const existing = await admin.query(
    'SELECT 1 FROM pg_database WHERE datname = $1',
    [TEST_DB],
  );
  if (existing.length === 0) {
    await admin.query(`CREATE DATABASE "${TEST_DB}"`);
  }

  await admin.destroy();

  const testDb = new DataSource(
    buildDataSourceOptions({ ...process.env, DB_NAME: TEST_DB }),
  );
  await testDb.initialize();
  await testDb.runMigrations();
  await testDb.destroy();
}
