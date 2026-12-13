// Turns a RunView into the small, serializable shape the 3D workshop and its captions need.
// Everything shown comes from the run record; nothing here is invented.
import type { RunView } from '@/lib/runs';

export interface WorkshopAttack {
  id: string;
  title: string;
  before: boolean; // got in on the deployed build
  after: boolean | null; // got in on the fixed build (null = not re-attacked yet)
  state: 'fixed' | 'blocked' | 'working' | 'not found';
  request?: string;
  status?: number;
  rounds: number;
  fix?: string; // first fix summary from the Droid
  verdict?: string; // reviewer verdict, or 'skipped'
  pr?: string;
  preview?: string;
}

export interface WorkshopData {
  runId: string;
  ref: string | null;
  source: string;
  sampleNote: string | null;
  attacks: WorkshopAttack[];
  gotInBefore: number;
  gotInAfter: number;
  applicable: number;
  smokeAfter: { ok: number; total: number } | null;
  prs: number;
  minutesToFirstPr: number | null;
  deployedAt: string | null;
}

export function toWorkshop(run: RunView): WorkshopData {
  const scan = run.events.find((e) => e.kind === 'scan' && e.data.status === 'done');
  const evidence = new Map<string, { request?: string; status?: number }>(
    (scan?.data.attacks ?? []).map((a: any) => [a.id, a.evidence ?? {}]),
  );
  const attacks: WorkshopAttack[] = run.attacks.map((a) => {
    const mine = run.events.filter((e) => e.attack === a.id);
    const fix = mine.find((e) => e.kind === 'fix_round' && e.data.changed);
    const review = mine.filter((e) => e.kind === 'review').at(-1);
    return {
      id: a.id,
      title: a.title,
      before: a.before,
      after: a.after,
      state: a.state,
      request: evidence.get(a.id)?.request,
      status: evidence.get(a.id)?.status,
      rounds: a.rounds,
      fix: fix?.data.summary,
      verdict: review ? (review.data.skipped ? 'skipped' : String(review.data.verdict ?? '')) : undefined,
      pr: a.pr,
      preview: a.preview,
    };
  });
  const notes: string[] = [];
  if (run.source === 'sample') notes.push('Sample run: no live run has been recorded yet.');
  if (run.dryRun) notes.push('Recorded in a dry run, so no Board writes, pushes or pull requests happened.');
  if (run.fakeDroid) notes.push('The fixer was a stand-in script, not a Droid.');
  return {
    runId: run.id,
    ref: run.ref ?? null,
    source: run.source,
    sampleNote: notes.length ? notes.join(' ') : null,
    attacks,
    gotInBefore: run.gotInBefore,
    gotInAfter: run.gotInAfter,
    applicable: run.applicable,
    smokeAfter: run.smokeAfter,
    prs: attacks.filter((a) => a.state === 'fixed').length,
    minutesToFirstPr: run.minutesToFirstPr,
    deployedAt: run.deployedAt ? new Date(run.deployedAt).toISOString() : null,
  };
}
