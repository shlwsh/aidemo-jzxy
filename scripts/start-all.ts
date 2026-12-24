#!/usr/bin/env bun
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';

const ROOT_DIR = path.resolve(import.meta.dir, '..');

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

function isPortOpen(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(800);
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.once('timeout', () => done(false));
  });
}

function prefixPipe(stream: NodeJS.ReadableStream | null, tag: string, isErr = false): void {
  if (!stream) return;
  let buf = '';
  stream.on('data', (chunk: Buffer) => {
    buf += chunk.toString('utf8');
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      if (isErr) {
        process.stderr.write(`${tag} ${line}\n`);
      } else {
        process.stdout.write(`${tag} ${line}\n`);
      }
    }
  });
}

async function waitForPort(port: number, timeoutMs = 20000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await isPortOpen(port)) return true;
    await new Promise((r) => setTimeout(r, 350));
  }
  return false;
}

async function main(): Promise<void> {
  loadRootEnv();

  const rustPort = Number(process.env.RUST_LLM_PORT || 8081);
  const tsPort = Number(process.env.PORT || 8080);
  const dashPort = Number(process.env.DASHBOARD_PORT || 5173);

  // 1. Check PostgreSQL
  const dbUrl = new URL(
    process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/aidemo_smart_route',
  );
  const pgHost = dbUrl.hostname || '127.0.0.1';
  const pgPort = Number(dbUrl.port || 5432);
  const pgOk = await isPortOpen(pgPort, pgHost);
  if (!pgOk) {
    console.warn(`[all] 警告: PostgreSQL (${pgHost}:${pgPort}) 未连通，请先确保数据库已启动。`);
  } else {
    console.log(`[all] PostgreSQL (${pgHost}:${pgPort}) 已就绪`);
  }

  // 2. Ensure Rust llm-gateway binary exists
  const rustBin = path.join(ROOT_DIR, 'target', 'debug', 'llm-gateway');
  if (!existsSync(rustBin)) {
    console.log('[all] 未检测到 target/debug/llm-gateway，正在编译 Rust 网关...');
    const buildRes = spawnSync('cargo', ['build', '-p', 'llm-gateway'], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
    });
    if (buildRes.status !== 0) {
      throw new Error('cargo build -p llm-gateway 失败');
    }
  }

  const children: Array<{ name: string; proc: ChildProcess }> = [];

  const launch = async (
    name: string,
    tag: string,
    port: number,
    cmd: string,
    args: string[],
  ): Promise<void> => {
    if (await isPortOpen(port)) {
      console.log(`${tag} 端口 :${port} 已在运行中，跳过重复启动`);
      return;
    }
    console.log(`${tag} 正在启动 (:${port})...`);
    const proc = spawn(cmd, args, {
      cwd: ROOT_DIR,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    prefixPipe(proc.stdout, tag, false);
    prefixPipe(proc.stderr, tag, true);
    proc.on('exit', (code, signal) => {
      console.log(`${tag} 进程退出 (code=${code ?? 'null'}, signal=${signal ?? 'none'})`);
    });
    children.push({ name, proc });
  };

  await launch('rust-llm', '\x1b[33m[rust-llm]\x1b[0m', rustPort, rustBin, []);
  await waitForPort(rustPort, 15000);

  await launch('ts-gateway', '\x1b[36m[ts-gateway]\x1b[0m', tsPort, 'pnpm', ['dev:server']);
  await launch('dashboard', '\x1b[35m[dashboard]\x1b[0m', dashPort, 'pnpm', ['dev:dashboard']);

  await Promise.all([waitForPort(tsPort, 15000), waitForPort(dashPort, 15000)]);

  console.log('\n============================================================');
  console.log('  AI Gateway 智能路由系统 — 全量服务已就绪');
  console.log(`  • 智能对话入口:   http://127.0.0.1:${dashPort}/chat`);
  console.log(`  • 大模型管理:     http://127.0.0.1:${dashPort}/models`);
  console.log(`  • 智能路由配置:   http://127.0.0.1:${dashPort}/routing/rules`);
  console.log(`  • TS 主网关文档:  http://127.0.0.1:${tsPort}/swagger-ui/`);
  console.log(`  • Rust 网关探活:  http://127.0.0.1:${rustPort}/health`);
  console.log('============================================================\n');

  if (children.length === 0) {
    console.log('[all] 所有服务已在后台运行中，无需阻塞等待。');
    process.exit(0);
  }

  const shutdown = (sig: string) => {
    console.log(`\n[all] 收到 ${sig}，正在优雅停止所有子服务...`);
    for (const c of children) {
      if (!c.proc.killed) {
        c.proc.kill('SIGTERM');
      }
    }
    setTimeout(() => process.exit(0), 600);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  await new Promise(() => {
    // Keep foreground runner alive while child services run
  });
}

main().catch((err) => {
  console.error('[all] Error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
