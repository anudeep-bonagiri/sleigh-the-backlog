// Config from guard/.env.local (gitignored), then the process environment.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url));
export const GUARD_DIR = resolve(here, '..');
const envFile = resolve(GUARD_DIR, '.env.local');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const env = (k: string, d = '') => (process.env[k] ?? d).trim();

export const config = {
  // The one switch. Anything but an explicit "0" stays dry: no Board writes, git push, gh, Blob, Sandbox.
  dryRun: env('GUARD_DRY_RUN', '1') !== '0',
  // Finer switch, wins over GUARD_DRY_RUN when set: a comma list of the effects that run for real
  // (board, blob, sandbox, git, gh, droid, or all). Everything not listed stays dry.
  // e.g. GUARD_LIVE=board,blob,sandbox scans for real while push, PRs and Droid stay off.
  live: env('GUARD_LIVE') ? new Set(env('GUARD_LIVE').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)) : null,
  // Sandbox size (2048 MB of memory per vCPU; Pro allows up to 8).
  sandboxVcpus: Number(env('GUARD_SANDBOX_VCPUS', '4')),
  // Skip Sandbox for the scan and attack this server instead (e.g. http://localhost:3000).
  localTarget: env('GUARD_LOCAL_TARGET'),
  // With a local target: boot each fix worktree locally (npm ci, build, start) for the re-attack.
  localBoot: env('GUARD_LOCAL_BOOT', '1') !== '0',
  // Test seam: canned fixer that edits nothing real. Never on in a recorded run.
  fakeDroid: env('GUARD_FAKE_DROID') === '1',
  factoryApiKey: env('FACTORY_API_KEY'),
  modelFast: env('GUARD_MODEL_FAST'),
  modelStrong: env('GUARD_MODEL_STRONG'),
  boardChannel: env('BOARD_CHANNEL', 'factory-security'),
  elfRepo: env('ELF_REPO'), // owner/name on GitHub, e.g. anudeep-bonagiri/elf-orders
  elfRepoDir: env('ELF_REPO_DIR', resolve(GUARD_DIR, '..', 'elf-orders')), // local clone for worktrees
  elfBaseRef: env('ELF_BASE_REF', 'main'),
  // elf-orders on Vercel, for the branch Preview lookup (GET /v6/deployments).
  elfProjectId: env('ELF_PROJECT_ID', 'prj_S4AEc8pWgxS6xeJWOp3u2ltzstdK'),
  vercelTeamId: env('VERCEL_TEAM_ID', 'team_L0fQZZPOIqIj3dUTTij45xvh'),
  worktreeRoot: env('GUARD_WORKTREES', resolve(GUARD_DIR, '.worktrees')),
  blobToken: env('BLOB_READ_WRITE_TOKEN'),
  attacksModule: env('GUARD_ATTACKS_MODULE', resolve(GUARD_DIR, 'attacks', 'index.ts')),
  evidenceCheckPath: env('GUARD_REVIEWER_PROMPT', resolve(process.env.HOME ?? '~', '.factory/droids/evidence-check.md')),
  maxRounds: Number(env('GUARD_MAX_ROUNDS', '3')),
  // Plans per finding the reviewer may file by itself after a FAIL. An owner's note always gets one more.
  maxTries: Number(env('GUARD_MAX_TRIES', '2')),
  // Test seam for owner steering: the reviewer blocks the review of these attacks (comma list, or all)
  // whatever its verdict, and labels the thread test=yes.
  testBlockReview: env('GUARD_TEST_BLOCK_REVIEW'),
  // Each loop waits this long for a fix, then for a scan, so neither queue starves the other.
  // Short long-polls: on venue Wi-Fi a 20 s wait was dropped mid-poll and the claim hung (Dec 13, 4 PM).
  claimWait: env('GUARD_CLAIM_WAIT', '4s'),
  // Lease per claim. The loop renews it every minute while it works the task.
  claimLease: env('GUARD_CLAIM_LEASE', '3m'),
  // Actor ID (from `vercel board actors`) of guard-web's deployment, so scan claims take tasks it made.
  claimFrom: env('GUARD_CLAIM_FROM'),
  // Exit after one pass of the queue (dry-run always ends when its in-memory queue is empty).
  once: env('GUARD_ONCE') === '1',
  profiles: { scanner: 'scanner', fixer: 'fixer', reviewer: 'reviewer', publisher: 'publisher' } as const,
};

// A running worker picks up FACTORY_API_KEY once it is added to guard/.env.local, without a restart.
export function reloadFactoryKey(): string {
  if (!config.factoryApiKey && existsSync(envFile)) {
    const v = (parseEnv(readFileSync(envFile, 'utf8')).FACTORY_API_KEY ?? '').trim();
    if (v) config.factoryApiKey = v;
  }
  return config.factoryApiKey;
}

export function describeConfig(): string {
  return [
    config.live ? `live=${[...config.live].join(',') || '-'}` : `dryRun=${config.dryRun}`,
    `localTarget=${config.localTarget || '-'}`,
    `localBoot=${config.localBoot}`,
    `fakeDroid=${config.fakeDroid}`,
    `channel=${config.boardChannel}`,
    `elfRepo=${config.elfRepo || '-'}`,
    `elfRepoDir=${config.elfRepoDir}`,
    `factoryKey=${config.factoryApiKey ? 'set' : 'missing'}`,
    `blobToken=${config.blobToken ? 'set' : 'missing'}`,
    `models=${config.modelFast || '-'}/${config.modelStrong || '-'}`,
  ].join(' ');
}
