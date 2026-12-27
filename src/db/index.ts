import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

const SSL_MODES = ['disable', 'verify-full'] as const;
type SslMode = (typeof SSL_MODES)[number];

declare global {
  var _postgresPool: Pool | undefined;
}

function getSslMode(): SslMode {
  const configuredMode = process.env.PGSSLMODE;
  const mode = configuredMode ?? (process.env.NODE_ENV === 'production' ? 'verify-full' : 'disable');
  if (mode !== 'disable' && mode !== 'verify-full') {
    throw new Error('PGSSLMODE must be "verify-full" or "disable".');
  }
  if (process.env.NODE_ENV === 'production' && mode !== 'verify-full') {
    throw new Error('PGSSLMODE must be "verify-full" in production.');
  }
  return mode;
}

function getPoolMax(): number {
  const configuredMax = process.env.PG_POOL_MAX;
  if (configuredMax === undefined) return 5;

  const max = Number(configuredMax);
  if (!Number.isInteger(max) || max < 1 || max > 50) {
    throw new Error('PG_POOL_MAX must be a whole number between 1 and 50.');
  }
  return max;
}

export const createPool = (): Pool => {
  if (!global._postgresPool) {
    const connectionString = process.env.DATABASE_URL?.trim();
    if (!connectionString) {
      throw new Error('DATABASE_URL must contain the PostgreSQL connection string.');
    }

    let databaseUrl: URL;
    try {
      databaseUrl = new URL(connectionString);
    } catch {
      throw new Error('DATABASE_URL must be a valid PostgreSQL connection string.');
    }
    if (
      (databaseUrl.protocol !== 'postgres:' && databaseUrl.protocol !== 'postgresql:') ||
      !databaseUrl.hostname ||
      databaseUrl.pathname.length < 2
    ) {
      throw new Error('DATABASE_URL must include a PostgreSQL host and database name.');
    }

    const sslMode = getSslMode();
    global._postgresPool = new Pool({
      connectionString,
      ssl: sslMode === 'verify-full' ? { rejectUnauthorized: true } : false,
      max: getPoolMax(),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
      maxLifetimeSeconds: 1_800,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle PostgreSQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
