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

// ---------- the load story: timings for the CSS animations in map.css ----------
// Each row draws left to right: a box appears, the line to the next box draws, the next box appears.
// Rows start ROW_MS apart; a full row of seven boxes takes STEP_MS * 6 + NODE_MS, about 1.6 s.
const ROW_MS = 150;
const STEP_MS = 236; // box c appears at c * STEP_MS after its row starts
const NODE_MS = 180;
const EDGE_MS = 180; // a line ends exactly as the box it points at starts to appear
const TRIP_S = 4; // one dot trip per row every 4 s
const rowStart = (row: number) => row * ROW_MS;
const nodeDelay = (row: number, col: number) => rowStart(row) + col * STEP_MS;
const edgeDelay = (row: number, col: number) => rowStart(row) + (col + 1) * STEP_MS - EDGE_MS;
const rowDone = (row: number) => nodeDelay(row, 6) + NODE_MS;
const ms = (n: number) => `${Math.round(n)}ms`;

// Which row and column each edge belongs to, from the keys lib/map.ts gives them.
function edgeSlots(rows: MapRow[]) {
  const m = new Map<string, { row: number; col: number }>();
  rows.forEach((r, i) => {
    r.routes.forEach((_, k) => m.set(`${r.key}-route-${k}-e`, { row: i, col: 0 }));
    m.set(`${r.key}-data-e`, { row: i, col: 1 });
    m.set(`${r.key}-check-e`, { row: i, col: 2 });
    for (let c = 3; c < 6; c++) m.set(`${r.key}-${c}-e`, { row: i, col: c });
  });
  return m;
}

// The path a row's dot travels: its reached, coloured lines joined end to end, from the first route
// onward. The joins run under the boxes, so the dot passes behind each one. keyPoints and keyTimes set
// its speed on screen, where the 0..100 viewBox is stretched sideways about 13 times.
type Pt = [number, number];
const SX = 13.44; // the graph is 1344 px wide on a desktop screen
function segLen(p: Pt[], sx: number) {
  const at = (t: number): Pt => {
    const u = 1 - t;
    if (p.length === 2) return [p[0][0] * u + p[1][0] * t, p[0][1] * u + p[1][1] * t];
    return [0, 1].map((k) => u * u * u * p[0][k] + 3 * u * u * t * p[1][k] + 3 * u * t * t * p[2][k] + t * t * t * p[3][k]) as Pt;
  };
  let len = 0;
  let prev = at(0);
  for (let s = 1; s <= 16; s++) {
    const q = at(s / 16);
    len += Math.hypot((q[0] - prev[0]) * sx, q[1] - prev[1]);
    prev = q;
  }
  return len;
}
const points = (d: string): Pt[] => {
  const n = d.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
  return [[n[0], n[1]], [n[2], n[3]], [n[4], n[5]], [n[6], n[7]]];
};
// A line's length in screen pixels. The lines use a non-scaling stroke, so their dashes are measured in
// pixels too: the draw-on dash is this long. A narrower window makes the line shorter, never longer.
const pxLen = (d: string) => Math.ceil(segLen(points(d), SX)) + 2;
function trip(ds: string[]) {
  const curves = ds.map(points);
  const segs: Pt[][] = [];
  curves.forEach((c, i) => {
    if (i) segs.push([curves[i - 1][3], c[0]]);
    segs.push(c);
  });
  const user = segs.map((g) => segLen(g, 1));
  // A join runs under a box, out of sight: it gets a fifth of its length in time, so the dot spends its
  // trip on the lines you can see.
  const screen = segs.map((g) => segLen(g, SX) * (g.length === 2 ? 0.2 : 1));
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const tu = sum(user);
  const ts = sum(screen);
  const MOVE = 0.75; // the trip takes three quarters of the cycle, then the dot rests out of sight
  const pts = [0];
  const times = [0];
  let cu = 0;
  let cs = 0;
  segs.forEach((_, i) => {
    cu += user[i];
    cs += screen[i];
    pts.push(Math.min(1, cu / tu));
    times.push(Math.max(times.at(-1)!, Math.min(MOVE, (cs / ts) * MOVE)));
  });
  pts.push(1);
  times.push(1);
  const f = (n: number) => String(Math.round(n * 10000) / 10000);
  return {
    d: ds.map((d, i) => (i ? d.replace(/^M/, 'L') : d)).join(' '),
    keyPoints: pts.map(f).join(';'),
    keyTimes: times.map(f).join(';'),
  };
}

// ---------- desktop: the graph ----------
function Box({ col, y, wait, children, label, delay, done }: { col: number; y: number; wait?: boolean; children: ReactNode; label?: string; delay: number; done?: boolean }) {
  return (
    <div
      className={`smap-node smap-in${wait ? ' is-wait' : ''}${done ? ' is-done' : ''}`}
      style={{ left: `${COL_X[col]}%`, width: `${COL_W[col]}%`, top: `${y}px`, animationDelay: ms(delay), ['--pulse' as string]: done ? ms(delay + NODE_MS) : undefined }}
      aria-label={label}
    >
      {children}
    </div>
  );
}

export function Graph({ rows, live }: { rows: MapRow[]; live: boolean }) {
  const L = layout(rows);
  const pad = 8;
  const slots = edgeSlots(rows);
  // One dot per row whose line is red or green, along the lines that row reached.
  const trips = rows.flatMap((r, i) => {
    if (r.tone !== 'red' && r.tone !== 'green') return [];
    const order = [`${r.key}-route-0-e`, `${r.key}-data-e`, `${r.key}-check-e`, `${r.key}-3-e`, `${r.key}-4-e`, `${r.key}-5-e`];
    const ds: string[] = [];
    for (const k of order) {
      const e = L.edges.find((x) => x.key === k);
      if (!e) continue;
      if (!e.reached || e.tone !== r.tone) break;
      ds.push(e.d);
    }
    if (!ds.length) return [];
    const begin = (rowDone(i) + ((i * 1300) % (TRIP_S * 1000))) / 1000;
    return [{ id: `smap-trip-${i}`, tone: r.tone, begin: `${begin.toFixed(2)}s`, ...trip(ds) }];
  });
  return (
    <div className="smap-graph">
      <div className="smap-heads" aria-hidden="true">
        {COLUMNS.map((c, i) => (
          <span key={c} style={{ left: `${COL_X[i]}%`, width: `${COL_W[i]}%` }}>{c}</span>
        ))}
      </div>
      <div className="smap-canvas" style={{ height: `${L.height + pad * 2}px` }}>
        <svg className="smap-edges" viewBox={`0 ${-pad} 100 ${L.height + pad * 2}`} preserveAspectRatio="none" width="100%" height={L.height + pad * 2} aria-hidden="true" focusable="false">
          {trips.length ? (
            <defs>
              {trips.map((t) => <path key={t.id} id={t.id} d={t.d} />)}
            </defs>
          ) : null}
          {L.edges.map((e) => {
            const at = slots.get(e.key);
            return (
              <path
                key={e.key}
                d={e.d}
                className={`smap-edge smap-draw e-${e.tone}${e.reached ? '' : ' e-off'}`}
                style={{ animationDelay: ms(at ? edgeDelay(at.row, at.col) : 0), ['--len' as string]: `${pxLen(e.d)}px` }}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
          {trips.map((t) => (
            // A zero-length line with a round 5 px cap: a dot of radius 2.5 that stays round although the
            // viewBox is stretched. Hidden until its first trip begins.
            <path key={t.id} className={`smap-dot e-${t.tone}`} d="M0 0 l0.001 0" vectorEffect="non-scaling-stroke" opacity={0}>
              <animateMotion dur={`${TRIP_S}s`} begin={t.begin} repeatCount="indefinite" calcMode="linear" keyPoints={t.keyPoints} keyTimes={t.keyTimes}>
                <mpath href={`#${t.id}`} />
              </animateMotion>
              <animate attributeName="opacity" values="0;1;1;0;0" keyTimes="0;0.04;0.71;0.75;1" dur={`${TRIP_S}s`} begin={t.begin} repeatCount="indefinite" />
            </path>
          ))}
        </svg>
        <div className="smap-nodes" style={{ top: `${pad}px` }}>
          {L.routes.map((n) => (
            <Box key={n.key} col={0} y={n.y} label="Route" delay={nodeDelay(n.row, 0)}>
              <span className="smap-route">{n.route}</span>
            </Box>
          ))}
          {L.data.map((n) => (
            <Box key={n.key} col={1} y={n.y} label="Data at risk" delay={nodeDelay(n.row, 1)}>
              <span className="smap-risk">{n.risk}</span>
            </Box>
          ))}
          {rows.map((r, i) => {
            const y = L.rowY[i];
            return (
              <Fragment key={r.key}>
                <Box col={2} y={y} label={`Check ${r.check}`} delay={nodeDelay(i, 2)}><CheckBox r={r} /></Box>
                <Box col={3} y={y} label="Result before the fix" delay={nodeDelay(i, 3)}><Result r={r} /></Box>
                {r.hole ? (
                  <>
                    <Box col={4} y={y} wait={!r.fix} label="Fix" delay={nodeDelay(i, 4)}><Fix r={r} /></Box>
                    <Box col={5} y={y} wait={!r.recheck} label="Re-attack and review" delay={nodeDelay(i, 5)}><Recheck r={r} /></Box>
                    <Box col={6} y={y} wait={!r.pr?.num && r.pr?.status?.tone === 'grey'} label="Pull request" delay={nodeDelay(i, 6)} done={r.tone === 'green'}><Pr r={r} live={live} /></Box>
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
      {rows.map((r, ri) => {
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
                <li key={s.k} className={`smap-step${s.on ? '' : ' is-off'}${i === steps.length - 1 ? ' is-last' : ''}`} style={{ ['--d' as string]: ms(nodeDelay(ri, i)) }}>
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
