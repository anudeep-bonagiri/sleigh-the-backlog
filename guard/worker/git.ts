// Worktree per fix on branch guard/<run>-<attack>, local commits, then push and a draft PR.
// Local git (worktree, add, commit) runs for real. push and gh go through the dry-run switch.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { redact } from '../attacks/redact.ts';
import { config } from './config.ts';
import { effect, isLive, log } from './effects.ts';
import { exec, execOk } from './exec.ts';

const git = (cwd: string, args: string[]) => execOk('git', args, { cwd });

export interface Worktree {
  dir: string;
  branch: string;
  base: string;
  /** Branch the draft PR targets: the branch that was deployed, else ELF_BASE_REF. */
  prBase: string;
}

const isSha = (s: string) => /^[0-9a-f]{40}$/i.test(s);

// ref is what was scanned: a commit sha (deploys) or a branch name (Scan now). deployedBranch is the
// branch the deploy came from, so the fix PR targets that branch and carries only the fix.
export async function ensureWorktree(run: string, attack: string, ref: string, deployedBranch?: string): Promise<Worktree> {
  const repo = config.elfRepoDir;
  if (!existsSync(join(repo, '.git'))) {
    throw new Error(`ELF_REPO_DIR ${repo} is not a git checkout; clone elf-orders there (or set ELF_REPO_DIR)`);
  }
  const branch = `guard/${run}-${attack}`.toLowerCase();
  const dir = join(config.worktreeRoot, `${run}-${attack}`.toLowerCase());
  const hasOrigin = (await exec('git', ['remote', 'get-url', 'origin'], { cwd: repo })).code === 0;
  let base = ref;
  if (hasOrigin && isLive('git')) {
    await git(repo, ['fetch', 'origin', ref]); // a read; push is the gated side effect
    // GitHub serves a reachable commit by sha; after the fetch the sha itself is a valid base.
    base = isSha(ref) ? ref : `origin/${ref}`;
  }
  if (!existsSync(dir)) {
    mkdirSync(config.worktreeRoot, { recursive: true });
    await git(repo, ['worktree', 'add', '-B', branch, dir, base]);
    log(`worktree ${dir} on ${branch} from ${base}`);
  } else {
    log(`worktree ${dir} reused`);
  }
  const prBase = deployedBranch && !isSha(deployedBranch) ? deployedBranch : isSha(ref) ? config.elfBaseRef : ref;
  return { dir, branch, base, prBase };
}

// Stage everything Droid changed and return the diff against the last commit.
export async function stagedDiff(dir: string): Promise<string> {
  await git(dir, ['add', '-A']);
  return git(dir, ['diff', '--cached']);
}

// The message is Droid's text and ends up on GitHub, so it is redacted like every other exit.
export async function commit(dir: string, message: string): Promise<string> {
  await git(dir, ['commit', '-q', '-m', redact(message)]);
  return (await git(dir, ['rev-parse', 'HEAD'])).trim();
}

export async function headSha(dir: string): Promise<string> {
  return (await git(dir, ['rev-parse', 'HEAD'])).trim();
}

export async function diffFromBase(dir: string, base: string): Promise<string> {
  return git(dir, ['diff', `${base}...HEAD`]);
}

export async function push(wt: Worktree): Promise<void> {
  await effect('git', `git -C ${wt.dir} push -u origin ${wt.branch} --force-with-lease`, async () => {
    await git(wt.dir, ['push', '-u', 'origin', wt.branch, '--force-with-lease']);
  }, undefined);
}

export interface GuardPr {
  number: number;
  url: string;
  draft: boolean;
}

// `gh pr list --json number,title,url,isDraft` rows -> the factory's PRs by attack id. Their titles
// start with "[guard] <id>:". gh lists newest first, so the newest PR per attack wins.
export function guardPrsByAttack(rows: { number?: number; title?: string; url?: string; isDraft?: boolean }[]): Map<string, GuardPr> {
  const found = new Map<string, GuardPr>();
  for (const r of rows) {
    const m = /^\[guard\] ([A-Za-z0-9]+):/.exec(String(r.title ?? ''));
    if (m && !found.has(m[1])) found.set(m[1], { number: Number(r.number), url: String(r.url ?? ''), draft: Boolean(r.isDraft) });
  }
  return found;
}

// Open pull requests the factory already made in ELF_REPO. One gh call per scan. Dry: none.
export async function openGuardPrs(): Promise<Map<string, GuardPr>> {
  const args = ['pr', 'list', '--repo', config.elfRepo || '<ELF_REPO>', '--state', 'open', '--limit', '200', '--json', 'number,title,url,isDraft'];
  return effect('gh', `gh ${args.join(' ')}   # open PRs titled "[guard] <id>: ..."`, async () => {
    return guardPrsByAttack(JSON.parse(await execOk('gh', args, { timeoutMs: 60_000 })));
  }, new Map<string, GuardPr>());
}

export async function openDraftPr(wt: Worktree, rawTitle: string, rawBody: string): Promise<string> {
  const title = redact(rawTitle);
  const body = redact(rawBody);
  const bodyFile = join(tmpdir(), `guard-pr-${Date.now()}.md`);
  writeFileSync(bodyFile, body);
  const args = ['pr', 'create', '--draft', '--repo', config.elfRepo || '<ELF_REPO>', '--base', wt.prBase || config.elfBaseRef, '--head', wt.branch, '--title', title, '--body-file', bodyFile];
  return effect('gh', `gh ${args.map((a) => (a.includes(' ') ? JSON.stringify(a) : a)).join(' ')}   # body ${body.length} chars`, async () => {
    const out = await execOk('gh', args);
    return out.trim().split('\n').pop() ?? '';
  }, `https://github.com/${config.elfRepo || 'OWNER/elf-orders'}/pull/0-dry-run`);
}

// The branch Preview, from the Vercel API. GitHub has no deployment records for these branches (the
// Vercel Git integration does not create them here), so this asks Vercel for the project's newest
// deployments and picks the newest READY one built from the branch.
export interface VercelDeployment {
  url?: string;
  state?: string;
  readyState?: string;
  created?: number;
  createdAt?: number;
  meta?: { githubCommitRef?: string };
}

/** The newest deployment of the branch: its Preview URL when READY, or why there is none yet. */
export function pickPreview(deps: VercelDeployment[], branch: string): { url: string | null; state: string } {
  const mine = deps
    .filter((d) => d.meta?.githubCommitRef === branch && d.url)
    .sort((a, b) => (b.created ?? b.createdAt ?? 0) - (a.created ?? a.createdAt ?? 0));
  const ready = mine.find((d) => (d.readyState ?? d.state) === 'READY');
  if (ready) return { url: `https://${ready.url}`, state: 'READY' };
  return { url: null, state: mine[0] ? String(mine[0].readyState ?? mine[0].state ?? 'unknown') : 'none' };
}

// Polls for up to timeoutMs. Network errors and slow builds are retried, never thrown: the caller
// replies with the link when there is one, and otherwise says it is pending.
export async function waitForPreview(branch: string, timeoutMs = 8 * 60_000): Promise<string | null> {
  const path = `/v6/deployments?projectId=${config.elfProjectId}&teamId=${config.vercelTeamId}&limit=20`;
  return effect('gh', `vercel api "${path}" -> newest READY deployment with meta.githubCommitRef=${branch} (poll up to ${timeoutMs / 60000}m)`, async () => {
    const end = Date.now() + timeoutMs;
    let last = '';
    while (Date.now() < end) {
      const r = await exec('vercel', ['api', path], { timeoutMs: 60_000 });
      let found: { url: string | null; state: string } | null = null;
      if (r.code === 0) {
        try {
          found = pickPreview(JSON.parse(r.stdout).deployments ?? [], branch);
        } catch (e) {
          log(`preview ${branch}: could not read the deployments list: ${(e as Error).message}`);
        }
      } else {
        log(`preview ${branch}: vercel api exited ${r.code}, retrying`);
      }
      if (found?.url) return found.url;
      if (found && (found.state === 'ERROR' || found.state === 'CANCELED')) {
        log(`preview ${branch}: the newest deployment is ${found.state}`);
        return null;
      }
      if (found && found.state !== last) log(`preview ${branch}: ${found.state === 'none' ? 'no deployment yet' : found.state}`);
      last = found?.state ?? last;
      await new Promise((res) => setTimeout(res, 15_000));
    }
    return null;
  }, `https://elf-orders-git-${branch.replace(/[^a-z0-9]+/g, '-')}-dry-run.vercel.app`);
}
