// The timeline of a run: the run-level steps (intake, claim, scan) and one section per fix task.
import type { ReactNode } from 'react';
import { Diff, EvidenceLines, Facts, Flows, MaybeLink, ObsVerdict, Side, Step, Verdict } from '../../run-view';
import { TARGET } from '../../site';
import { checkOf, fixOf, flowCount, reviewOf, shortRef, sourceLabel, str, type Ev, type Finding, type Trace } from '../../trace';

const sha7 = (sha?: string) => (sha ? sha.slice(0, 7) : undefined);

function whereText(target?: string): string {
  switch (target) {
    case 'sandbox': return 'in a fresh Vercel Sandbox';
    case 'local-boot': return 'booted on the worker machine';
    case 'local-target': return 'on a local server';
    case 'dry': return 'in a dry run with no real target';
    case undefined: return '';
    default: return `on ${target}`;
  }
}

function bootText(boot: unknown): string | undefined {
  if (!boot || typeof boot !== 'object') return undefined;
  const b = boot as Record<string, unknown>;
  const sec = (k: string) => (typeof b[k] === 'number' ? `${b[k]} s` : undefined);
  const parts = [
    sec('create') && `create ${sec('create')}`,
    sec('install') && `npm ci ${sec('install')}`,
    sec('build') && `build ${sec('build')}`,
    sec('start') && `start ${sec('start')}`,
  ].filter(Boolean);
  if (!sec('total') && !parts.length) return undefined;
  return `${sec('total') ?? 'time not recorded'}${parts.length ? ` (${parts.join(', ')})` : ''}`;
}

// ---------- timeline: the run-level steps ----------
export function IntakeStep({ t }: { t: Trace }) {
  const e = t.intake;
  if (!e) {
    if (!t.scanStart && !t.scanDone) return null;
    return (
      <Step who="intake" trace={t} title="Scan task created" task={t.scanTask} ghost note="no intake record">
        <p className="muted">
          This run has no intake record. Its scan task came from {sourceLabel(t.source)}, not from the deploy webhook.
        </p>
      </Step>
    );
  }
  const source = str(e.data.source);
  const title =
    source === 'deploy' ? 'Deploy received. Created the scan task.'
    : source === 'try' ? 'Scan requested with the Try it button. Created the scan task.'
    : source === 'sweep' ? 'Weekly sweep. Created the scan task.'
    : 'Created the scan task.';
  return (
    <Step who="intake" ms={e.ms} trace={t} title={title} task={t.scanTask}>
      <Facts
        rows={[
          ['App', TARGET.name],
          ['Commit or branch', str(e.data.ref)],
          ['Deployment', t.deploymentUrl ? <MaybeLink key="d" href={t.deploymentUrl} real={!t.sample && e.data.dryRun !== true} /> : null],
        ]}
      />
      {e.data.dryRun === true ? <p className="muted small">Dry run: the task was logged, not posted to the Board.</p> : null}
    </Step>
  );
}

export function ScanStartStep({ t }: { t: Trace }) {
  const e = t.scanStart;
  if (!e) return null;
  return (
    <Step who="scanner" ms={e.ms} trace={t} title="Claimed the scan task" task={t.scanTask}>
      <p>
        Next it boots {shortRef(str(e.data.ref)) ?? 'the deployed commit'} as a throwaway copy and attacks the copy, never the live app.
      </p>
      {!t.scanDone ? (
        <p className={t.active ? 'live' : 'muted'}>{t.active ? 'Scanning now. This page refreshes on its own.' : 'No scan result was recorded after this.'}</p>
      ) : null}
    </Step>
  );
}

export function ScanDoneStep({ t }: { t: Trace }) {
  const e = t.scanDone;
  if (!e) return null;
  const target = str(e.data.target);
  const queued = t.findings.filter((f) => f.task);
  const flows = flowCount(t.scanFlows);
  return (
    <Step
      who="scanner"
      ms={e.ms}
      trace={t}
      tone={t.gotIn ? 'hot' : undefined}
      title={`Attacked the copy: ${t.gotIn} of ${t.applicable} ${t.applicable === 1 ? 'attack' : 'attacks'} got in`}
      task={t.scanTask}
    >
      <Facts
        rows={[
          ['Where', target ? `${whereText(target).replace(/^(in|on) /, '')}${str(e.data.sandbox) ? ` (${str(e.data.sandbox)})` : ''}` : null],
          ['Boot time', bootText(e.data.boot)],
          ['Attacks', 'Plain code. No model decides whether an attack got in.'],
        ]}
      />
      <ul className="attacks">
        {t.attacks.map((a, i) => (
          <li key={a.id ?? i} className={a.applicable && a.gotIn === true ? 'in' : undefined}>
            <div className="attack-head">
              <p>
                <span className="aid">{a.id ?? '?'}</span> {a.title ?? 'Attack'}
              </p>
              <ObsVerdict obs={a} />
            </div>
            <EvidenceLines evidence={a.evidence} />
          </li>
        ))}
      </ul>
      {!t.attacks.length ? <p className="muted">The attack results were not recorded.</p> : null}
      <Flows flows={t.scanFlows} label="Normal flows on the deployed copy" />
      {queued.length ? (
        <div className="handoff">
          <p>
            <strong>Handoff to the fixer.</strong> One Board task per attack that got in
            {flows ? ', each with the evidence above and the list of flows that must keep working' : ''}:
          </p>
          <ul>
            {queued.map((f) => (
              <li key={f.id}>
                <a href={`#task-${f.id}`}>{f.id}</a> is task <span className="id">{f.task}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Step>
  );
}

// ---------- timeline: one fix task ----------
function FixStep({ e, f, t }: { e: Ev; f: Finding; t: Trace }) {
  const fix = fixOf(e);
  const round = e.round ?? '?';
  const author = e.data.droid === 'fake' ? 'a stand-in script' : 'the Droid';
  if (!fix.changed) {
    return (
      <Step who="fixer" ms={e.ms} trace={t} title={`Round ${round}: ${author} changed no files`} task={f.task}>
        {fix.summary ? <p className="lead">{fix.summary}</p> : null}
        <Facts rows={[['Diagnosis', fix.diagnosis], ['Note for the next round', fix.lesson]]} />
      </Step>
    );
  }
  const commitUrl = f.ship?.repoUrl && fix.sha ? `${f.ship.repoUrl}/commit/${fix.sha}` : undefined;
  return (
    <Step who="fixer" ms={e.ms} trace={t} title={`Round ${round}: ${author} wrote a fix`} task={f.task}>
      {fix.summary ? <p className="lead">{fix.summary}</p> : null}
      <Facts
        rows={[
          ['Diagnosis', fix.diagnosis],
          ['Change', fix.change],
          ['Files', fix.files.length ? fix.files.join(', ') : null],
          ['Confidence', fix.confidence],
          ['Commit', fix.sha ? `${sha7(fix.sha)}${fix.branch ? ` on ${fix.branch}` : ''}` : fix.branch],
          ['Model', fix.model],
          ['Note for the next round', fix.lesson],
        ]}
      />
      {fix.diff ? (
        <>
          <p className="label diff-label">Diff</p>
          <Diff text={fix.diff} />
        </>
      ) : commitUrl ? (
        <p className="small">
          The diff is on GitHub: <a href={commitUrl}>commit {sha7(fix.sha)}</a>
        </p>
      ) : (
        <p className="muted small">The diff was not recorded for this round.</p>
      )}
    </Step>
  );
}

function ReattackStep({ e, f, t }: { e: Ev; f: Finding; t: Trace }) {
  const c = checkOf(e);
  const gotIn = c.obs?.gotIn;
  const round = e.round ?? '?';
  const result =
    gotIn === true ? 'the attack still got in'
    : gotIn === false ? (c.brokeFlow ? 'the attack is blocked, but a normal flow broke' : 'the attack is blocked')
    : 'no result recorded';
  const sameRequest = !f.before?.evidence.request || !c.obs?.evidence.request || f.before.evidence.request === c.obs.evidence.request;
  return (
    <Step who="checker" ms={e.ms} trace={t} tone={c.held ? undefined : 'hot'} title={`Round ${round} re-attack: ${result}`} task={f.task}>
      <p>
        Plain code ran the same attack against a fresh build of {c.sha ? `commit ${sha7(c.sha)}` : 'the fix'}
        {c.target ? ` ${whereText(c.target)}` : ''}. No model takes part in this step.
      </p>
      <div className="pair">
        <Side label="Before the fix" obs={f.before} />
        <Side label={`After round ${round}`} obs={c.obs} again empty="The re-attack result was not recorded." />
      </div>
      {!sameRequest ? (
        <p className="muted small">
          The two requests differ because the attack tries every path it knows. It reports the first one that gets in, or the last one it tried.
        </p>
      ) : null}
      <Flows flows={c.flows} label={`Normal flows after round ${round}`} />
      <p>
        <strong className={c.held ? undefined : 'hot'}>
          {c.held
            ? 'The fix held: the attack is blocked and every normal flow still passes.'
            : gotIn === false
              ? 'Not accepted: the attack is blocked, but the fix broke a normal flow.'
              : gotIn === true
                ? 'The fix did not hold.'
                : 'No verdict: the re-attack result was not recorded.'}
        </strong>
      </p>
    </Step>
  );
}

function ReviewStep({ e, f, t }: { e: Ev; f: Finding; t: Trace }) {
  const r = reviewOf(e);
  if (r.skipped) {
    return (
      <Step who="reviewer" ms={e.ms} trace={t} title={`Round ${e.round ?? '?'}: reviewer not asked`} task={f.task}>
        <p className="muted">The re-attack had already failed this round. The plain-code result decides, so there was nothing to review.</p>
      </Step>
    );
  }
  const verdict = r.verdict ?? 'not recorded';
  const meaning =
    verdict === 'PASS' ? 'The diff and the evidence support the fix.'
    : verdict === 'FAIL' ? 'The reviewer found a gap. The fixer gets it for the next round.'
    : verdict === 'BLOCKED' ? 'The reviewer could not confirm the fix from the evidence it had.'
    : null;
  return (
    <Step who="reviewer" ms={e.ms} trace={t} tone={verdict === 'PASS' ? undefined : 'hot'} title={`Round ${e.round ?? '?'} review: ${verdict}`} task={f.task}>
      <p>
        A read-only {e.data.droid === 'fake' ? 'stand-in script' : 'Droid'} checked the diff against the attack evidence and the flow results.
        {meaning ? ` ${meaning}` : ''}
      </p>
      {r.lines.length ? (
        <ul className="review">
          {r.lines.map((l, i) =>
            l.kind === 'check' ? (
              <li key={i}>
                <span className={`mark${l.result === 'PASS' ? '' : ' hot'}`}>{l.result}</span> {l.text}
              </li>
            ) : l.kind === 'label' ? (
              <li key={i} className="plain"><strong>{l.text}</strong></li>
            ) : (
              <li key={i} className={l.kind === 'text' ? 'plain' : undefined}>{l.text}</li>
            ),
          )}
        </ul>
      ) : null}
    </Step>
  );
}

function ShipStep({ e, f, t }: { e: Ev; f: Finding; t: Trace }) {
  const ship = f.ship;
  const real = Boolean(ship?.real);
  return (
    <Step who="fixer" ms={e.ms} trace={t} title={real ? 'Opened a draft pull request' : 'Draft pull request (stand-in, nothing was opened)'} task={f.task}>
      <Facts
        rows={[
          ['Draft pull request', ship?.pr ? <MaybeLink key="pr" href={ship.pr} real={real} /> : 'not recorded'],
          ['Preview', ship?.preview ? <MaybeLink key="pv" href={ship.preview} real={real} /> : real ? 'Not found yet. Check the Vercel comment on the pull request.' : null],
          ['Branch', ship?.branch ? (ship.branchUrl ? <a key="br" href={ship.branchUrl}>{ship.branch}</a> : ship.branch) : null],
          ['Changed files', ship?.filesUrl ? <a key="fl" href={ship.filesUrl}>the diff on GitHub</a> : null],
        ]}
      />
      {!real ? <p className="muted small">These are stand-in values, so they are printed and not linked.</p> : null}
    </Step>
  );
}

function DoneStep({ e, f, t }: { e: Ev; f: Finding; t: Trace }) {
  const rounds = f.ship?.rounds ?? e.round;
  return (
    <Step who="fixer" ms={e.ms} trace={t} title="Completed the Board task" task={f.task}>
      <p>
        Result left on the task: {f.id} got in before, blocked after{rounds ? ` (round ${rounds})` : ''}.
      </p>
    </Step>
  );
}

function AskStep({ e, f, t }: { e: Ev; f: Finding; t: Trace }) {
  const verdict = str(e.data.verdict);
  const said = str(e.data.reason) ?? str(e.data.question);
  return (
    <Step who="fixer" ms={e.ms} trace={t} tone="hot" title="Asked the owner and blocked the task" task={f.task}>
      <div className="ask">
        <p className="label">{!said || said.includes('?') ? 'Question for the owner' : 'Message for the owner'}</p>
        <p className="quote">{said ?? 'The question was not recorded.'}</p>
      </div>
      {verdict ? <p className="small">Reviewer verdict at that point: {verdict}.</p> : null}
    </Step>
  );
}

export function OtherStep({ e, t, task }: { e: Ev; t: Trace; task?: string }) {
  const body = JSON.stringify(e.data);
  const said = str(e.data.text) ?? str(e.data.reply) ?? str(e.data.message) ?? str(e.data.reason);
  return (
    <Step who={/owner/i.test(e.kind) ? 'owner' : 'factory'} ms={e.ms} trace={t} title={`Record: ${e.kind}${e.round ? ` (round ${e.round})` : ''}`} task={task}>
      {said ? <p className="quote">{said}</p> : null}
      {body && body !== '{}' ? <p className="mono">{body.length > 600 ? `${body.slice(0, 600)}...` : body}</p> : null}
    </Step>
  );
}

export function TaskTrace({ f, t }: { f: Finding; t: Trace }) {
  const steps: ReactNode[] = [];
  for (const e of f.events) {
    switch (e.kind) {
      case 'fix_queued':
        steps.push(
          <Step key={e.key} who="scanner" ms={e.ms} trace={t} title="Created the fix task. Handoff to the fixer." task={f.task}>
            <p>The task carries the attack evidence and the normal flows that must keep working.</p>
            {f.before ? <EvidenceLines evidence={f.before.evidence} /> : null}
          </Step>,
        );
        break;
      case 'fix_round': steps.push(<FixStep key={e.key} e={e} f={f} t={t} />); break;
      case 'reattack': steps.push(<ReattackStep key={e.key} e={e} f={f} t={t} />); break;
      case 'review': steps.push(<ReviewStep key={e.key} e={e} f={f} t={t} />); break;
      case 'pr': steps.push(<ShipStep key={e.key} e={e} f={f} t={t} />); break;
      case 'done': steps.push(<DoneStep key={e.key} e={e} f={f} t={t} />); break;
      case 'blocked': steps.push(<AskStep key={e.key} e={e} f={f} t={t} />); break;
      default: steps.push(<OtherStep key={e.key} e={e} t={t} task={f.task} />);
    }
  }
  if (f.state === 'fixed') {
    steps.push(
      <Step key="owner" who="owner" trace={t} title="Review the draft pull request and merge it on GitHub" ghost note="next step">
        <p>The factory stops at a draft. It cannot merge, and a Board message does not count as approval.</p>
      </Step>,
    );
  } else if (f.state === 'asked') {
    steps.push(
      <Step key="owner" who="owner" trace={t} title="Answer the question in the task thread on the Board" ghost note="next step">
        <p>The task stays blocked until the owner replies.</p>
      </Step>,
    );
  } else {
    steps.push(
      <li key="wait" className="step-wait">
        {!t.active
          ? 'The records for this task stop here.'
          : f.state === 'working'
            ? 'In progress. This page refreshes on its own.'
            : 'Waiting for the fixer to claim this task. This page refreshes on its own.'}
      </li>,
    );
  }
  const status =
    f.state === 'fixed' ? `Fixed${f.ship?.rounds ? ` in round ${f.ship.rounds}` : ''}`
    : f.state === 'asked' ? 'Asked the owner'
    : f.state === 'working' ? (t.active ? `Round ${f.rounds || 1} in progress` : 'Unfinished')
    : t.active ? 'Waiting for the fixer' : 'Never claimed';
  return (
    <section className="task" id={`task-${f.id}`}>
      <header className="task-head">
        <div>
          <p className="label">Fix task{f.task ? <> <span className="id">{f.task}</span></> : null}</p>
          <h3>
            <span className="aid">{f.id}</span> {f.title}
          </h3>
        </div>
        <div className="task-ba">
          <span className="small muted">Before</span>
          <Verdict gotIn={f.before?.gotIn ?? true} />
          <span aria-hidden="true">&rarr;</span>
          <span className="small muted">After</span>
          {f.last ? <Verdict gotIn={f.last.obs?.gotIn} again /> : <span className="pill wait">Not yet</span>}
          <span className={`small${f.state === 'asked' ? ' hot' : ''}`}>{status}</span>
        </div>
      </header>
      <ol className="trace">{steps}</ol>
    </section>
  );
}
