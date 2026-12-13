import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NAME } from '@/lib/brand';
import { AutoRefresh } from '../../auto-refresh';
import { LocalTime } from '../../local-time';
import { loadRun, runIdTime } from '../../run-data';
import { MaybeLink, SourceNotes, Verdict } from '../../run-view';
import { TARGET } from '../../site';
import { duration, phaseLabel, plural, shortRef, sourceLabel, type Finding, type Trace } from '../../trace';
import { IntakeStep, OtherStep, ScanDoneStep, ScanStartStep, TaskTrace } from './trace-steps';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return { title: `Run ${id} | ${NAME}` };
}

// ---------- wording ----------
function headline(t: Trace): string {
  const n = t.gotIn;
  switch (t.phase) {
    case 'waiting':
      return t.active ? 'Scan queued. Waiting for the scanner to claim it.' : 'This scan was queued and never claimed.';
    case 'scanning':
      return t.active ? 'The scanner is attacking a copy of the deploy now.' : 'The scan started and did not finish.';
    case 'clean':
      return t.applicable ? `None of the ${t.applicable} attacks got in.` : 'No attack got in.';
    case 'fixed':
      return n === 1 ? '1 attack got in. It is blocked after the fix.' : `${n} attacks got in. ${n === 2 ? 'Both' : `All ${n}`} are blocked after the fix.`;
    default: {
      const parts = [`${plural(n, 'attack')} got in.`];
      if (t.fixed) parts.push(`${t.fixed} ${t.fixed === 1 ? 'is' : 'are'} blocked after the fix.`);
      if (t.asked) parts.push(`${t.asked} went to the owner with a question.`);
      const started = t.findings.some((f) => f.state === 'working');
      if (t.inProgress) {
        parts.push(
          !t.active ? `${t.inProgress} unfinished.`
          : started || t.fixed || t.asked ? `${t.inProgress} still in progress.`
          : `${t.inProgress === 1 ? 'Its fix task is' : 'Their fix tasks are'} on the Board, waiting for the fixer.`,
        );
      }
      return parts.join(' ');
    }
  }
}

function clockNote(t: Trace): string {
  if (t.t0 === null) return 'These records carry no times.';
  if (t.source === 'deploy') return 'Times count from the deploy.';
  if (t.intake || t.t0 !== t.startMs) return 'Times count from the scan request.';
  return 'Times count from the first record of the run.';
}

// ---------- top of the page ----------
function Score({ t }: { t: Trace }) {
  const scanned = Boolean(t.scanDone) || t.findings.length > 0;
  const total = t.applicable;
  return (
    <section className="score" aria-label="Before and after the fix">
      <div className={`tile${t.gotIn ? ' hot' : ''}`}>
        <p className="label">Before the fix</p>
        {scanned ? (
          <>
            <p className="tile-num">{t.gotIn} of {total}</p>
            <p className="tile-text">{total === 1 ? 'attack' : 'attacks'} got in</p>
          </>
        ) : (
          <>
            <p className="tile-num quiet">No result yet</p>
            <p className="tile-text">The scan has not finished.</p>
          </>
        )}
      </div>
      <div className={`tile${scanned && t.gotIn && t.checked && t.stillIn ? ' hot' : ''}`}>
        <p className="label">{scanned && t.inProgress && t.checked ? 'After the fixes so far' : 'After the fix'}</p>
        {!scanned ? (
          <>
            <p className="tile-num quiet">No result yet</p>
            <p className="tile-text">Fixes start after the scan.</p>
          </>
        ) : !t.gotIn ? (
          <>
            <p className="tile-num">Nothing to fix</p>
            <p className="tile-text">No attack got in, so no fix task was created.</p>
          </>
        ) : !t.checked ? (
          <>
            <p className="tile-num quiet">Not re-attacked yet</p>
            <p className="tile-text">No fix has finished a round.</p>
          </>
        ) : (
          <>
            <p className="tile-num">{t.stillIn} of {total}</p>
            <p className="tile-text">{t.stillIn === 1 ? 'still gets in' : t.stillIn ? 'still get in' : 'get in'}</p>
          </>
        )}
      </div>
    </section>
  );
}

function Outcome({ f, t }: { f: Finding; t: Trace }) {
  if (f.state === 'fixed') {
    const round = f.ship?.rounds ?? f.rounds;
    return (
      <>
        <p>
          <strong>Fixed{round ? ` in round ${round}` : ''}.</strong>{' '}
          {f.ship?.real ? (
            <>
              <MaybeLink href={f.ship.pr} real>Draft pull request</MaybeLink>
              {f.ship.pr && f.ship.preview ? ', ' : null}
              <MaybeLink href={f.ship.preview} real>Preview</MaybeLink>
            </>
          ) : (
            <span className="muted">No real pull request in this run.</span>
          )}
        </p>
      </>
    );
  }
  if (f.state === 'asked') {
    const lead = f.last?.held
      ? 'The fix held. The fixer asked the owner before opening a pull request.'
      : f.rounds
        ? `Not fixed after ${plural(f.rounds, 'round')}. The fixer asked the owner.`
        : 'The fixer could not start. It asked the owner.';
    return (
      <>
        <p><strong className="hot">{lead}</strong></p>
        <p className="quote">{f.question}</p>
      </>
    );
  }
  if (!t.active) return <p className="muted">Unfinished. {f.rounds ? `The records stop in round ${f.rounds}.` : 'No fix round was recorded.'}</p>;
  if (f.state === 'working') return <p>Fix in progress, round {f.rounds || 1}.</p>;
  return <p>Waiting for the fixer to claim the task.</p>;
}

function Results({ t }: { t: Trace }) {
  if (!t.findings.length) return null;
  return (
    <ol className="results" aria-label="Each attack, before and after">
      {t.findings.map((f) => (
        <li key={f.id} className="result">
          <div className="result-name">
            <p>
              <span className="aid">{f.id}</span> {f.title}
            </p>
            <p className="small">
              <a href={`#task-${f.id}`}>{f.task ? `Trace Board task ${f.task}` : 'Trace this task'}</a>
            </p>
          </div>
          <div className="ba">
            <span className="label ba-l1">Before</span>
            <span className="ba-p1"><Verdict gotIn={f.before?.gotIn ?? true} big /></span>
            <span className="mono code ba-c1">{f.before?.evidence.status ? `HTTP ${f.before.evidence.status}` : ''}</span>
            <span className="arrow" aria-hidden="true">&rarr;</span>
            <span className="label ba-l2">After</span>
            <span className="ba-p2">
              {f.last ? <Verdict gotIn={f.last.obs?.gotIn} again big /> : <span className="pill wait big">Not yet</span>}
            </span>
            <span className="mono code ba-c2">{f.last?.obs?.evidence.status ? `HTTP ${f.last.obs.evidence.status}` : ''}</span>
          </div>
          <div className="result-out">
            <Outcome f={f} t={t} />
            {f.last && f.last.brokeFlow && f.last.obs?.gotIn === false ? (
              <p className="hot small">The last fix blocked the attack but broke a normal flow, so it was not accepted.</p>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

function KeyFacts({ t }: { t: Trace }) {
  const notApplicable = t.attacks.filter((a) => !a.applicable).length;
  const prs = t.findings.filter((f) => f.state === 'fixed' && f.ship?.real).length;
  const rows = ([
    [`${t.source === 'deploy' ? 'Deploy' : 'Start'} to first draft pull request`, t.minutesToFirstPr !== null ? `${t.minutesToFirstPr} min` : null],
    ['Normal flows on the fixed copies', t.flowsAfter ? `${t.flowsAfter.ok} of ${t.flowsAfter.total} still pass` : null],
    ['Draft pull requests', t.fixed ? (prs === t.fixed ? String(prs) : `${t.fixed}, as stand-ins`) : null],
    ['Attacks run', t.attacks.length ? `${t.attacks.length}${notApplicable ? `, ${notApplicable} not applicable` : ''}` : null],
  ] as [string, string | null][]).filter(([, v]) => v !== null);
  if (!rows.length) return null;
  return (
    <dl className="stats">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

// ---------- a run with no records yet ----------
function Pending({ id }: { id: string }) {
  return (
    <main className="wrap">
      <p className="crumb"><Link href="/">All runs</Link></p>
      <p className="label">Run <span className="id">{id}</span></p>
      <h1>No records for this run yet.</h1>
      <p className="lede">
        If you just queued it, the first record shows up when the scanner claims the task from the Board. This page refreshes on its own.
      </p>
      <AutoRefresh />
    </main>
  );
}

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = await loadRun(id);
  if (!t) {
    const idTime = runIdTime(id);
    if (idTime !== null && Math.abs(Date.now() - idTime) < 20 * 60_000) return <Pending id={id} />;
    notFound();
  }
  const took = t.t0 !== null && t.lastMs !== null && !t.active ? duration(t.lastMs - t.t0) : null;
  return (
    <main className="wrap">
      <p className="crumb"><Link href="/">All runs</Link></p>
      <p className="label">
        Run <span className="id">{t.id}</span> {t.sample ? <span className="tag">Sample</span> : t.dryRun ? <span className="tag">Dry run</span> : null}{' '}
        <span className={`tag${t.phase === 'asked' ? ' hot' : ''}`}>{phaseLabel(t)}</span>
      </p>
      <h1>{headline(t)}</h1>
      <p className="meta">
        {TARGET.name}
        {t.ref ? ` at ${shortRef(t.ref)}` : ''}, from {sourceLabel(t.source)}
        {t.startMs !== null ? <>. Started <LocalTime ms={t.startMs} /></> : null}
        {took ? `. Records span ${took}` : ''}.
      </p>
      {t.active ? <p className="live">Live. This page refreshes every 5 seconds.</p> : null}
      <SourceNotes trace={t} />

      <Score t={t} />
      <Results t={t} />
      <KeyFacts t={t} />

      <section className="trace-sec">
        <h2>Trace</h2>
        <p className="muted">
          Read it top to bottom. Each step shows who acted, when, the Board task it worked on, and the evidence it left. {clockNote(t)}
          {!t.sample && !t.dryRun ? " The task ids are the ids on the owner's private Vercel Board channel, where the same evidence is posted as replies." : ''}
        </p>
        <p className="muted small">
          intake, scanner, fixer and reviewer are Board profiles. The checker is plain code that re-runs the attack under the fixer&apos;s claim. The owner is the person who merges.
        </p>
        <ol className="trace run-steps">
          <IntakeStep t={t} />
          <ScanStartStep t={t} />
          <ScanDoneStep t={t} />
          {t.other.map((e) => (
            <OtherStep key={e.key} e={e} t={t} />
          ))}
        </ol>
        {t.findings.map((f) => (
          <TaskTrace key={f.id} f={f} t={t} />
        ))}
        {t.phase === 'clean' ? <p className="muted">No attack got in, so no fix task was created.</p> : null}
      </section>
      {t.active ? <AutoRefresh /> : null}
    </main>
  );
}
