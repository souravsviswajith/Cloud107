import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const isDbConfigured = Boolean(
  process.env.SQL_HOST && process.env.SQL_DB_NAME && process.env.SQL_USER,
);

export const createPool = () => {
  if (!isDbConfigured) {
    return null;
  }
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

function createMockDb(): NodePgDatabase<typeof schema> {
  const noOp = {
    findMany: async () => [],
    findFirst: async () => null,
    findUnique: async () => null,
    create: async (d: { data?: Record<string, unknown> }) => d?.data ?? {},
    update: async (d: { data?: Record<string, unknown> }) => d?.data ?? {},
    delete: async () => ({}),
  };
  return new Proxy({} as NodePgDatabase<typeof schema>, {
    get: (_, prop) => {
      if (prop === 'query') {
        return new Proxy({}, { get: () => noOp });
      }
      if (prop === 'execute') {
        return async () => [];
      }
      return () => ({
        from: () => ({
          where: () => ({ limit: async () => [] }),
          limit: async () => [],
          then: (resolve: (v: unknown[]) => void) => Promise.resolve([]).then(resolve),
        }),
        values: () => ({
          returning: async () => [],
          then: (resolve: (v: unknown[]) => void) => Promise.resolve([]).then(resolve),
        }),
        set: () => ({
          where: () => ({
            returning: async () => [],
            then: (resolve: (v: unknown[]) => void) => Promise.resolve([]).then(resolve),
          }),
        }),
        where: async () => [],
      });
    },
  });
}

let dbInstance: NodePgDatabase<typeof schema>;
try {
  const pool = createPool();
  if (pool) {
    dbInstance = drizzle(pool, { schema });
  } else {
    console.warn('[AI Studio] Database not configured — using in-memory mock');
    dbInstance = createMockDb();
  }
} catch {
  console.warn('[AI Studio] Database not connected — using in-memory mock');
  dbInstance = createMockDb();
}

export const db = dbInstance;
