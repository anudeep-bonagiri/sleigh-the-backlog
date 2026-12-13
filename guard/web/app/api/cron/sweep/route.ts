// Weekly Vercel Cron (vercel.json): one scan task per connected project. Today that is elf-orders.
import { createScanTask } from '@/lib/intake';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get('authorization') !== `Bearer ${secret}`) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }
  const projects = [{ name: 'elf-orders', ref: process.env.ELF_BASE_REF || 'main' }];
  const queued = [];
  for (const p of projects) queued.push({ project: p.name, ...(await createScanTask({ source: 'sweep', ref: p.ref })) });
  return Response.json({ queued });
}
