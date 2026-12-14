// Run records: one JSON file per step at runs/<run>/<seq>.json in Vercel Blob. The seq is a zero-padded
// epoch-ms plus a counter, so list() sorts by time and a new record never overwrites (no CDN staleness).
// Every record is also written to guard/worker/.runs/ so the web app can show it in local dev.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { redactDeep } from '../attacks/redact.ts';
import { config, GUARD_DIR } from './config.ts';
import { effect, liveKinds, log } from './effects.ts';
import type { RunEvent, RunEventKind } from './types.ts';

export const LOCAL_RUNS_DIR = join(GUARD_DIR, 'worker', '.runs');
let counter = 0;

export function newRunId(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}-${p(now.getUTCHours())}${p(now.getUTCMinutes())}`;
  return `r${stamp}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Where a record was written, so the same record can be written again with more in it. */
export interface RecordRef {
  now: number;
  seq: string;
}

// `same` rewrites an earlier record in place, with its first time and name: a pr record gets its
// Preview link this way once the Preview is ready, without a second row or a later PR time.
export async function record(
  run: string,
  kind: RunEventKind,
  data: Record<string, unknown>,
  extra: { attack?: string; round?: number } = {},
  same?: RecordRef,
): Promise<RecordRef> {
  const now = same?.now ?? Date.now();
  const seq = same?.seq ?? `${String(now).padStart(13, '0')}-${String(++counter).padStart(4, '0')}`;
  // Records are public. Every string in one goes through redact() first.
  const ev: RunEvent = { run, seq: now, at: new Date(now).toISOString(), kind, ...extra, data: { ...redactDeep(data), droid: config.fakeDroid ? 'fake' : 'sdk', dryRun: !liveKinds().includes('board'), live: liveKinds().join(',') } };
  const pathname = `runs/${run}/${seq}.json`;
  const body = JSON.stringify(ev, null, 2);

  mkdirSync(join(LOCAL_RUNS_DIR, run), { recursive: true });
  writeFileSync(join(LOCAL_RUNS_DIR, run, `${seq}.json`), body);

  await effect('blob', `put ${pathname} (${kind}${extra.attack ? ` ${extra.attack}` : ''}${extra.round ? ` r${extra.round}` : ''}, ${body.length} bytes, public, no random suffix${same ? ', rewrite' : ''})`, async () => {
    if (!config.blobToken) {
      log('blob: BLOB_READ_WRITE_TOKEN missing, record kept locally only');
      return;
    }
    const { put } = await import('@vercel/blob');
    // A pr record is the one kind that is rewritten. One minute of cache (the least Blob allows) so
    // the page sees the rewrite soon. Every other record is written once and keeps the default.
    // 20 s per try, two tries: one slow write must never stall the run (a put once hung for 5 minutes).
    for (let attempt = 1; ; attempt++) {
      try {
        // The abort signal alone did not free a put stuck on a dropped connection (4:14 PM), so race a timer too.
        let timer: NodeJS.Timeout | undefined;
        const hang = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('blob put took over 20 s')), 20_000); });
        try {
          await Promise.race([put(pathname, body, { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', token: config.blobToken, abortSignal: AbortSignal.timeout(20_000), ...(kind === 'pr' ? { cacheControlMaxAge: 60 } : {}) }), hang]);
        } finally {
          clearTimeout(timer);
        }
        return;
      } catch (e) {
        if (attempt >= 2) throw e;
      }
    }
  }, undefined).catch((e: Error) => log(`blob put failed (run continues): ${e.message}`));
  return { now, seq };
}

// The local copy of a run's records, oldest first. The reviewer and the publisher read the fixer's
// evidence here: same machine, same worker, and the same records the run page shows.
export function readRecords(run: string, attack?: string): RunEvent[] {
  const dir = join(LOCAL_RUNS_DIR, run);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      try { return JSON.parse(readFileSync(join(dir, f), 'utf8')) as RunEvent; } catch { return null; }
    })
    .filter((e): e is RunEvent => !!e && (!attack || e.attack === attack));
}
