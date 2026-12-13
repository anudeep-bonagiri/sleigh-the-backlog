// "Scan now" for judges: the same scan task as a deploy, at most one per 5-minute window.
import { createScanTask, tryAllowed } from '@/lib/intake';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const wantsHtml = (req.headers.get('accept') ?? '').includes('text/html');
  const back = (q: string) => Response.redirect(new URL(`/?scan=${q}`, req.url), 303);
  const gate = await tryAllowed();
  if (!gate.ok) {
    return wantsHtml ? back(`wait-${gate.retryInSec}`) : Response.json({ error: 'one scan per 5 minutes', retryInSec: gate.retryInSec }, { status: 429 });
  }
  const out = await createScanTask({ source: 'try', ref: process.env.ELF_BASE_REF || 'main' });
  return wantsHtml ? back(out.dryRun ? 'dry-run' : `queued-${out.run}`) : Response.json({ queued: true, ...out });
}
