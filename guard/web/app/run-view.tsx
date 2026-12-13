import type { RunView } from '@/lib/runs';

const yesNo = (gotIn: boolean | null) =>
  gotIn === null ? <span className="muted">not yet</span> : gotIn ? <span className="in">got in</span> : <span className="out">blocked</span>;

export function SourceNote({ run }: { run: RunView }) {
  if (run.source === 'sample' || run.dryRun || run.fakeDroid) {
    return (
      <p className="note">
        {run.source === 'sample' ? 'Sample run. No live run has been recorded yet. ' : ''}
        {run.dryRun ? 'Recorded in a dry run: no Board writes, pushes or pull requests happened. ' : ''}
        {run.fakeDroid ? 'The fixer was a stand-in script, not a Droid.' : ''}
      </p>
    );
  }
  return null;
}

export function RunHeader({ run }: { run: RunView }) {
  const fixed = run.attacks.filter((a) => a.state === 'fixed').length;
  return (
    <>
      <div className="stats">
        <div className="stat">
          <div className="k">Attacks that got in, before</div>
          <div className="v">{run.gotInBefore} of {run.applicable}</div>
        </div>
        <div className="stat">
          <div className="k">Still getting in, after</div>
          <div className="v">{run.gotInAfter} of {run.applicable}</div>
        </div>
        <div className="stat">
          <div className="k">Deploy to first draft PR</div>
          <div className="v">{run.minutesToFirstPr === null ? '-' : `${run.minutesToFirstPr} min`}</div>
        </div>
        <div className="stat">
          <div className="k">Normal flows passing after</div>
          <div className="v">{run.smokeAfter ? `${run.smokeAfter.ok} of ${run.smokeAfter.total}` : '-'}</div>
        </div>
      </div>
      <p className="muted" style={{ fontSize: 14 }}>
        {fixed} draft PR{fixed === 1 ? '' : 's'}{run.minutesToLastPr !== null ? `, all opened within ${run.minutesToLastPr} min of the deploy` : ''}. Ref {run.ref ?? '-'}.
      </p>
      <table>
        <thead>
          <tr><th>Attack</th><th>Before</th><th>After</th><th>Rounds</th><th>Result</th></tr>
        </thead>
        <tbody>
          {run.attacks.map((a) => (
            <tr key={a.id}>
              <td><strong>{a.id}</strong> {a.title}</td>
              <td>{yesNo(a.before)}</td>
              <td>{yesNo(a.after)}</td>
              <td>{a.rounds || '-'}</td>
              <td>
                {a.state === 'fixed' ? (
                  <>
                    {a.pr ? <a href={a.pr}>Draft PR</a> : 'PR'}
                    {a.preview ? <> · <a href={a.preview}>Preview</a></> : null}
                  </>
                ) : a.state === 'blocked' ? (
                  <span title={a.reason}>asked the owner</span>
                ) : (
                  <span className="muted">{a.state}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
