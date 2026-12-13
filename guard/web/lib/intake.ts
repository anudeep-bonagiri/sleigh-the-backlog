// Creates the [step=scan] Board task the worker claims, and writes the run's intake record.
// GUARD_DRY_RUN (default "1") makes both a logged no-op. Live: @vercel/board's board() with the
// deployment's OIDC token, writing as the "intake" profile.
import { createHash } from 'node:crypto';

export const dryRun = () => (process.env.GUARD_DRY_RUN ?? '1') !== '0';
const channel = () => process.env.BOARD_CHANNEL || 'factory-security';

export interface ScanRequest {
  source: 'deploy' | 'try' | 'sweep';
  ref: string; // commit sha or branch the Sandbox boots
  branch?: string; // branch a deploy came from; the fix PR targets it
  deploymentUrl?: string;
  deployedAt?: number;
  eventId?: string; // webhook event id: the same event never makes a second task
}

const p2 = (n: number) => String(n).padStart(2, '0');
const stamp = (d: Date) => `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}-${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}`;

export function newRunId(now = new Date()): string {
  return `r${stamp(now)}-${Math.random().toString(36).slice(2, 6)}`;
}

export async function createScanTask(req: ScanRequest): Promise<{ run: string; task: string; dryRun: boolean; duplicate?: boolean }> {
  const receivedAt = Date.now();
  // A webhook event gets a run id and a Board task id made from the event alone. A redelivery then
  // repeats the same write, and the Board answers with the task that is already there.
  const key = req.eventId ? createHash('sha256').update(req.eventId).digest('hex') : null;
  const run = key ? `r${stamp(new Date(req.deployedAt ?? receivedAt))}-${key.slice(0, 6)}` : newRunId();
  const labels: Record<string, string> = {
    step: 'scan',
    run,
    ref: req.ref,
    ...(req.branch ? { branch: req.branch } : {}),
    source: req.source,
    deployed: String(req.deployedAt ?? receivedAt),
  };
  const text = `Scan elf-orders@${req.ref.slice(0, 12)} (${req.source}${req.deploymentUrl ? `, ${req.deploymentUrl}` : ''})`;
  // The idempotency key (PostOptions.id): "the same id from the same handle never posts twice".
  const id = key ? `scan-evt-${key.slice(0, 32)}` : `scan-${run}`;

  if (dryRun()) {
    await recordIntake(run, req, receivedAt);
    console.log(`[dry-run] board tasks create ${channel()} ${JSON.stringify(text)} labels=${JSON.stringify(labels)} id=${id} as intake`);
    return { run, task: 'dry-run', dryRun: true };
  }
  const { board } = await import('@vercel/board');
  let task: { id: unknown; labels?: Record<string, unknown> };
  try {
    ({ task } = await board().as('intake').tasks.create(channel(), { text, labels, id }));
  } catch (e) {
    // The same event again with another write (its time was missing, so the run id moved): the Board
    // keeps the first task and refuses this one. Nothing new is queued.
    if (key && (e as { code?: unknown }).code === 'duplicate_id') return { run, task: 'duplicate', dryRun: false, duplicate: true };
    throw e;
  }
  // The Board answered with a task from an earlier delivery of this event: no second run either.
  const landed = String(task.labels?.run ?? run);
  if (landed !== run) return { run: landed, task: String(task.id), dryRun: false, duplicate: true };
  // The task comes first. If it can not be made, no run with only an intake record is left behind.
  await recordIntake(run, req, receivedAt);
  return { run, task: String(task.id), dryRun: false };
}

// One intake record per run. For a webhook event the name comes from the event time, and Blob refuses
// a second write to a name that exists, so a redelivery adds no second record.
async function recordIntake(run: string, req: ScanRequest, now: number) {
  const pathname = `runs/${run}/${String(req.eventId && req.deployedAt ? req.deployedAt : now).padStart(13, '0')}-0000.json`;
  const { eventId: _eventId, ...shown } = req; // the record is public and does not need the event id
  const body = JSON.stringify({ run, seq: now, at: new Date(now).toISOString(), kind: 'intake', data: { ...shown, dryRun: dryRun() } });
  if (dryRun() || !process.env.BLOB_READ_WRITE_TOKEN) {
    console.log(`[dry-run] blob put ${pathname} ${body}`);
    return;
  }
  const { put } = await import('@vercel/blob');
  try {
    await put(pathname, body, { access: 'public', addRandomSuffix: false, contentType: 'application/json', token: process.env.BLOB_READ_WRITE_TOKEN });
  } catch (e) {
    if (req.eventId && /already exists/i.test(e instanceof Error ? e.message : String(e))) return;
    throw e;
  }
}

// One "Scan now" per 5-minute window across all instances. The window number is the marker's name, and
// Blob refuses a second write to a name that exists, so the one write is both the check and the claim:
// of any number of clicks that arrive together, one write lands. No list() first.
// Without a Blob token (dev, dry-run) it falls back to this instance's memory.
let lastSlotLocal = -1;
export async function tryAllowed(windowMs = 5 * 60_000): Promise<{ ok: boolean; retryInSec: number }> {
  const now = Date.now();
  const slot = Math.floor(now / windowMs);
  const wait = { ok: false, retryInSec: Math.max(1, Math.ceil(((slot + 1) * windowMs - now) / 1000)) };
  if (slot === lastSlotLocal) return wait;
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (token && !dryRun()) {
    const { put } = await import('@vercel/blob');
    try {
      await put(`try/${slot}.json`, '{}', { access: 'public', addRandomSuffix: false, allowOverwrite: false, contentType: 'application/json', token });
    } catch (e) {
      // "This blob already exists": another click took this window. Any other failure also means
      // this click did not claim the window, so it queues no scan.
      const msg = e instanceof Error ? e.message : String(e);
      if (!/already exists/i.test(msg)) console.error(`[try] marker write failed, answering "wait": ${msg}`);
      return wait;
    }
  }
  lastSlotLocal = slot;
  return { ok: true, retryInSec: 0 };
}
