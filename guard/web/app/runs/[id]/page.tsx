import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NAME } from '@/lib/brand';
import { getRun, type RunEvent } from '@/lib/runs';
import { RunHeader, SourceNote } from '../../run-view';

export const dynamic = 'force-dynamic';

const LABEL: Record<RunEvent['kind'], string> = {
  intake: 'Deploy received',
  scan: 'Scan',
  fix_queued: 'Fix task queued',
  fix_round: 'Droid fix',
  reattack: 'Re-attack',
  review: 'Reviewer Droid',
  pr: 'Draft PR',
  blocked: 'Asked the owner',
  done: 'Task completed',
};

function describe(e: RunEvent) {
  const d = e.data;
  switch (e.kind) {
    case 'intake': return `${d.source} of ${String(d.ref).slice(0, 12)}${d.deploymentUrl ? ` (${d.deploymentUrl})` : ''}`;
    case 'scan': return d.status === 'done'
      ? `${(d.attacks ?? []).filter((a: any) => a.applicable && a.succeeded).length} of ${(d.attacks ?? []).filter((a: any) => a.applicable).length} attacks got in on ${d.target}; flows ${(d.smoke ?? []).filter((s: any) => s.ok).length} of ${(d.smoke ?? []).length}`
      : `started on ${d.ref}`;
    case 'fix_queued': return `${d.title}. Evidence: ${d.evidence?.request} -> ${d.evidence?.status}`;
    case 'fix_round': return d.changed ? `${d.summary}. ${d.diagnosis} (confidence ${d.confidence}, commit ${String(d.sha).slice(0, 7)})` : `no change: ${d.summary}`;
    case 'reattack': return `${d.attack?.succeeded ? 'still got in' : 'blocked'} (${d.attack?.evidence?.status}); flows ${(d.smoke ?? []).filter((s: any) => s.ok).length} of ${(d.smoke ?? []).length}`;
    case 'review': return d.skipped ? 'skipped: the re-attack decided this round' : `${d.verdict}`;
    case 'pr': return `${d.pr}${d.preview ? `, Preview ${d.preview}` : ''}`;
    case 'blocked': return String(d.reason ?? '');
    case 'done': return `after ${d.rounds} round${d.rounds === 1 ? '' : 's'}`;
  }
}

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const run = await getRun(id);
  if (!run) notFound();
  const t0 = run.deployedAt ?? Date.parse(run.events[0].at);
  const since = (at: string) => {
    const s = Math.max(0, Math.round((Date.parse(at) - t0) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  return (
    <main>
      <p><Link href="/">{NAME}</Link></p>
      <h1 className="mono" style={{ fontSize: 22 }}>Run {run.id}</h1>
      <SourceNote run={run} />
      <RunHeader run={run} />
      <h2>Timeline</h2>
      <p className="muted" style={{ fontSize: 14 }}>Minutes:seconds since the deploy.</p>
      <table>
        <thead><tr><th>Time</th><th>Step</th><th>Attack</th><th>What happened</th></tr></thead>
        <tbody>
          {run.events.map((e) => (
            <tr key={`${e.seq}-${e.kind}-${e.attack ?? ''}`}>
              <td className="mono">{since(e.at)}</td>
              <td>{LABEL[e.kind]}{e.round ? ` (round ${e.round})` : ''}</td>
              <td>{e.attack ?? ''}</td>
              <td>
                {e.kind === 'pr' && e.data.pr ? (
                  <>
                    <a href={e.data.pr}>Draft PR</a>
                    {e.data.preview ? <> · <a href={e.data.preview}>Preview</a></> : null}
                  </>
                ) : (
                  describe(e)
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
