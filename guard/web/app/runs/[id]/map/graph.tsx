// The security map drawn two ways from the same rows: a left-to-right graph on desktop (SVG lines under
// HTML boxes, positions from lib/map.ts) and a vertical list per check on a phone. Server components only.
import { Fragment, type ReactNode } from 'react';
import { COLUMNS, COL_W, COL_X, layout, type MapRow, type Task } from '@/lib/map';
import { MaybeLink, shortTask, Verdict } from '../../../run-view';
import { boardThreadUrl, TARGET } from '../../../site';
import { CheckChips, StatusDot } from '../../../status';
import type { Tone, Trace } from '../../../trace';

const Dot = ({ tone, text }: { tone: Tone; text: string }) => <StatusDot s={{ tone, word: text }} plain />;

// "A1 already has draft PR #4." links #4 when the run was live, else prints it.
function PrText({ text, real }: { text: string; real: boolean }) {
  const parts = text.split(/(#\d+)/);
  return (
    <>
      {parts.map((p, i) =>
        /^#\d+$/.test(p) ? (
          <MaybeLink key={i} href={`${TARGET.repo}/pull/${p.slice(1)}`} real={real}>{p}</MaybeLink>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

// ---------- what each column says, shared by the graph and the list ----------
function Result({ r }: { r: MapRow }) {
  return (
    <>
      {r.result.kind === 'got-in' ? <Verdict gotIn /> : r.result.kind === 'blocked' ? <Verdict gotIn={false} /> : r.result.kind === 'not-tested' ? <span className="smap-strong">Not tested</span> : <span className="muted">No result</span>}
      {r.result.detail ? <span className="smap-sub">{r.result.detail}</span> : null}
    </>
  );
}

function Fix({ r }: { r: MapRow }) {
  if (!r.fix) return <span className="smap-wait">{r.fixWait}</span>;
  const f = r.fix;
  return (
    <>
      <span className="smap-sub smap-lead">{f.who}, {f.round}</span>
      {f.branch ? <span className="smap-mono"><MaybeLink href={f.branchHref ?? f.branch} real={Boolean(f.branchHref)}>{f.branch}</MaybeLink></span> : null}
      {f.sha ? <span className="smap-mono">{f.shaHref ? <MaybeLink href={f.shaHref} real>{f.sha}</MaybeLink> : f.sha}</span> : null}
    </>
  );
}

function Recheck({ r }: { r: MapRow }) {
  if (!r.recheck) return <span className="smap-wait">{r.recheckWait}</span>;
  return (
    <>
      <Dot tone={r.recheck.code.tone} text={r.recheck.code.text} />
      <Dot tone={r.recheck.review.tone} text={r.recheck.review.text} />
    </>
  );
}

function Pr({ r, live }: { r: MapRow; live: boolean }) {
  const p = r.pr;
  if (!p) return null;
  if (p.num || p.href) {
    return (
      <>
        <span className="smap-strong">
          <MaybeLink href={p.href} real={p.real}>{p.num ? `#${p.num}` : 'draft'}</MaybeLink>
        </span>
        {p.note ? <span className="smap-sub">{p.note}</span> : null}
      </>
    );
  }
  return (
    <>
      {p.status ? <Dot tone={p.status.tone} text={p.status.text} /> : null}
      {p.note ? <span className="smap-sub smap-clamp" title={p.note}><PrText text={p.note} real={live} /></span> : null}
    </>
  );
}

function CheckBox({ r }: { r: MapRow }) {
  return (
    <>
      <span className="smap-check" title={r.title}>{r.check}</span>
      <span className="chips"><CheckChips id={r.check} /></span>
    </>
  );
}

// ---------- desktop: the graph ----------
function Box({ col, y, wait, children, label }: { col: number; y: number; wait?: boolean; children: ReactNode; label?: string }) {
  return (
    <div
      className={`smap-node${wait ? ' is-wait' : ''}`}
      style={{ left: `${COL_X[col]}%`, width: `${COL_W[col]}%`, top: `${y}px` }}
      aria-label={label}
    >
      {children}
    </div>
  );
}

export function Graph({ rows, live }: { rows: MapRow[]; live: boolean }) {
  const L = layout(rows);
  const pad = 8;
  return (
    <div className="smap-graph">
      <div className="smap-heads" aria-hidden="true">
        {COLUMNS.map((c, i) => (
          <span key={c} style={{ left: `${COL_X[i]}%`, width: `${COL_W[i]}%` }}>{c}</span>
        ))}
      </div>
      <div className="smap-canvas" style={{ height: `${L.height + pad * 2}px` }}>
        <svg className="smap-edges" viewBox={`0 ${-pad} 100 ${L.height + pad * 2}`} preserveAspectRatio="none" width="100%" height={L.height + pad * 2} aria-hidden="true" focusable="false">
          {L.edges.map((e) => (
            <path key={e.key} d={e.d} className={`smap-edge e-${e.tone}${e.reached ? '' : ' e-off'}`} vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        <div className="smap-nodes" style={{ top: `${pad}px` }}>
          {L.routes.map((n) => (
            <Box key={n.key} col={0} y={n.y} label="Route">
              <span className="smap-route">{n.route}</span>
            </Box>
          ))}
          {L.data.map((n) => (
            <Box key={n.key} col={1} y={n.y} label="Data at risk">
              <span className="smap-risk">{n.risk}</span>
            </Box>
          ))}
          {rows.map((r, i) => {
            const y = L.rowY[i];
            return (
              <Fragment key={r.key}>
                <Box col={2} y={y} label={`Check ${r.check}`}><CheckBox r={r} /></Box>
                <Box col={3} y={y} label="Result before the fix"><Result r={r} /></Box>
                {r.hole ? (
                  <>
                    <Box col={4} y={y} wait={!r.fix} label="Fix"><Fix r={r} /></Box>
                    <Box col={5} y={y} wait={!r.recheck} label="Re-attack and review"><Recheck r={r} /></Box>
                    <Box col={6} y={y} wait={!r.pr?.num && r.pr?.status?.tone === 'grey'} label="Pull request"><Pr r={r} live={live} /></Box>
                  </>
                ) : null}
              </Fragment>
            );
          })}
        </div>
      </div>
      <Legend rows={rows} />
    </div>
  );
}

// ---------- phone: one list per check ----------
export function List({ rows, live }: { rows: MapRow[]; live: boolean }) {
  return (
    <ol className="smap-list">
      {rows.map((r) => {
        const ran = r.result.kind !== 'not-tested'; // a check that did not run is drawn dashed
        const steps: { k: string; v: ReactNode; on: boolean }[] = [
          { k: r.routes.length > 1 ? 'Routes' : 'Route', v: r.routes.length ? r.routes.map((x) => <span key={x} className="smap-route">{x}</span>) : <span className="muted">not recorded</span>, on: true },
          { k: 'Data at risk', v: <span className="smap-risk">{r.risk}</span>, on: ran },
          { k: 'Check', v: <><span className="smap-title">{r.title}</span><span className="chips"><CheckChips id={r.check} /></span></>, on: ran },
          { k: 'Result before', v: <Result r={r} />, on: ran },
        ];
        if (r.hole) {
          steps.push(
            { k: 'Fix', v: <Fix r={r} />, on: Boolean(r.fix) },
            { k: 'Re-attack and review', v: <Recheck r={r} />, on: Boolean(r.recheck) },
            { k: 'Pull request', v: <Pr r={r} live={live} />, on: Boolean(r.pr?.num || (r.pr?.status && r.pr.status.tone !== 'grey')) },
          );
        }
        return (
          <li key={r.key} className={`smap-item t-${r.tone}`}>
            <p className="smap-item-head">
              <span className="smap-check">{r.check}</span>
              <Dot tone={r.status.tone} text={r.status.text} />
            </p>
            <ol className="smap-steps">
              {steps.map((s, i) => (
                <li key={s.k} className={`smap-step${s.on ? '' : ' is-off'}${i === steps.length - 1 ? ' is-last' : ''}`}>
                  <span className="smap-step-k">{s.k}</span>
                  <span className="smap-step-v">{s.v}</span>
                </li>
              ))}
            </ol>
          </li>
        );
      })}
    </ol>
  );
}

// ---------- the Board handoffs under the graph ----------
function TaskId({ task, same, sample, missing = 'not recorded' }: { task?: Task; same?: boolean; sample: boolean; missing?: string }) {
  if (!task) return <span className="muted">{missing}</span>;
  if (same) return <span className="muted">same as fix</span>;
  const short = shortTask(task.id);
  if (task.standIn) return <span className="smap-task" title={task.id}><code>{short}</code> <span className="muted">(stand-in)</span></span>;
  const href = sample ? undefined : boardThreadUrl(task.id);
  return (
    <span className="smap-task" title={task.id}>
      {href ? <a className="id" target="_blank" rel="noopener noreferrer" href={href}>{short}</a> : <code>{short}</code>}
    </span>
  );
}

export function Tasks({ rows, t }: { rows: MapRow[]; t: Trace }) {
  const holes = rows.filter((r) => r.hole);
  if (!holes.length) return null;
  return (
    <section className="smap-tasks" aria-labelledby="smap-tasks-h">
      <h2 id="smap-tasks-h" className="sec-h">Board tasks <span className="count">{holes.length}</span></h2>
      <table className="smap-task-table">
        <thead>
          <tr>
            <th scope="col">Hole</th>
            <th scope="col">Fix</th>
            <th scope="col">Review</th>
            <th scope="col">Publish</th>
            <th scope="col" className="smap-now">Now</th>
          </tr>
        </thead>
        <tbody>
          {holes.map((r) => (
            <tr key={r.key}>
              <td><span className="smap-check">{r.check}</span></td>
              <td><TaskId task={r.tasks.fix} sample={t.sample} missing={r.covered ? 'none this run' : undefined} /></td>
              <td><TaskId task={r.tasks.review} same={Boolean(r.tasks.review && r.tasks.review.id === r.tasks.fix?.id)} sample={t.sample} missing={r.covered ? 'none this run' : undefined} /></td>
              <td><TaskId task={r.tasks.publish} same={Boolean(r.tasks.publish && r.tasks.publish.id === r.tasks.fix?.id)} sample={t.sample} missing={r.covered ? 'none this run' : undefined} /></td>
              <td className="smap-now"><Dot tone={r.status.tone} text={r.status.text} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small smap-foot">
        {t.scanTask ? <>Scan task <code>{shortTask(t.scanTask)}</code>. </> : null}
        Each handoff is a Board task, private to the team. The owner opens one with <code>vercel board read &lt;id&gt;</code>.
      </p>
    </section>
  );
}

export function Legend({ rows }: { rows: MapRow[] }) {
  const L = layout(rows);
  const has = (tone: Tone) => L.edges.some((e) => e.reached && e.tone === tone);
  const items: [string, string][] = [];
  if (has('red')) items.push(['e-red', 'Hole still open']);
  if (has('green')) items.push(['e-green', 'Hole has a fix that held, in a draft pull request']);
  if (has('amber')) items.push(['e-amber', 'Needs you']);
  if (has('grey')) items.push(['e-grey', 'Did not get in']);
  if (L.edges.some((e) => !e.reached)) items.push(['e-grey e-off', rows.some((r) => r.covered) ? 'Step not run in this run (done in an earlier run) or not tested' : 'Step not reached or not tested']);
  if (!items.length) return null;
  return (
    <p className="smap-legend muted small" aria-label="What the line colours mean">
      <span>A line&apos;s colour is where that hole ended up.</span>
      {items.map(([cls, text]) => (
        <span key={text}>
          <svg width="28" height="8" viewBox="0 0 28 8" aria-hidden="true"><path d="M1 4 H27" className={`smap-edge ${cls}`} /></svg>
          {text}
        </span>
      ))}
    </p>
  );
}
