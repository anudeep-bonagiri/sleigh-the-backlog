// Run records written by the worker: runs/<run>/<seq>.json in Vercel Blob, newest found with list()
// (the API, not the CDN, so a page never shows a stale record). Without a Blob token: the worker's local
// records in ../worker/.runs (dev), else one bundled sample run, which the page labels as a sample.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import sample from '@/fixtures/sample-run.json';

export type RunEventKind = 'intake' | 'scan' | 'fix_queued' | 'fix_round' | 'review' | 'reattack' | 'pr' | 'blocked' | 'done';
export interface RunEvent {
  run: string;
  seq: number;
  at: string;
  kind: RunEventKind;
  attack?: string;
  round?: number;
  data: Record<string, any>;
}
export type Source = 'blob' | 'local' | 'sample';

export interface AttackRow {
  id: string;
  title: string;
  before: boolean; // got in on the deployed build
  after: boolean | null; // got in on the last fixed build, null = not re-attacked yet
  rounds: number;
  state: 'fixed' | 'blocked' | 'working' | 'not found';
  pr?: string;
  preview?: string;
  reason?: string;
}
export interface RunView {
  id: string;
  source: Source;
  events: RunEvent[];
  startedAt: string;
  deployedAt: number | null;
  ref?: string;
  attacks: AttackRow[];
  gotInBefore: number;
  gotInAfter: number;
  applicable: number;
  smokeBefore: { ok: number; total: number } | null;
  smokeAfter: { ok: number; total: number } | null;
  minutesToFirstPr: number | null;
  minutesToLastPr: number | null;
  dryRun: boolean;
  fakeDroid: boolean;
}

const token = () => process.env.BLOB_READ_WRITE_TOKEN;
const localDir = () => process.env.GUARD_LOCAL_RUNS_DIR || join(/*turbopackIgnore: true*/ process.cwd(), '..', 'worker', '.runs');

// One record read: 6 s at most, tried twice, so a slow Blob read can never hang a page.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function readJson(url: string): Promise<any> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
      // Records are public: a home folder path (/Users/<name>, /home/<name>) never reaches a page.
      return r.ok ? JSON.parse((await r.text()).replace(/\/(?:Users|home)\/[^/\s"\\]+/g, '~')) : null;
    } catch {
      // timed out or failed: try once more, then give up on this record
    }
  }
  return null;
}

async function blobEvents(prefix: string): Promise<RunEvent[]> {
  const { list } = await import('@vercel/blob');
  const out: RunEvent[] = [];
  let cursor: string | undefined;
  const blobs: { url: string; pathname: string }[] = [];
  do {
    const page = await list({ prefix, cursor, limit: 1000, token: token() });
    blobs.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  const docs = await Promise.all(
    blobs.filter((b) => b.pathname.endsWith('.json')).map((b) => readJson(b.url)),
  );
  for (const d of docs) if (d && d.run && d.kind) out.push(d as RunEvent);
  return out;
}

function localEvents(): RunEvent[] {
  const dir = localDir();
  if (!existsSync(dir)) return [];
  const out: RunEvent[] = [];
  for (const run of readdirSync(dir)) {
    const rd = join(/*turbopackIgnore: true*/ dir, run);
    let files: string[] = [];
    try { files = readdirSync(rd).filter((f) => f.endsWith('.json')); } catch { continue; }
    for (const f of files) {
      try { out.push(JSON.parse(readFileSync(join(/*turbopackIgnore: true*/ rd, f), 'utf8'))); } catch { /* skip */ }
    }
  }
  return out;
}

async function allEvents(prefix = 'runs/'): Promise<{ events: RunEvent[]; source: Source }> {
  if (token()) return { events: await blobEvents(prefix), source: 'blob' };
  if (process.env.NODE_ENV !== 'production') {
    const local = localEvents();
    if (local.length) return { events: local, source: 'local' };
  }
  return { events: sample as RunEvent[], source: 'sample' };
}

function group(events: RunEvent[]): Map<string, RunEvent[]> {
  const m = new Map<string, RunEvent[]>();
  for (const e of events) m.set(e.run, [...(m.get(e.run) ?? []), e]);
  for (const list of m.values()) list.sort((a, b) => a.seq - b.seq);
  return m;
}

function summarize(id: string, events: RunEvent[], source: Source): RunView {
  const scanDone = events.find((e) => e.kind === 'scan' && e.data.status === 'done');
  const intake = events.find((e) => e.kind === 'intake');
  const firstScan = events.find((e) => e.kind === 'scan');
  const deployedRaw = intake?.data.deployedAt ?? firstScan?.data.deployedAt;
  const deployedAt = deployedRaw ? Number(deployedRaw) || Date.parse(String(deployedRaw)) || null : null;
  const start = deployedAt ?? Date.parse(events[0]?.at ?? '');
  const before: any[] = scanDone?.data.attacks ?? [];
  const smoke: any[] = scanDone?.data.smoke ?? [];
  const attacks: AttackRow[] = before
    .filter((a) => a.applicable)
    .map((a) => {
      const mine = events.filter((e) => e.attack === a.id);
      const re = mine.filter((e) => e.kind === 'reattack').at(-1);
      const pr = mine.find((e) => e.kind === 'pr');
      const blocked = mine.filter((e) => e.kind === 'blocked').at(-1);
      const rounds = Math.max(0, ...mine.map((e) => e.round ?? 0));
      const state: AttackRow['state'] = !a.succeeded ? 'not found' : pr ? 'fixed' : blocked ? 'blocked' : 'working';
      return {
        id: a.id,
        title: a.title,
        before: Boolean(a.succeeded),
        after: re ? Boolean(re.data.attack?.succeeded) : null,
        rounds,
        state,
        pr: pr?.data.pr,
        preview: pr?.data.preview ?? undefined,
        reason: blocked?.data.reason,
      };
    });
  const prTimes = events.filter((e) => e.kind === 'pr').map((e) => Date.parse(e.at));
  const lastSmoke = events.filter((e) => e.kind === 'reattack').map((e) => e.data.smoke as any[]).filter(Boolean);
  const smokeAfterList = lastSmoke.length ? lastSmoke[lastSmoke.length - 1] : null;
  const mins = (t: number) => Math.round(((t - start) / 60000) * 10) / 10;
  return {
    id,
    source,
    events,
    startedAt: events[0]?.at ?? '',
    deployedAt,
    ref: scanDone?.data.ref ?? firstScan?.data.ref,
    attacks,
    applicable: attacks.length,
    gotInBefore: attacks.filter((a) => a.before).length,
    gotInAfter: attacks.filter((a) => (a.after === null ? a.before : a.after) && a.state !== 'fixed').length,
    smokeBefore: smoke.length ? { ok: smoke.filter((s) => s.ok).length, total: smoke.length } : null,
    smokeAfter: smokeAfterList ? { ok: smokeAfterList.filter((s: any) => s.ok).length, total: smokeAfterList.length } : null,
    minutesToFirstPr: prTimes.length && start ? mins(Math.min(...prTimes)) : null,
    minutesToLastPr: prTimes.length && start ? mins(Math.max(...prTimes)) : null,
    dryRun: events.some((e) => e.data.dryRun),
    fakeDroid: events.some((e) => e.data.droid === 'fake'),
  };
}

// HIDDEN_RUNS: a comma list of run ids left out of every list. Their records stay, and each still opens by id.
export function hiddenRuns(): Set<string> {
  return new Set((process.env.HIDDEN_RUNS ?? '').split(',').map((s) => s.trim()).filter(Boolean));
}

export async function listRuns(): Promise<RunView[]> {
  const { events, source } = await allEvents();
  const hidden = hiddenRuns();
  return [...group(events).entries()]
    .filter(([id]) => !hidden.has(id))
    .map(([id, evs]) => summarize(id, evs, source))
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
}

export async function getRun(id: string): Promise<RunView | null> {
  if (!/^[\w-]+$/.test(id)) return null;
  const { events, source } = await allEvents(`runs/${id}/`);
  const mine = events.filter((e) => e.run === id).sort((a, b) => a.seq - b.seq);
  return mine.length ? summarize(id, mine, source) : null;
}
