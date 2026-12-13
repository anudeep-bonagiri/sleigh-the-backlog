// Boot a copy of elf-orders and return its URL.
//   - Vercel Sandbox: git ref of ELF_REPO -> npm ci -> npm run build -> npm start (detached, :3000) -> poll -> domain(3000)
//   - GUARD_LOCAL_TARGET: the scan attacks that server as-is (no boot)
//   - local boot: a fix worktree is built and started on this machine (for the re-attack without cloud)
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { addSecret } from '../attacks/redact.ts';
import { config } from './config.ts';
import { effect, isLive, log } from './effects.ts';
import { exec, execOk } from './exec.ts';

export interface Target {
  url: string;
  where: 'sandbox' | 'local-target' | 'local-boot' | 'dry';
  // Sandbox name and seconds per boot phase (create, install, build, start, total), when booted.
  id?: string;
  timings?: Record<string, number>;
  stop(): Promise<void>;
}

// The copy itself did not install, build or start. That says something about the code that was booted,
// not about the infrastructure, so the caller can record it and go on (a fix gets another round).
export class BootFailed extends Error {
  readonly phase: 'install' | 'build' | 'start';
  /** The end of the command output, when there is one. Raw: redact it before it leaves the process. */
  readonly logTail: string;
  constructor(phase: 'install' | 'build' | 'start', what: string, logTail: string) {
    super(logTail ? `${what}: ${logTail}` : what);
    this.name = 'BootFailed';
    this.phase = phase;
    this.logTail = logTail || what;
  }
}

const TAIL = 1500;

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

const secs = (ms: number) => Math.round(ms / 100) / 10;

// Vercel Sandbox (@vercel/sandbox 5.x) from a git ref. Auth: VERCEL_OIDC_TOKEN from `vercel env pull` in
// guard/ (loaded by config.ts). The private repo is cloned with `gh auth token` as the password. Commands
// start in the home directory (/vercel) and the clone lands in a folder named after the repo
// (/vercel/elf-orders), so every command runs with that cwd.
async function bootSandbox(ref: string): Promise<Target> {
  if (!config.elfRepo) throw new Error('ELF_REPO is not set (owner/name of the elf-orders GitHub repo)');
  const repoUrl = `https://github.com/${config.elfRepo}.git`;
  const appDir = config.elfRepo.split('/').pop()!;
  return effect<Target>(
    'sandbox',
    `Sandbox.create({ source: git ${repoUrl} revision=${ref} depth=1, vcpus: ${config.sandboxVcpus}, ports: [3000], persistent: false }) -> npm ci -> npm run build -> npm start -p 3000 (detached) -> poll until 200 -> domain(3000)`,
    async () => {
      const { Sandbox } = await import('@vercel/sandbox');
      const token = (await execOk('gh', ['auth', 'token'], { timeoutMs: 30_000 })).trim();
      addSecret(token); // never in a record, a post or a prompt, even if an error text carries it
      const timings: Record<string, number> = {};
      const t0 = Date.now();
      let mark = t0;
      const lap = (name: string) => {
        const now = Date.now();
        timings[name] = secs(now - mark);
        mark = now;
      };
      const sandbox = await Sandbox.create({
        source: { type: 'git', url: repoUrl, username: 'x-access-token', password: token, revision: ref, depth: 1 },
        resources: { vcpus: config.sandboxVcpus },
        ports: [3000],
        timeout: 20 * 60_000,
        persistent: false,
        env: { NEXT_TELEMETRY_DISABLED: '1' },
        tags: { app: 'elf-orders', role: 'guard-scan' },
      });
      lap('create');
      log(`sandbox ${sandbox.name} created in ${timings.create}s`);
      let stopped = false;
      const stop = async () => {
        if (stopped) return;
        stopped = true;
        const t = Date.now();
        await sandbox.stop().then(
          () => log(`sandbox ${sandbox.name} stopped (${secs(Date.now() - t)}s)`),
          (e: Error) => log(`sandbox ${sandbox.name} stop failed: ${e.message}`),
        );
      };
      try {
        const step = async (label: 'install' | 'build', cmd: string, args: string[], timeoutMs: number) => {
          const r = await sandbox.runCommand({ cmd, args, cwd: appDir, timeoutMs });
          if (r.exitCode !== 0) {
            const out = await r.output('both').catch(() => '');
            throw new BootFailed(label, `sandbox ${cmd} ${args.join(' ')} exited ${r.exitCode}`, out.slice(-TAIL));
          }
          lap(label);
          log(`sandbox ${cmd} ${args.join(' ')} ok in ${timings[label]}s`);
        };
        await step('install', 'npm', ['ci', '--no-audit', '--no-fund'], 8 * 60_000);
        await step('build', 'npm', ['run', 'build'], 8 * 60_000);
        await sandbox.runCommand({ cmd: 'npm', args: ['start', '--', '-p', '3000'], cwd: appDir, detached: true });
        const url = sandbox.domain(3000);
        await waitFor200(url, 120_000).catch((e: Error) => {
          throw new BootFailed('start', `sandbox npm start: ${e.message}`, '');
        });
        lap('start');
        timings.total = secs(Date.now() - t0);
        log(`sandbox up at ${url} (create ${timings.create}s, install ${timings.install}s, build ${timings.build}s, start ${timings.start}s, total ${timings.total}s)`);
        return { url, where: 'sandbox', id: sandbox.name, timings, stop };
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
  const step = async (phase: 'install' | 'build', args: string[]) => {
    const r = await exec('npm', args, { cwd: dir, timeoutMs: 300_000 });
    if (r.code !== 0) throw new BootFailed(phase, `npm ${args.join(' ')} exited ${r.code}`, `${r.stdout}\n${r.stderr}`.trim().slice(-TAIL));
  };
  await step('install', hasLock ? ['ci', '--no-audit', '--no-fund'] : ['install', '--no-audit', '--no-fund']);
  await step('build', ['run', 'build']);
  const child: ChildProcess = spawn('npm', ['start', '--', '-p', String(port)], {
    cwd: dir,
    env: { ...process.env, PORT: String(port) },
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  // The end of the server's output, kept for the case where it never answers.
  let out = '';
  const keep = (d: Buffer) => { out = (out + d.toString()).slice(-TAIL); };
  child.stdout?.on('data', keep);
  child.stderr?.on('data', keep);
  const stop = async () => {
    try { if (child.pid) process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ }
  };
  const url = `http://localhost:${port}`;
  try {
    await waitFor200(url, 90_000);
  } catch (e) {
    await stop();
    throw new BootFailed('start', `npm start: ${(e as Error).message}`, out.trim());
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
  if (isLive('sandbox') && !isLive('git')) {
    log(`check target: git is dry, so ${branch} is not pushed and a Sandbox cannot clone it; booting the worktree locally`);
    return bootLocal(worktree);
  }
  if (config.localTarget) {
    if (config.localBoot) return bootLocal(worktree);
    log(`check target: GUARD_LOCAL_TARGET ${config.localTarget} (GUARD_LOCAL_BOOT=0: the fix is NOT deployed there)`);
    return { url: config.localTarget, where: 'local-target', stop: async () => {} };
  }
  return bootSandbox(branch);
}

// Standalone check: `npx tsx sandbox.ts [ref]` boots the ref (Sandbox when GUARD_LIVE has sandbox or
// GUARD_DRY_RUN=0, else GUARD_LOCAL_TARGET), runs the attack and smoke suites, prints the summary and
// timings, and always stops the Sandbox.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ref = process.argv[2] || config.elfBaseRef;
  const suite = await import(pathToFileURL(config.attacksModule).href);
  const target = await bootForScan(ref);
  try {
    if (target.where === 'dry') throw new Error('sandbox is dry: set GUARD_LIVE=sandbox (or GUARD_DRY_RUN=0) or GUARD_LOCAL_TARGET');
    const attacks = await suite.runAttacks(target.url);
    const smoke = await suite.runSmoke(target.url);
    for (const a of attacks) log(`${a.id} ${!a.applicable ? 'n/a' : a.succeeded ? 'GOT IN' : 'blocked'} ${a.evidence.status} ${a.evidence.request}`);
    for (const f of smoke) log(`smoke ${f.ok ? 'ok  ' : 'FAIL'} ${f.name}: ${f.detail}`);
    const app = attacks.filter((a: any) => a.applicable);
    log(`Summary: ${app.filter((a: any) => a.succeeded).length} of ${app.length} applicable attacks got in; smoke ${smoke.filter((f: any) => f.ok).length} of ${smoke.length} ok. Target ${target.url} (${target.where}${target.id ? ` ${target.id}` : ''})`);
    if (target.timings) log(`timings ${JSON.stringify(target.timings)}`);
  } finally {
    await target.stop();
  }
}
