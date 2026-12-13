// The timeline of a run: the run-level steps (intake, claim, scan) and one section per fix task.
import type { ReactNode } from 'react';
import { LocalTime } from '../../local-time';
import { Diff, Facts, Flows, MaybeLink, ObsVerdict, ProbeList, ProbeTable, Sha, Step, Verdict } from '../../run-view';
import { TARGET } from '../../site';
import {
  actorOf,
  boardReal,
  branchUrl,
  checkOf,
  commitUrl,
  findingStatus,
  fixOf,
  flowCount,
  gitReal,
  reviewOf,
  shortRef,
  sourceLabel,
  str,
  taskOf,
  type Ev,
  type Finding,
  type Trace,
} from '../../trace';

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

// The actor, task and its stand-in flag of one record, for a Step.
function stepOf(e: Ev, who: string, task?: string) {
  return { who: actorOf(e, who), ms: e.ms, task: taskOf(e, task), taskStandIn: !boardReal(e) };
}

function CommitRef({ e, t, sha, branch }: { e: Ev; t: Trace; sha?: string; branch?: string }) {
  const real = gitReal(e, t.sample);
  if (!sha && !branch) return null;
  return (
    <>
      {sha ? <Sha sha={sha} href={real ? commitUrl(sha) : undefined} /> : null}
      {sha && branch ? ' on ' : null}
      {branch ? real ? <a target="_blank" rel="noopener noreferrer" href={branchUrl(branch)}>{branch}</a> : branch : null}
    </>
  );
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
    <Step {...stepOf(e, 'intake', t.scanTask)} trace={t} title={title}>
      <Facts
        rows={[
          ['App', TARGET.name],
          ['Commit or branch', str(e.data.ref)],
          ['Deployment', t.deploymentUrl ? <MaybeLink key="d" href={t.deploymentUrl} real={!t.sample && e.data.dryRun !== true} /> : null],
        ]}
      />
      {e.data.dryRun === true ? <p className="muted small">Dry run: the task was logged, not posted to the Board.</p> : null}
      {!t.scanStart && !t.scanDone ? (
        <p className={t.stalled ? 'hot' : 'live'}>
          {t.stalled ? 'Stalled: no worker claimed the scan task.' : 'Scan queued, waiting for the worker.'}
        </p>
      ) : null}
    </Step>
  );
}

export function ScanStartStep({ t }: { t: Trace }) {
  const e = t.scanStart;
  if (!e) return null;
  return (
    <Step {...stepOf(e, 'scanner', t.scanTask)} trace={t} title="Claimed the scan task">
      <p>
        Next it boots {shortRef(str(e.data.ref)) ?? 'the deployed commit'} as a throwaway copy and attacks the copy, never the live app.
      </p>
      {!t.scanDone ? (
        <p className={t.stalled ? 'hot' : 'live'}>{t.stalled ? 'Stalled: no scan result was recorded after this.' : 'Scanning now.'}</p>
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
      {...stepOf(e, 'scanner', t.scanTask)}
      trace={t}
      tone={t.gotIn ? 'hot' : undefined}
      title={`Attacked the copy: ${t.gotIn} of ${t.applicable} ${t.applicable === 1 ? 'attack' : 'attacks'} got in`}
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
            <ProbeList attackId={a.id} obs={a} />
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
      <Step {...stepOf(e, 'fixer', f.task)} trace={t} title={`Round ${round}: ${author} changed no files`}>
        {fix.summary ? <p className="lead">{fix.summary}</p> : null}
        <Facts rows={[['Diagnosis', fix.diagnosis], ['Note for the next round', fix.lesson]]} />
      </Step>
    );
  }
  const href = fix.sha && gitReal(e, t.sample) ? commitUrl(fix.sha) : undefined;
  return (
    <Step {...stepOf(e, 'fixer', f.task)} trace={t} title={`Round ${round}: ${author} wrote a fix`}>
      {fix.summary ? <p className="lead">{fix.summary}</p> : null}
      <Facts
        rows={[
          ['Diagnosis', fix.diagnosis],
          ['Change', fix.change],
          ['Files', fix.files.length ? fix.files.join(', ') : null],
          ['Confidence', fix.confidence],
          ['Commit', fix.sha || fix.branch ? <CommitRef key="c" e={e} t={t} sha={fix.sha} branch={fix.branch} /> : null],
          ['Model', fix.model],
          ['Note for the next round', fix.lesson],
        ]}
      />
      {fix.diff ? (
        <Diff text={fix.diff} title={`Diff of round ${round}`} />
      ) : href ? (
        <p className="small">
          The diff is on GitHub: <a target="_blank" rel="noopener noreferrer" href={href}>commit {fix.sha!.slice(0, 7)}</a>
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
  return (
    <Step {...stepOf(e, 'checker', f.task)} trace={t} tone={c.held ? undefined : 'hot'} title={`Round ${round} re-attack: ${result}`}>
      <p>
        Plain code sent the same requests to a fresh build of {c.sha ? <>commit <CommitRef e={e} t={t} sha={c.sha} /></> : 'the fix'}
        {c.target ? ` ${whereText(c.target)}` : ''}. No model takes part in this step.
      </p>
      <ProbeTable attackId={f.id} before={f.before} after={c.obs} afterLabel={`After round ${round}`} />
      <Flows flows={c.flows} label={`Normal flows after round ${round}`} />
      <p>
        <strong className={c.held ? undefined : 'hot'}>
          {c.held
            ? 'The fix held: the attack is blocked and every normal flow still passes. Next, the reviewer.'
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
      <Step {...stepOf(e, 'reviewer', f.task)} trace={t} title={`Round ${e.round ?? '?'}: reviewer not asked`}>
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
    <Step {...stepOf(e, 'reviewer', f.task)} trace={t} tone={verdict === 'PASS' ? undefined : 'hot'} title={`Round ${e.round ?? '?'} review: ${verdict}`}>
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
  const sha = str(e.data.sha);
  return (
    <Step {...stepOf(e, 'publisher', f.task)} trace={t} title={real ? 'Opened a draft pull request' : 'Draft pull request (stand-in, nothing was opened)'}>
      <Facts
        rows={[
          ['Draft pull request', ship?.pr ? <MaybeLink key="pr" href={ship.pr} real={real} /> : 'not recorded'],
          ['Preview', ship?.preview ? <MaybeLink key="pv" href={ship.preview} real={real} /> : real ? 'Not found yet. Check the Vercel comment on the pull request.' : null],
          ['Branch and commit', ship?.branch || sha ? <CommitRef key="br" e={e} t={t} sha={sha} branch={ship?.branch} /> : null],
          ['Changed files', ship?.filesUrl ? <a key="fl" target="_blank" rel="noopener noreferrer" href={ship.filesUrl}>the diff on GitHub</a> : null],
        ]}
      />
      {!real ? <p className="muted small">These are stand-in values, so they are printed and not linked.</p> : null}
    </Step>
  );
}

function DoneStep({ e, f, t }: { e: Ev; f: Finding; t: Trace }) {
  const rounds = f.ship?.rounds ?? e.round;
  return (
    <Step {...stepOf(e, 'fixer', f.task)} trace={t} title="Completed the Board task">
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
    <Step {...stepOf(e, 'fixer', f.task)} trace={t} tone="hot" title="Asked the owner and blocked the task">
      <div className="ask">
        <p className="label">{!said || said.includes('?') ? 'Question for the owner' : 'Message for the owner'}</p>
        <p className="quote">{said ?? 'The question was not recorded.'}</p>
      </div>
      {verdict ? <p className="small">Reviewer verdict at that point: {verdict}.</p> : null}
    </Step>
  );
}

export function OtherStep({ e, t, task }: { e: Ev; t: Trace; task?: string }) {
  const body = JSON.stringify(e.data, null, 1);
  const said = str(e.data.text) ?? str(e.data.reply) ?? str(e.data.message) ?? str(e.data.reason);
  return (
    <Step {...stepOf(e, /owner/i.test(e.kind) ? 'owner' : 'factory', task)} trace={t} title={`Record: ${e.kind}${e.round ? ` (round ${e.round})` : ''}`}>
      {said ? <p className="quote">{said}</p> : null}
      {body && body !== '{}' ? (
        <details className="fold">
          <summary>Raw record</summary>
          <p className="mono">{body.length > 4000 ? `${body.slice(0, 4000)}...` : body}</p>
        </details>
      ) : null}
    </Step>
  );
}

// What happens next for one task, and who it waits on. Never tells the owner to merge when no real pull request exists.
function NextStep({ f, t }: { f: Finding; t: Trace }): ReactNode {
  // A stalled run stops as a whole, so a stalled task reads the run's last record. A queued task waits behind others.
  const since = f.state === 'stalled' ? t.lastMs : f.lastMs ?? t.lastMs;
  if (f.state === 'fixed' && f.ship?.real) {
    return (
      <Step who="owner" trace={t} title="Review the draft pull request and merge it on GitHub" ghost note="next step">
        <p>
          {f.ship.pr ? <><a target="_blank" rel="noopener noreferrer" href={f.ship.pr}>Open the draft pull request</a>. </> : null}
          The factory stops at a draft. It cannot merge, and a Board message does not count as approval.
        </p>
      </Step>
    );
  }
  if (f.state === 'fixed' && f.ship) {
    return (
      <li className="step-wait">
        {t.sample
          ? 'Nothing to merge: this sample opened no pull request. In a live run the owner reviews the draft pull request and merges it on GitHub.'
          : 'Nothing to merge: this dry run opened no pull request.'}
      </li>
    );
  }
  if (f.state === 'fixed') {
    return (
      <li className="step-wait">
        {t.stalled ? (
          <>
            The fix held and the review passed, but the records stop before a draft pull request was opened. Last record at{' '}
            <LocalTime ms={since} mode="time" />. Nothing to merge yet.
          </>
        ) : (
          'The fix held and the review passed. Waiting for the publisher to open the draft pull request. Nothing to merge yet.'
        )}
      </li>
    );
  }
  if (f.state === 'asked') {
    return (
      <Step who="owner" trace={t} title="Answer the question in the task thread on the Board" ghost note="next step">
        <p>The task stays blocked until the owner replies. No pull request was opened, so there is nothing to merge.</p>
      </Step>
    );
  }
  if (f.state === 'stalled') {
    return (
      <li className="step-wait hot">
        Stalled. No new record since <LocalTime ms={since} mode="time" />
        {f.rounds ? `, in round ${f.rounds}` : ', before the fixer claimed the task'}. Nothing waits on the owner yet.
      </li>
    );
  }
  const refresh = t.active ? ' This page refreshes on its own.' : '';
  return (
    <li className="step-wait">
      {f.state === 'working' ? `In progress, round ${f.rounds || 1}.${refresh}` : `Waiting for the fixer to claim this task.${refresh}`}
    </li>
  );
}

export function TaskTrace({ f, t }: { f: Finding; t: Trace }) {
  const steps: ReactNode[] = [];
  for (const e of f.events) {
    switch (e.kind) {
      case 'fix_queued':
        steps.push(
          <Step key={e.key} {...stepOf(e, 'scanner', f.task)} trace={t} title="Created the fix task. Handoff to the fixer.">
            <p>The task carries the attack evidence and the normal flows that must keep working.</p>
            <ProbeList attackId={f.id} obs={f.before} />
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
  steps.push(<NextStep key="next" f={f} t={t} />);
  const hot = f.state === 'asked' || f.state === 'stalled';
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
          <span className={`tag${hot ? ' hot' : ''}`}>{findingStatus(f)}</span>
        </div>
      </header>
      <ol className="trace">{steps}</ol>
    </section>
  );
}
