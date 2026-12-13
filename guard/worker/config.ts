// Config from guard/.env.local (gitignored), then the process environment.
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const GUARD_DIR = resolve(here, '..');
const envFile = resolve(GUARD_DIR, '.env.local');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const env = (k: string, d = '') => (process.env[k] ?? d).trim();

export const config = {
  // The one switch. Anything but an explicit "0" stays dry: no Board writes, git push, gh, Blob, Sandbox.
  dryRun: env('GUARD_DRY_RUN', '1') !== '0',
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
  worktreeRoot: env('GUARD_WORKTREES', resolve(GUARD_DIR, '.worktrees')),
  blobToken: env('BLOB_READ_WRITE_TOKEN'),
  attacksModule: env('GUARD_ATTACKS_MODULE', resolve(GUARD_DIR, 'attacks', 'index.ts')),
  evidenceCheckPath: env('GUARD_REVIEWER_PROMPT', resolve(process.env.HOME ?? '~', '.factory/droids/evidence-check.md')),
  maxRounds: Number(env('GUARD_MAX_ROUNDS', '3')),
  // Each loop waits this long for a fix, then for a scan, so neither queue starves the other.
  claimWait: env('GUARD_CLAIM_WAIT', '20s'),
  // Actor ID (from `vercel board actors`) of guard-web's deployment, so scan claims take tasks it made.
  claimFrom: env('GUARD_CLAIM_FROM'),
  // Exit after one pass of the queue (dry-run always ends when its in-memory queue is empty).
  once: env('GUARD_ONCE') === '1',
  profiles: { scanner: 'scanner', fixer: 'fixer', reviewer: 'reviewer' } as const,
};

export function describeConfig(): string {
  return [
    `dryRun=${config.dryRun}`,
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
