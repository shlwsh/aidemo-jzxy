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
    socket.setTimeout(600);
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.once('timeout', () => done(false));
  });
}

function findListeningPids(port: number): number[] {
  const pids = new Set<number>();
  const selfPids = new Set([process.pid, process.ppid]);

  // 1. lsof (cleanest PID output for TCP LISTEN on both IPv4/IPv6)
  const lsof = spawnSync('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (lsof.status === 0 && lsof.stdout) {
    for (const token of lsof.stdout.split(/\s+/)) {
      const pid = Number(token.trim());
      if (Number.isInteger(pid) && pid > 1 && !selfPids.has(pid)) {
        pids.add(pid);
      }
    }
  }

  // 2. Fallback: ss -tlnp
  if (pids.size === 0) {
    const ss = spawnSync('ss', ['-tlnp', `sport = :${port}`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    if (ss.status === 0 && ss.stdout) {
      for (const m of ss.stdout.matchAll(/pid=(\d+)/g)) {
        const pid = Number(m[1]);
        if (Number.isInteger(pid) && pid > 1 && !selfPids.has(pid)) {
          pids.add(pid);
        }
      }
    }
  }

  // 3. Fallback: fuser
  if (pids.size === 0) {
    const fuser = spawnSync('fuser', [`${port}/tcp`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const combined = `${fuser.stdout || ''} ${fuser.stderr || ''}`;
    for (const m of combined.matchAll(/\b(\d+)\b/g)) {
      const pid = Number(m[1]);
      if (Number.isInteger(pid) && pid > 1 && pid !== port && !selfPids.has(pid)) {
        pids.add(pid);
      }
    }
  }

  return Array.from(pids);
}

async function waitForPortClosed(port: number, timeoutMs: number): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (!(await isPortOpen(port)) && findListeningPids(port).length === 0) {
      return true;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return !(await isPortOpen(port));
}

async function ensurePortFree(port: number, tag: string): Promise<void> {
  const open = await isPortOpen(port);
  const pids = findListeningPids(port);
  if (!open && pids.length === 0) return;

  console.log(
    `${tag} 检测到端口 :${port} 被占用 (PID: ${pids.length ? pids.join(', ') : 'unknown'})，正在清理...`,
  );

  // Graceful SIGTERM first
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // already exited
    }
  }
  if (await waitForPortClosed(port, 2500)) {
    console.log(`${tag} 端口 :${port} 已释放 (SIGTERM)`);
    return;
  }

  // Escalate to SIGKILL
  const remaining = findListeningPids(port);
  const targets = remaining.length > 0 ? remaining : pids;
  for (const pid of targets) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // ignore
    }
  }
  if (targets.length === 0) {
    spawnSync('fuser', ['-k', '-9', `${port}/tcp`], { stdio: 'ignore' });
  }

  if (await waitForPortClosed(port, 2500)) {
    console.log(`${tag} 端口 :${port} 已强制释放 (SIGKILL)`);
    return;
  }

  throw new Error(`端口 :${port} 清理失败，请手动检查占用进程`);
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

async function waitForPortOpen(port: number, timeoutMs = 20000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await isPortOpen(port)) return true;
    await new Promise((r) => setTimeout(r, 300));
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

  // 3. Detect & free all 3 application ports before launching
  const rustTag = '\x1b[33m[rust-llm]\x1b[0m';
  const tsTag = '\x1b[36m[ts-gateway]\x1b[0m';
  const dashTag = '\x1b[35m[dashboard]\x1b[0m';

  await ensurePortFree(rustPort, rustTag);
  await ensurePortFree(tsPort, tsTag);
  await ensurePortFree(dashPort, dashTag);

  const children: Array<{ name: string; proc: ChildProcess }> = [];

  const launch = (
    name: string,
    tag: string,
    port: number,
    cmd: string,
    args: string[],
  ): void => {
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

  launch('rust-llm', rustTag, rustPort, rustBin, []);
  const rustReady = await waitForPortOpen(rustPort, 15000);
  if (!rustReady) {
    throw new Error(`Rust 网关 (:${rustPort}) 启动超时`);
  }

  launch('ts-gateway', tsTag, tsPort, 'pnpm', ['dev:server']);
  launch('dashboard', dashTag, dashPort, 'pnpm', ['dev:dashboard']);

  const [tsReady, dashReady] = await Promise.all([
    waitForPortOpen(tsPort, 20000),
    waitForPortOpen(dashPort, 20000),
  ]);
  if (!tsReady) throw new Error(`TS 主网关 (:${tsPort}) 启动超时`);
  if (!dashReady) throw new Error(`前端控制台 (:${dashPort}) 启动超时`);

  console.log('\n============================================================');
  console.log('  AI Gateway 智能路由系统 — 全量服务已就绪');
  console.log(`  • 智能对话入口:   http://127.0.0.1:${dashPort}/chat`);
  console.log(`  • 大模型管理:     http://127.0.0.1:${dashPort}/models`);
  console.log(`  • 智能路由配置:   http://127.0.0.1:${dashPort}/routing/rules`);
  console.log(`  • TS 主网关文档:  http://127.0.0.1:${tsPort}/swagger-ui/`);
  console.log(`  • Rust 网关探活:  http://127.0.0.1:${rustPort}/health`);
  console.log('============================================================\n');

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
