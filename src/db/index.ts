import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

function buildPoolConfig(): PoolConfig {
  const sqlHost = process.env['SQL_HOST']?.trim();
  const sqlUser = process.env['SQL_USER']?.trim();
  const sqlDbName = process.env['SQL_DB_NAME']?.trim();

  // Prefer managed Cloud SQL environment credentials when present
  if (sqlHost && sqlUser && sqlDbName) {
    const useSsl = process.env['SQL_SSL']?.trim().toLowerCase() === 'true';
    return {
      host: sqlHost,
      user: sqlUser,
      password: process.env['SQL_PASSWORD'],
      database: sqlDbName,
      ssl: useSsl ? { rejectUnauthorized: true } : undefined,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 15_000,
    };
  }

  const databaseUrl = process.env['DATABASE_URL']?.trim();
  const isProd = process.env['NODE_ENV'] === 'production';

  if (databaseUrl) {
    return {
      connectionString: databaseUrl,
      ssl: isProd && !databaseUrl.includes('localhost') && !databaseUrl.includes('127.0.0.1')
        ? { rejectUnauthorized: true }
        : undefined,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 15_000,
    };
  }

  return {
    host: sqlHost,
    user: sqlUser,
    password: process.env['SQL_PASSWORD'],
    database: sqlDbName,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
  };
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool(buildPoolConfig());

    global._postgresPool.on('error', (err) => {
      // Log error code only to avoid leaking connection strings or credentials
      const code = (err as { code?: string })?.code ?? 'DB_POOL_ERROR';
      console.error(`Unexpected SQL pool client error (${code}).`);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });

export async function checkDbHealth(): Promise<boolean> {
  try {
    const active = createPool();
    await active.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}

export async function closeDbPool(): Promise<void> {
  if (global._postgresPool) {
    const active = global._postgresPool;
    global._postgresPool = undefined;
    await active.end();
  }
}

