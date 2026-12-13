// The Findings tab: one alert-style card per attack that got in, with its fix, and a table of every check
// the scan ran. The Normal flows tab is here too.
import { plainTitle } from '@/lib/checks';
import { splitRequest } from '@/lib/proof';
import { BoardTask, Diff, Inline, MaybeLink, ProbeTable, Sha, Verdict } from '../../run-view';
import { CheckChips, StatusDot } from '../../status';
import {
  actorOf,
  boardReal,
  branchUrl,
  commitUrl,
  findingTone,
  fixOf,
  flowCount,
  gitReal,
  notTested,
  plural,
  probesOf,
  reviewOf,
  reviewWord,
  type Ev,
  type Finding,
  type Flow,
  type Trace,
} from '../../trace';

const maxRound = (f: Finding) => Math.max(0, ...f.events.map((e) => e.round ?? 0));
// "A3: make ..." reads as "make ...": the card already says which check.
export const dropId = (id: string | null | undefined, text: string) => (id ? text.replace(new RegExp(`^${id}\\s*:\\s*`), '') : text);

// The fix the card shows: the round that held, else the latest round that changed files.
function shownFix(f: Finding): Ev | undefined {
  const rounds = f.events.filter((e) => e.kind === 'fix_round');
  const changed = rounds.filter((e) => fixOf(e).changed);
  if (f.fixedRound !== null) {
    const held = changed.filter((e) => e.round === f.fixedRound).at(-1);
    if (held) return held;
  }
  return changed.at(-1) ?? rounds.at(-1);
}

function reviewFor(f: Finding, round: number | null) {
  const ev = f.events.filter((e) => e.kind === 'review' && actorOf(e, 'reviewer') !== 'owner' && (round === null || e.round === round)).at(-1);
  return ev ? reviewOf(ev) : null;
}

// The Factory Droid is named once per page: in the fix card of the first finding.
function FixCard({ f, t, first }: { f: Finding; t: Trace; first: boolean }) {
  const agent = first ? 'the fixer agent (a Factory Droid)' : 'the fixer agent';
  const e = shownFix(f);
  if (!e) {
    return (
      <div className="fixcard">
        <p className="fix-by muted">{f.state === 'stalled' ? 'No fix was recorded before the run stalled.' : `${agent.charAt(0).toUpperCase()}${agent.slice(1)} has not written a fix yet.`}</p>
      </div>
    );
  }
  const fix = fixOf(e);
  const stand = e.data.droid === 'fake';
  const who = stand ? 'a stand-in script, not the fixer agent' : agent;
  const held = f.state === 'fixed';
  const lead = held ? 'AI-written fix by' : f.state === 'working' || f.state === 'queued' ? 'Latest AI-written fix by' : 'Last AI-written fix by';
  const check = f.last && (f.last.round === null || f.last.round === e.round) ? f.last : null;
  const review = reviewFor(f, e.round);
  const ship = f.ship;
  const real = Boolean(ship?.real);
  const commit = fix.sha && gitReal(e, t.sample) ? commitUrl(fix.sha) : undefined;
  const flows = flowCount(check?.flows ?? null);
  return (
    <div className="fixcard">
      <p className="fix-foot small">
        {check ? (
          <>
            <span className="kv"><strong>Same attack on a fresh build of this fix</strong> <Verdict gotIn={check.obs?.gotIn} again /></span>
            {flows ? <span className="kv">{flows.ok} of {flows.total} normal flows pass</span> : null}
          </>
        ) : (
          <span className="kv muted">Not re-attacked yet</span>
        )}
        {review && !review.skipped ? <span className="kv">Reviewer:<strong>{reviewWord(review.verdict)}</strong></span> : null}
        {maxRound(f) > 1 ? <span className="kv muted">{plural(maxRound(f), 'round')} in all, each in Activity</span> : null}
      </p>
      <div className="fix-head">
        <div className="fix-text">
          <p className="fix-by">
            {stand ? lead.replace('AI-written ', '') : lead} {who}, round {e.round ?? '?'}
            {!held && check?.obs?.gotIn === true ? '. It did not hold.' : ''}
          </p>
          {fix.summary ? <p className="fix-sum"><Inline text={dropId(f.id, fix.summary)} /></p> : null}
        </div>
        <div className="fix-actions">
          {real && ship?.pr ? (
            <a className="btn btn-sm" target="_blank" rel="noopener noreferrer" href={ship.pr}>Open draft pull request</a>
          ) : null}
          {real && ship?.preview ? (
            <a className="btn btn-sm btn-quiet" target="_blank" rel="noopener noreferrer" href={ship.preview}>Open Preview</a>
          ) : null}
          {!real && ship ? <span className="muted small">Stand-in pull request, nothing was opened</span> : null}
        </div>
      </div>
      {fix.diff ? (
        <Diff text={fix.diff} />
      ) : fix.files.length ? (
        <p className="fix-files small">
          Changed <code>{fix.files.join(', ')}</code>
          {ship?.filesUrl && real ? <> (<a target="_blank" rel="noopener noreferrer" href={ship.filesUrl}>diff on GitHub</a>)</> : commit ? <> (<a target="_blank" rel="noopener noreferrer" href={commit}>diff on GitHub</a>)</> : null}
        </p>
      ) : null}
    </div>
  );
}

function Rail({ f, t, first }: { f: Finding; t: Trace; first: boolean }) {
  const hit = probesOf(f.before).probes.find((p) => p.gotIn === true) ?? probesOf(f.before).probes[0];
  // Method and path only: a request body ({"price":0}) belongs in the table, not the route.
  const route = hit?.request ? splitRequest(hit.request).code.split(/\s+/).slice(0, 2).join(' ') : undefined;
  const e = shownFix(f);
  const fix = e ? fixOf(e) : null;
  const real = e ? gitReal(e, t.sample) : false;
  const branch = f.ship?.branch ?? fix?.branch;
  const sha = fix?.sha;
  const prNum = f.ship?.pr ? /\/pull\/(\d+)/.exec(f.ship.pr)?.[1] : undefined;
  const queued = f.events.find((x) => x.kind === 'fix_queued');
  const rows: [string, React.ReactNode][] = [
    ['Check', <span key="c">{f.id}</span>],
    ['Route', route ? <code key="r">{route}</code> : null],
    ['Branch', branch ? (real ? <a key="b" target="_blank" rel="noopener noreferrer" href={branchUrl(branch)}>{branch}</a> : <span key="b" className="standin">{branch}</span>) : null],
    ['Commit', sha ? <Sha key="s" sha={sha} href={real ? commitUrl(sha) : undefined} /> : null],
    ['Pull request', f.ship?.pr ? <MaybeLink key="p" href={f.ship.pr} real={Boolean(f.ship.real)}>{prNum ? `#${prNum}` : 'draft'}</MaybeLink> : f.openPr?.url ? <MaybeLink key="p" href={f.openPr.url} real>{f.openPr.num ? `#${f.openPr.num}` : 'draft'}</MaybeLink> : null],
  ];
  const task = f.task ? <BoardTask id={f.task} standIn={(queued ? !boardReal(queued) : false) || t.dryRun} sample={t.sample} help={first} /> : null;
  return (
    <aside className="rail" aria-label={`Facts about ${f.id}`}>
      <dl>
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {task ? <p className="rail-task">{task}</p> : null}
    </aside>
  );
}

export function FindingCard({ f, t, first = false }: { f: Finding; t: Trace; first?: boolean }) {
  return (
    <article className="card finding" id={`task-${f.id}`}>
      <div className="finding-main">
        <h3 className="finding-title">{plainTitle(f.id, f.title)}</h3>
        <div className="chips">
          <CheckChips id={f.id} />
          <StatusDot s={findingTone(f, t)} />
        </div>
        <ProbeTable
          attackId={f.id}
          before={f.before}
          after={f.last?.obs ?? null}
          afterLabel={f.last ? `After round ${f.last.round ?? '?'}` : 'After the fix'}
          missingAfter={f.state === 'open-pr' ? `fixed in draft PR${f.openPr?.num ? ` #${f.openPr.num}` : ''}` : undefined}
        />
        {f.state === 'asked' ? (
          <div className="needs">
            <p className="needs-head"><StatusDot s={{ tone: 'amber', word: 'Needs you' }} /></p>
            <p className="quote"><Inline text={f.question ?? 'The question was not recorded.'} /></p>
            <p className="small muted">Answer in the Board task thread. Nothing is opened or merged until you reply.</p>
          </div>
        ) : null}
        {f.state === 'open-pr' ? (
          <div className="fixcard">
            <div className="fix-head">
              <div className="fix-text">
                <p className="fix-by">
                  A fix for this hole already held in an earlier run and waits in draft pull request{f.openPr?.num ? ` #${f.openPr.num}` : ''}. This run filed no second fix task.
                </p>
              </div>
              <div className="fix-actions">
                {f.openPr?.url ? (
                  <a className="btn btn-sm" target="_blank" rel="noopener noreferrer" href={f.openPr.url}>Open draft pull request</a>
                ) : null}
              </div>
            </div>
          </div>
        ) : (
          <FixCard f={f} t={t} first={first} />
        )}
      </div>
      <Rail f={f} t={t} first={first} />
    </article>
  );
}

// Before and after in one cell: "Got in", then where the finding is now ("now fixed").
function nowOf(f: Finding, t: Trace) {
  const s = findingTone(f, t);
  return { tone: s.tone, word: f.state === 'fixed' ? 'now fixed' : s.word.toLowerCase() };
}

// Every check the scan ran, like a scanner's rule list for this run.
export function ChecksTable({ t }: { t: Trace }) {
  if (!t.attacks.length) return null;
  const byId = new Map(t.findings.map((f) => [f.id, f]));
  return (
    <section className="checks" aria-labelledby="checks-h">
      <h3 id="checks-h" className="sec-h">Every check in this scan <span className="count">{t.attacks.length}</span></h3>
      <table className="checks-table">
        <tbody>
          {t.attacks.map((a, i) => {
            const f = a.id ? byId.get(a.id) : undefined;
            return (
              <tr key={a.id ?? i}>
                <td className="mono ck-id">{a.id ?? '?'}</td>
                <td className="ck-title">
                  {f ? <a href={`#task-${f.id}`}>{plainTitle(a.id, a.title ?? 'Attack')}</a> : plainTitle(a.id, a.title ?? 'Attack')}
                  <span className="chips"><CheckChips id={a.id} /></span>
                </td>
                <td className="ck-result">
                  {a.applicable ? <Verdict gotIn={a.gotIn} /> : <span className="muted small">{notTested(a.id)}</span>}
                  {f ? <span className="ck-now"><StatusDot s={nowOf(f, t)} plain /></span> : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

// ---------- the Normal flows tab ----------
export function flowNames(t: Trace): string[] {
  const names: string[] = [];
  const add = (fl: Flow[] | null) => fl?.forEach((x) => { if (!names.includes(x.name)) names.push(x.name); });
  add(t.scanFlows);
  for (const f of t.findings) add(f.last?.flows ?? null);
  return names;
}

export function FlowsTab({ t }: { t: Trace }) {
  const names = flowNames(t);
  if (!names.length) return <p className="muted">No normal flows were recorded for this run.</p>;
  const cols: { label: string; flows: Flow[] | null }[] = [
    { label: 'On the deploy', flows: t.scanFlows },
    ...t.findings.filter((f) => f.last).map((f) => ({ label: `After fix ${f.id}`, flows: f.last!.flows })),
  ];
  return (
    <>
      <p className="muted small tab-lede">
        The things a real user does that must keep working. They run on the deployed copy, then again on every fixed copy. A fix that breaks one is not accepted.
      </p>
      <div className="table-scroll">
        <table className="flows-table">
          <thead>
            <tr>
              <th scope="col">Flow</th>
              {cols.map((c) => <th key={c.label} scope="col">{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {names.map((n) => (
              <tr key={n}>
                <td>
                  {n}
                  {t.scanFlows?.find((x) => x.name === n)?.detail ? <code className="flow-detail">{t.scanFlows.find((x) => x.name === n)!.detail}</code> : null}
                </td>
                {cols.map((c) => {
                  const r = c.flows?.find((x) => x.name === n);
                  return <td key={c.label} className={r ? (r.ok ? 'ok' : 'bad') : 'muted'}>{r ? (r.ok ? 'pass' : 'failed') : 'not run'}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
