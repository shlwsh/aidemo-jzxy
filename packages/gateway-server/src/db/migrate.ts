import '../env.js';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDbConnection } from './client.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function runMigrations(databaseUrl?: string): Promise<void> {
  const { pool } = createDbConnection(databaseUrl);
  try {
    const migrationsDir = path.resolve(__dirname, '../../migrations');
    const files = (await readdir(migrationsDir))
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of files) {
      const sql = await readFile(path.join(migrationsDir, file), 'utf8');
      await pool.query(sql);
    }
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runMigrations()
    .then(() => {
      console.log('[db:migrate] Smart route schema and seed data applied successfully.');
      process.exit(0);
    })
    .catch((err: unknown) => {
      console.error('[db:migrate] Migration failed:', err);
      process.exit(1);
    });
}
