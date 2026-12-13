// Vercel webhook (deployment.succeeded for elf-orders) -> verify x-vercel-signature -> scan task.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { createScanTask } from '@/lib/intake';

export const dynamic = 'force-dynamic';

function signatureOk(raw: string, header: string | null, secret: string): boolean {
  if (!header) return false;
  const expected = createHmac('sha1', secret).update(raw).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(header.trim());
  return a.length === b.length && timingSafeEqual(a, b);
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
  if (event.type !== 'deployment.succeeded') return Response.json({ ignored: event.type });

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
  const deployedAt = Number(event.createdAt) || Date.now();

  const out = await createScanTask({ source: 'deploy', ref, branch, deploymentUrl: url, deployedAt });
  return Response.json({ queued: true, ...out });
}
