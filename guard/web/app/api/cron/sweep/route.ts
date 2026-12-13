// Weekly Vercel Cron (vercel.json): one scan task per connected project. Today that is elf-orders.
import { createHash, timingSafeEqual } from 'node:crypto';
import { createScanTask } from '@/lib/intake';

export const dynamic = 'force-dynamic';

// Vercel Cron sends "Authorization: Bearer <CRON_SECRET>". With no secret set the route is closed, not
// open: anyone could otherwise queue scans in a loop. Both sides are hashed so the compare takes the
// same time whatever was sent.
function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const digest = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(digest(req.headers.get('authorization') ?? ''), digest(`Bearer ${secret}`));
}

export async function GET(req: Request) {
  if (!authorized(req)) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const projects = [{ name: 'elf-orders', ref: process.env.ELF_BASE_REF || 'main' }];
  const queued = [];
  for (const p of projects) queued.push({ project: p.name, ...(await createScanTask({ source: 'sweep', ref: p.ref })) });
  return Response.json({ queued });
}
