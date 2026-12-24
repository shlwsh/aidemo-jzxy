#!/usr/bin/env bun
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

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

function runGit(
  args: string[],
  extraEnv?: Record<string, string>,
  allowFail = false,
): { status: number; stdout: string; stderr: string } {
  const res = spawnSync('git', args, {
    cwd: ROOT_DIR,
    env: { ...process.env, ...extraEnv },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const status = res.status ?? 1;
  const stdout = (res.stdout || '').trim();
  const stderr = (res.stderr || '').trim();
  if (!allowFail && status !== 0) {
    throw new Error(`git ${args.join(' ')} 失败 (exit=${status}): ${stderr || stdout}`);
  }
  return { status, stdout, stderr };
}

function formatNow(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function main(): void {
  loadRootEnv();

  const remote = process.env.GIT_REMOTE || 'origin';
  const username = process.env.GIT_USERNAME || '';
  const password = process.env.GIT_PASSWORD || '';
  const customMsg = process.argv.slice(2).join(' ').trim();

  const branch = runGit(['rev-parse', '--abbrev-ref', 'HEAD']).stdout;
  const statusBefore = runGit(['status', '--short']).stdout;

  if (statusBefore) {
    console.log('[mygit] 检测到以下变更：');
    console.log(statusBefore);

    runGit(['add', '-A']);
    const stagedLines = runGit(['diff', '--cached', '--name-only'])
      .stdout.split(/\r?\n/)
      .filter(Boolean);

    if (stagedLines.length > 0) {
      const commitMsg =
        customMsg || `chore: auto commit ${formatNow()} (${stagedLines.length} files)`;
      console.log(`[mygit] 提交至分支 ${branch}: ${commitMsg}`);
      const commitRes = runGit(['commit', '-m', commitMsg]);
      console.log(commitRes.stdout.split(/\r?\n/)[0] || '[mygit] 提交成功');
    }
  } else {
    console.log('[mygit] 工作区无未提交变更，检查是否需要推送...');
  }

  // Prepare temporary GIT_ASKPASS when credentials are configured in .env
  let tmpDir: string | null = null;
  const pushEnv: Record<string, string> = { GIT_TERMINAL_PROMPT: '0' };
  try {
    if (username && password) {
      tmpDir = mkdtempSync(path.join(os.tmpdir(), 'mygit-askpass-'));
      const askpassPath = path.join(tmpDir, 'askpass.sh');
      const escUser = username.replace(/'/g, "'\\''");
      const escPass = password.replace(/'/g, "'\\''");
      writeFileSync(
        askpassPath,
        `#!/bin/sh\ncase "$1" in\n  *Username*) printf '%s\\n' '${escUser}' ;;\n  *Password*) printf '%s\\n' '${escPass}' ;;\nesac\n`,
        'utf8',
      );
      chmodSync(askpassPath, 0o700);
      pushEnv.GIT_ASKPASS = askpassPath;
    }

    console.log(`[mygit] 正在推送 ${branch} → ${remote}/${branch}...`);
    const pushRes = runGit(['push', '-u', remote, branch], pushEnv);
    if (pushRes.stdout) console.log(pushRes.stdout);
    if (pushRes.stderr) console.log(pushRes.stderr);

    const head = runGit(['log', '-1', '--oneline']).stdout;
    console.log(`[mygit] 完成! 最新提交: ${head}`);
  } finally {
    if (tmpDir) {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }
}

try {
  main();
} catch (err) {
  console.error('[mygit] Error:', err instanceof Error ? err.message : err);
  process.exit(1);
}
