import { config as loadEnv } from 'dotenv';
import { DataSource, DataSourceOptions } from 'typeorm';

loadEnv();

export function buildDataSourceOptions(
  env: NodeJS.ProcessEnv = process.env,
): DataSourceOptions {
  return {
    type: 'postgres',
    host: env.DB_HOST ?? '127.0.0.1',
    port: Number(env.DB_PORT ?? 5434),
    username: env.DB_USER ?? 'app',
    password: env.DB_PASSWORD ?? 'app',
    database: env.DB_NAME ?? 'room_booking',

    synchronize: false,

    logging: env.DB_LOGGING === 'true',

    extra: {
      max: Number(env.DB_POOL_MAX ?? 20),
      statement_timeout: Number(env.DB_STATEMENT_TIMEOUT_MS ?? 15_000),
    },

    entities: [__dirname + '/../**/*.entity{.ts,.js}'],
    migrations: [__dirname + '/../database/migrations/*{.ts,.js}'],
  };
}

export default new DataSource(buildDataSourceOptions());
