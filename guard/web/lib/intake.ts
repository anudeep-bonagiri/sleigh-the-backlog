// Creates the [step=scan] Board task the worker claims, and writes the run's intake record.
// GUARD_DRY_RUN (default "1") makes both a logged no-op. Live: @vercel/board's board() with the
// deployment's OIDC token, writing as the "intake" profile.
export const dryRun = () => (process.env.GUARD_DRY_RUN ?? '1') !== '0';
const channel = () => process.env.BOARD_CHANNEL || 'factory-security';

export interface ScanRequest {
  source: 'deploy' | 'try' | 'sweep';
  ref: string; // commit sha or branch the Sandbox boots
  branch?: string; // branch a deploy came from; the fix PR targets it
  deploymentUrl?: string;
  deployedAt?: number;
}

export function newRunId(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `r${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}-${p(now.getUTCHours())}${p(now.getUTCMinutes())}-${Math.random().toString(36).slice(2, 6)}`;
}

export async function createScanTask(req: ScanRequest): Promise<{ run: string; task: string; dryRun: boolean }> {
  const run = newRunId();
  const labels: Record<string, string> = {
    step: 'scan',
    run,
    ref: req.ref,
    ...(req.branch ? { branch: req.branch } : {}),
    source: req.source,
    deployed: String(req.deployedAt ?? Date.now()),
  };
  const text = `Scan elf-orders@${req.ref.slice(0, 12)} (${req.source}${req.deploymentUrl ? `, ${req.deploymentUrl}` : ''})`;

  await recordIntake(run, req);
  if (dryRun()) {
    console.log(`[dry-run] board tasks create ${channel()} ${JSON.stringify(text)} labels=${JSON.stringify(labels)} as intake`);
    return { run, task: 'dry-run', dryRun: true };
  }
  const { board } = await import('@vercel/board');
  // GUESS: `id` on tasks.create is the idempotency key (the PostOptions field), keyed on the run.
  const { task } = await board().as('intake').tasks.create(channel(), { text, labels, id: `scan-${run}` });
  return { run, task: String(task.id), dryRun: false };
}

async function recordIntake(run: string, req: ScanRequest) {
  const now = Date.now();
  const pathname = `runs/${run}/${String(now).padStart(13, '0')}-0000.json`;
  const body = JSON.stringify({ run, seq: now, at: new Date(now).toISOString(), kind: 'intake', data: { ...req, dryRun: dryRun() } });
  if (dryRun() || !process.env.BLOB_READ_WRITE_TOKEN) {
    console.log(`[dry-run] blob put ${pathname} ${body}`);
    return;
  }
  const { put } = await import('@vercel/blob');
  await put(pathname, body, { access: 'public', addRandomSuffix: false, contentType: 'application/json', token: process.env.BLOB_READ_WRITE_TOKEN });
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
