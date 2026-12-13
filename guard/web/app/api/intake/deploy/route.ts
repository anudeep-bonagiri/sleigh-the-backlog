// Vercel webhook (deployment.succeeded for elf-orders) -> verify x-vercel-signature -> scan task.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { createScanTask } from '@/lib/intake';

export const dynamic = 'force-dynamic';

function signatureOk(raw: string, header: string | null, secret: string): boolean {
  if (!header) return false;
  const expected = createHmac('sha1', secret).update(raw).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(header.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}

// A delivery older than this is dropped: a retry storm or a replay of a captured delivery.
const MAX_EVENT_AGE_MS = 10 * 60_000;

// event.createdAt as epoch ms. Accepts ms, seconds or a date string. null when there is none.
function eventTime(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) || Date.parse(v) : NaN;
  if (!Number.isFinite(n) || n <= 0) return null;
  return n < 1e11 ? n * 1000 : n;
}

export async function POST(req: Request) {
  const secret = process.env.VERCEL_WEBHOOK_SECRET;
  if (!secret) return Response.json({ error: 'VERCEL_WEBHOOK_SECRET is not set' }, { status: 500 });
  const raw = await req.text(); // the raw body, before any parsing, is what Vercel signed
  if (!signatureOk(raw, req.headers.get('x-vercel-signature'), secret)) {
    return Response.json({ error: 'bad signature' }, { status: 403 });
  }
  let event: any;
  try { event = JSON.parse(raw); } catch { return Response.json({ error: 'bad json' }, { status: 400 }); }
  if (!event || typeof event !== 'object') return Response.json({ error: 'bad json' }, { status: 400 });
  if (event.type !== 'deployment.succeeded') return Response.json({ ignored: String(event.type) });

  const createdAt = eventTime(event.createdAt);
  if (createdAt !== null && Date.now() - createdAt > MAX_EVENT_AGE_MS) {
    return Response.json({ ignored: `event is ${Math.round((Date.now() - createdAt) / 60_000)} minutes old` });
  }

  // GUESS on payload fields: payload.deployment.{url, meta.githubCommitSha, meta.githubCommitRef}, payload.project.id, payload.name.
  const p = event.payload ?? {};
  const projectId = p.project?.id ?? p.projectId;
  const name = p.name ?? p.deployment?.name;
  const want = process.env.ELF_PROJECT_ID;
  if (want ? projectId !== want : name !== (process.env.ELF_PROJECT_NAME || 'elf-orders')) {
    return Response.json({ ignored: `project ${want ? projectId : name}` });
  }
  const meta = p.deployment?.meta ?? {};
  // The factory's own fix branches deploy too. Scanning them would queue fixes for the holes each
  // branch did not touch, which opens more branches, which deploy again: a loop. Skip them. A deploy
  // with no branch name can not be told apart from one of ours, so it is skipped as well.
  const branch = String(meta.githubCommitRef || '');
  if (!branch) return Response.json({ ignored: 'deploy has no branch name' });
  if (branch.startsWith('guard/')) return Response.json({ ignored: `factory branch ${branch}` });
  const ref = String(meta.githubCommitSha || branch);
  const url = p.deployment?.url ? `https://${String(p.deployment.url).replace(/^https?:\/\//, '')}` : undefined;

  // One Board task per event. The event id is the key. Without one, the signed body is: a redelivery
  // is byte for byte the same.
  const eventId = typeof event.id === 'string' && event.id ? event.id : `body-${createHash('sha256').update(raw).digest('hex')}`;
  const out = await createScanTask({ source: 'deploy', ref, branch, deploymentUrl: url, deployedAt: createdAt ?? undefined, eventId });
  return Response.json({ queued: !out.duplicate, ...out });
}
