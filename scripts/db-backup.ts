#!/usr/bin/env bun
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT_DIR = path.resolve(import.meta.dir, '..');
const DATABASE_DIR = path.join(ROOT_DIR, 'database');

function loadRootEnv(): void {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!existsSync(envPath)) return;
  const content = readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

interface PgConnInfo {
  host: string;
  port: string;
  user: string;
  password: string;
  database: string;
}

function parseDatabaseUrl(rawUrl: string): PgConnInfo {
  const u = new URL(rawUrl);
  const database = u.pathname.replace(/^\/+/, '');
  if (!database) {
    throw new Error(`DATABASE_URL 缺少数据库名称: ${rawUrl}`);
  }
  return {
    host: u.hostname || '127.0.0.1',
    port: u.port || '5432',
    user: decodeURIComponent(u.username || 'postgres'),
    password: decodeURIComponent(u.password || ''),
    database,
  };
}

function runPgCmd(cmd: string, args: string[], password: string): string {
  const res = spawnSync(cmd, args, {
    env: { ...process.env, PGPASSWORD: password },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (res.status !== 0) {
    const stderr = (res.stderr || '').trim();
    const stdout = (res.stdout || '').trim();
    throw new Error(`${cmd} 执行失败 (exit=${res.status}): ${stderr || stdout}`);
  }
  return (res.stdout || '').trim();
}

function getPgVersionTag(conn: PgConnInfo): string {
  const raw = runPgCmd(
    'psql',
    [
      '-h',
      conn.host,
      '-p',
      conn.port,
      '-U',
      conn.user,
      '-d',
      conn.database,
      '-tAc',
      'SHOW server_version;',
    ],
    conn.password,
  );
  const match = raw.match(/(\d+(?:\.\d+)?)/);
  const ver = match ? match[1] : 'unknown';
  return `pg-${ver}`;
}

function formatTimestamp(now: Date): string {
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    '_',
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds()),
  ].join('');
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function listDumpFilesSortedDesc(dir: string): Array<{ file: string; fullPath: string; mtimeMs: number }> {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.dump'))
    .map((file) => {
      const fullPath = path.join(dir, file);
      const st = statSync(fullPath);
      return { file, fullPath, mtimeMs: st.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs || b.file.localeCompare(a.file));
}

function doBackup(conn: PgConnInfo, keepCount: number): void {
  const versionTag = getPgVersionTag(conn);
  const versionDir = path.join(DATABASE_DIR, versionTag);
  mkdirSync(versionDir, { recursive: true });

  const now = new Date();
  let fileName = `${conn.database}_${formatTimestamp(now)}.dump`;
  let outPath = path.join(versionDir, fileName);
  if (existsSync(outPath)) {
    const ms = String(now.getMilliseconds()).padStart(3, '0');
    fileName = `${conn.database}_${formatTimestamp(now)}_${ms}.dump`;
    outPath = path.join(versionDir, fileName);
  }

  console.log(`[db:backup] 开始二进制全量备份数据库 ${conn.database} (${versionTag})...`);
  runPgCmd(
    'pg_dump',
    [
      '-h',
      conn.host,
      '-p',
      conn.port,
      '-U',
      conn.user,
      '-d',
      conn.database,
      '-Fc',
      '--no-owner',
      '--no-privileges',
      '-f',
      outPath,
    ],
    conn.password,
  );

  const size = statSync(outPath).size;
  if (size === 0) {
    unlinkSync(outPath);
    throw new Error('备份文件为空，已自动中止');
  }
  console.log(`[db:backup] 备份成功: ${path.relative(ROOT_DIR, outPath)} (${formatBytes(size)})`);

  // Prune older dumps, keeping only the latest `keepCount` (default 3)
  const allDumps = listDumpFilesSortedDesc(versionDir);
  if (allDumps.length > keepCount) {
    const toRemove = allDumps.slice(keepCount);
    for (const item of toRemove) {
      unlinkSync(item.fullPath);
      console.log(`[db:backup] 清理过期备份: ${path.relative(ROOT_DIR, item.fullPath)}`);
    }
  }

  const remaining = listDumpFilesSortedDesc(versionDir);
  console.log(
    `[db:backup] 当前保留最近 ${remaining.length}/${keepCount} 份备份 (${versionTag}):`,
  );
  for (const r of remaining) {
    console.log(`  - ${path.relative(ROOT_DIR, r.fullPath)}`);
  }
}

function findLatestBackup(versionTag: string): string | null {
  const versionDir = path.join(DATABASE_DIR, versionTag);
  const inVersion = listDumpFilesSortedDesc(versionDir);
  if (inVersion.length > 0) {
    return inVersion[0]!.fullPath;
  }

  // Fallback: scan all pg-* subdirectories under database/
  if (!existsSync(DATABASE_DIR)) return null;
  const all: Array<{ file: string; fullPath: string; mtimeMs: number }> = [];
  for (const entry of readdirSync(DATABASE_DIR)) {
    const full = path.join(DATABASE_DIR, entry);
    if (statSync(full).isDirectory()) {
      all.push(...listDumpFilesSortedDesc(full));
    }
  }
  all.sort((a, b) => b.mtimeMs - a.mtimeMs || b.file.localeCompare(a.file));
  return all[0]?.fullPath ?? null;
}

async function doRestore(conn: PgConnInfo, explicitFile?: string): Promise<void> {
  const versionTag = getPgVersionTag(conn);
  const targetFile = explicitFile
    ? path.resolve(ROOT_DIR, explicitFile)
    : findLatestBackup(versionTag);

  if (!targetFile || !existsSync(targetFile)) {
    throw new Error(
      explicitFile
        ? `指定的备份文件不存在: ${explicitFile}`
        : `未在 database/${versionTag}/ 下找到可恢复的 .dump 备份文件`,
    );
  }

  const size = statSync(targetFile).size;
  console.log(
    `[db:restore] 正在恢复数据库 ${conn.database} (${versionTag}) ← ${path.relative(ROOT_DIR, targetFile)} (${formatBytes(size)})...`,
  );

  runPgCmd(
    'pg_restore',
    [
      '-h',
      conn.host,
      '-p',
      conn.port,
      '-U',
      conn.user,
      '-d',
      conn.database,
      '--clean',
      '--if-exists',
      '--no-owner',
      '--no-privileges',
      '--single-transaction',
      targetFile,
    ],
    conn.password,
  );

  const tablesCount = runPgCmd(
    'psql',
    [
      '-h',
      conn.host,
      '-p',
      conn.port,
      '-U',
      conn.user,
      '-d',
      conn.database,
      '-tAc',
      "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';",
    ],
    conn.password,
  );
  console.log(`[db:restore] 恢复完成，当前 public 表数量: ${tablesCount}`);

  // Best-effort refresh gateway cache if server is running
  const port = process.env.PORT || '8080';
  try {
    const resp = await fetch(`http://127.0.0.1:${port}/api/smart-route/matrix/refresh`, {
      method: 'POST',
      signal: AbortSignal.timeout(3000),
    });
    if (resp.ok) {
      console.log(`[db:restore] 已通知网关 (:${port}) 刷新内存缓存`);
    }
  } catch {
    // Gateway may not be running; ignore silently
  }
}

async function main(): Promise<void> {
  loadRootEnv();
  const action = process.argv[2];
  const argFile = process.argv[3];
  const databaseUrl =
    process.env.DATABASE_URL ||
    'postgres://postgres:postgres@127.0.0.1:5432/aidemo_smart_route';
  const keepCount = Math.max(1, Number(process.env.DB_BACKUP_KEEP_COUNT || '3'));
  const conn = parseDatabaseUrl(databaseUrl);

  if (action === 'backup') {
    doBackup(conn, keepCount);
  } else if (action === 'restore') {
    await doRestore(conn, argFile);
  } else {
    console.error('Usage: bun scripts/db-backup.ts <backup|restore> [dumpFilePath]');
    process.exit(1);
  }
}

main().catch((err: unknown) => {
  console.error('[db:backup/restore] Error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
