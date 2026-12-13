// Boot a copy of elf-orders and return its URL.
//   - Vercel Sandbox: git ref of ELF_REPO -> npm ci -> npm run build -> npm start (detached, :3000) -> poll -> domain(3000)
//   - GUARD_LOCAL_TARGET: the scan attacks that server as-is (no boot)
//   - local boot: a fix worktree is built and started on this machine (for the re-attack without cloud)
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config.ts';
import { effect, log } from './effects.ts';
import { execOk } from './exec.ts';

export interface Target {
  url: string;
  where: 'sandbox' | 'local-target' | 'local-boot' | 'dry';
  stop(): Promise<void>;
}

async function waitFor200(url: string, timeoutMs: number): Promise<void> {
  const end = Date.now() + timeoutMs;
  let last = '';
  while (Date.now() < end) {
    try {
      const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
      if (r.status === 200) return;
      last = `status ${r.status}`;
    } catch (e) {
      last = (e as Error).message;
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`${url} never returned 200 within ${timeoutMs / 1000}s (last: ${last})`);
}

// Vercel Sandbox from a git ref. Auth comes from `vercel link` + `vercel env pull` in guard/ (OIDC token
// in .env.local), the GitHub token from `gh auth token` for a private repo.
async function bootSandbox(ref: string): Promise<Target> {
  if (!config.elfRepo) throw new Error('ELF_REPO is not set (owner/name of the elf-orders GitHub repo)');
  const repoUrl = `https://github.com/${config.elfRepo}.git`;
  return effect<Target>(
    'sandbox',
    `Sandbox.create({ source: git ${repoUrl} revision=${ref} depth=1, ports: [3000], timeout: 15m, persistent: false }) -> npm ci -> npm run build -> npm start -p 3000 (detached) -> poll until 200 -> domain(3000)`,
    async () => {
      const { Sandbox } = await import('@vercel/sandbox');
      const token = (await execOk('gh', ['auth', 'token'])).trim();
      const sandbox = await Sandbox.create({
        source: { type: 'git', url: repoUrl, username: 'x-access-token', password: token, revision: ref, depth: 1 },
        ports: [3000],
        timeout: 15 * 60 * 1000,
        persistent: false,
      });
      const stop = async () => { await sandbox.stop().catch((e: Error) => log(`sandbox stop: ${e.message}`)); };
      try {
        for (const [cmd, args] of [['npm', ['ci']], ['npm', ['run', 'build']]] as const) {
          const r = await sandbox.runCommand(cmd, [...args]);
          if (r.exitCode !== 0) throw new Error(`sandbox ${cmd} ${args.join(' ')} exited ${r.exitCode}: ${(await r.stderr()).slice(-600)}`);
          log(`sandbox ${cmd} ${args.join(' ')} ok`);
        }
        await sandbox.runCommand({ cmd: 'npm', args: ['start', '--', '-p', '3000'], detached: true });
        const url = sandbox.domain(3000);
        await waitFor200(url, 120_000);
        log(`sandbox up at ${url}`);
        return { url, where: 'sandbox', stop };
      } catch (e) {
        await stop();
        throw e;
      }
    },
    { url: 'https://dry-run.invalid', where: 'dry', stop: async () => {} },
  );
}

// Local boot of a worktree: real processes on this machine, not an external side effect.
let nextPort = 3100;
async function bootLocal(dir: string): Promise<Target> {
  const port = nextPort++;
  log(`local boot ${dir} on :${port}`);
  const hasLock = existsSync(join(dir, 'package-lock.json'));
  await execOk('npm', hasLock ? ['ci', '--no-audit', '--no-fund'] : ['install', '--no-audit', '--no-fund'], { cwd: dir, timeoutMs: 300_000 });
  await execOk('npm', ['run', 'build'], { cwd: dir, timeoutMs: 300_000 });
  const child: ChildProcess = spawn('npm', ['start', '--', '-p', String(port)], {
    cwd: dir,
    env: { ...process.env, PORT: String(port) },
    detached: true,
    stdio: 'ignore',
  });
  const stop = async () => {
    try { if (child.pid) process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ }
  };
  const url = `http://localhost:${port}`;
  try {
    await waitFor200(url, 90_000);
  } catch (e) {
    await stop();
    throw e;
  }
  return { url, where: 'local-boot', stop };
}

// The scan boots the deployed ref. With GUARD_LOCAL_TARGET it attacks that server instead.
export async function bootForScan(ref: string): Promise<Target> {
  if (config.localTarget) {
    log(`scan target: GUARD_LOCAL_TARGET ${config.localTarget} (Sandbox skipped)`);
    return { url: config.localTarget, where: 'local-target', stop: async () => {} };
  }
  return bootSandbox(ref);
}

// The re-attack boots the fix branch: in a Sandbox from the pushed branch, or locally from the worktree.
export async function bootForCheck(branch: string, worktree: string): Promise<Target> {
  if (config.localTarget) {
    if (config.localBoot) return bootLocal(worktree);
    log(`check target: GUARD_LOCAL_TARGET ${config.localTarget} (GUARD_LOCAL_BOOT=0: the fix is NOT deployed there)`);
    return { url: config.localTarget, where: 'local-target', stop: async () => {} };
  }
  return bootSandbox(branch);
}
