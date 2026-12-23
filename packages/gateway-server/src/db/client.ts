import { Pool } from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from './schema.js';

export type GatewayDb = NodePgDatabase<typeof schema>;

export interface DbConnection {
  readonly pool: Pool;
  readonly db: GatewayDb;
}

export function createDbConnection(databaseUrl?: string): DbConnection {
  const connectionString =
    databaseUrl ??
    process.env.DATABASE_URL ??
    'postgres://postgres:postgres@127.0.0.1:5432/aidemo_smart_route';

  const pool = new Pool({
    connectionString,
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });

  const db = drizzle(pool, { schema });
  return { pool, db };
}
