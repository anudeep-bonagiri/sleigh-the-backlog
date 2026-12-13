// The security map of one run: each check the scan ran as a row, from the route that leaked to the pull
// request that closes it, with node positions computed here so the page draws it as plain SVG and HTML.
// Built only from the Trace of the run (app/trace.ts) and the checks table. Pure functions, no I/O.
import { checkMeta } from './checks';
import { splitRequest } from './proof';
import {
  actorOf,
  boardReal,
  branchUrl,
  commitUrl,
  fixOf,
  flowCount,
  gitReal,
  notTested,
  probesOf,
  reviewOf,
  reviewWord,
  taskOf,
  type Ev,
  type Finding,
  type Obs,
  type Tone,
  type Trace,
} from '@/app/trace';

export const COLUMNS = ['Route', 'Data at risk', 'Check', 'Result before', 'Fix', 'Re-attack and review', 'Pull request'] as const;

// ---------- the model: one row per check ----------
export interface Line {
  tone: Tone;
  text: string;
}
export interface FixNode {
  who: string; // "fixer agent", or the stand-in script
  round: string; // "held in round 1"
  branch?: string;
  branchHref?: string;
  sha?: string;
  shaHref?: string;
  real: boolean; // git pushes were live: the branch and commit are links
}
export interface PrNode {
  num?: string; // "4"
  href?: string;
  real: boolean;
  status?: Line; // "Needs you", "Not opened yet"
  note?: string; // the owner's question, or why there is no pull request
}
export interface Task {
  id: string;
  standIn: boolean; // a dry-run id, never posted
}
export interface MapRow {
  key: string;
  check: string; // A1
  title: string;
  tone: Tone; // the row's lines: red open, green fixed, amber needs you, grey not reached
  hole: boolean; // the check got in: the row runs on to the pull request
  routes: string[]; // method and path, mono
  risk: string;
  result: { kind: 'got-in' | 'blocked' | 'not-tested' | 'none'; detail?: string };
  fix?: FixNode;
  fixWait?: string; // shown in the fix column when there is no fix yet
  recheck?: { code: Line; review: Line };
  recheckWait?: string;
  pr?: PrNode;
  status: Line; // the row's state in a dot and a word
  tasks: { fix?: Task; review?: Task; publish?: Task };
  covered?: boolean; // an open draft pull request from an earlier run covers this hole: no tasks this run
}

const routeOf = (request?: string): string | undefined => {
  if (!request) return undefined;
  const code = splitRequest(request).code;
  const m = /^([A-Z]{3,7})\s+(\/\S*)/.exec(code);
  return m ? `${m[1]} ${m[2]}` : code;
};

// The routes that got in, else the first route the check tried. At most three per check.
function routesOf(obs: Obs | null): string[] {
  const { probes } = probesOf(obs);
  const hits = probes.filter((p) => p.gotIn === true);
  const out: string[] = [];
  for (const p of hits.length ? hits : probes.slice(0, 1)) {
    const r = routeOf(p.request);
    if (r && !out.includes(r)) out.push(r);
  }
  return out.slice(0, 3);
}

function resultOf(obs: Obs | null): MapRow['result'] {
  if (!obs) return { kind: 'none', detail: 'not recorded' };
  if (!obs.applicable) return { kind: 'not-tested', detail: notTested(obs.id).replace(/^Not tested:?\s*/, '') || undefined };
  const { probes } = probesOf(obs);
  const hits = probes.filter((p) => p.gotIn === true).length;
  const count = probes.length > 1 ? `${hits} of ${probes.length} requests` : undefined;
  if (obs.gotIn === true) return { kind: 'got-in', detail: count };
  if (obs.gotIn === false) return { kind: 'blocked', detail: count };
  return { kind: 'none', detail: 'no result recorded' };
}

// The fix the run page shows: the round that held, else the latest round that changed files.
function shownFix(f: Finding): Ev | undefined {
  const rounds = f.events.filter((e) => e.kind === 'fix_round');
  const changed = rounds.filter((e) => fixOf(e).changed);
  if (f.fixedRound !== null) {
    const held = changed.filter((e) => e.round === f.fixedRound).at(-1);
    if (held) return held;
  }
  return changed.at(-1) ?? rounds.at(-1);
}

function fixNode(f: Finding, t: Trace): { fix?: FixNode; wait?: string } {
  const e = shownFix(f);
  if (!e) {
    const wait =
      f.state === 'open-pr'
        ? 'Fix from an earlier run'
        : f.state === 'asked' ? 'No fix written' : f.state === 'stalled' ? 'No fix before the run stalled' : 'Waiting for the fixer agent';
    return { wait };
  }
  const fix = fixOf(e);
  const real = gitReal(e, t.sample);
  const n = e.round ?? '?';
  const held = f.state === 'fixed' && (f.fixedRound === null || f.fixedRound === e.round);
  const after = f.last && (f.last.round === null || f.last.round === e.round) ? f.last : null;
  const round = held
    ? `held in round ${n}`
    : after?.obs?.gotIn === true
      ? `round ${n}, did not hold`
      : f.state === 'working'
        ? `round ${n}, checking`
        : `round ${n}`;
  return {
    fix: {
      who: e.data.droid === 'fake' ? 'stand-in script' : 'fixer agent',
      round,
      branch: f.ship?.branch ?? fix.branch,
      branchHref: real && (f.ship?.branch ?? fix.branch) ? branchUrl((f.ship?.branch ?? fix.branch)!) : undefined,
      sha: fix.sha?.slice(0, 7),
      shaHref: real && fix.sha ? commitUrl(fix.sha) : undefined,
      real,
    },
  };
}

const reviewerEv = (f: Finding, round: number | null) =>
  f.events.filter((e) => e.kind === 'review' && actorOf(e, 'reviewer') !== 'owner' && (round === null || e.round === null || e.round === round)).at(-1);

function recheckNode(f: Finding): { recheck?: MapRow['recheck']; wait?: string } {
  const c = f.last;
  if (!c) return { wait: f.state === 'open-pr' ? 'Checked in that run' : f.state === 'stalled' ? 'Not re-attacked before the run stalled' : 'Not re-attacked yet' };
  const flows = flowCount(c.flows);
  const flowText = flows ? `, ${flows.ok} of ${flows.total} flows` : '';
  const g = c.obs?.gotIn;
  const code: Line = {
    tone: g === true ? 'red' : g === false ? (c.brokeFlow ? 'amber' : 'ink') : 'grey',
    text: `code: ${g === true ? 'got in' : g === false ? 'blocked' : 'no result'}${flowText}`,
  };
  const ev = reviewerEv(f, c.round);
  const r = ev ? reviewOf(ev) : null;
  const review: Line =
    !r
      ? { tone: 'grey', text: 'reviewer agent: not reviewed yet' }
      : r.skipped
        ? { tone: 'grey', text: 'reviewer agent: skipped' }
        : { tone: r.verdict === 'PASS' ? 'green' : 'amber', text: `reviewer agent: ${reviewWord(r.verdict)}` };
  return { recheck: { code, review } };
}

function prNode(f: Finding): PrNode {
  const ship = f.ship;
  if (ship?.pr) {
    const num = /\/pull\/(\d+)/.exec(ship.pr)?.[1];
    if (!ship.real) return { real: false, status: { tone: 'green', text: 'Stand-in' }, note: 'pull request, nothing was opened' };
    return { num, href: ship.pr, real: true, note: 'draft pull request' };
  }
  if (ship) return { real: false, status: { tone: 'green', text: 'Task completed' }, note: 'no pull request link recorded' };
  switch (f.state) {
    case 'open-pr':
      return f.openPr?.url
        ? { num: f.openPr.num, href: f.openPr.url, real: true, note: 'draft pull request, already open' }
        : { real: false, status: { tone: 'green', text: 'Fix already open' }, note: f.openPr?.num ? `draft pull request #${f.openPr.num}` : undefined };
    case 'asked': return { real: false, status: { tone: 'amber', text: 'Needs you' }, note: f.question };
    case 'fixed': return { real: false, status: { tone: 'grey', text: 'Not opened yet' }, note: 'the fix held and passed review' };
    case 'stalled': return { real: false, status: { tone: 'grey', text: 'Stalled' }, note: 'no pull request before the run stopped' };
    default: return { real: false, status: { tone: 'grey', text: 'Not opened yet' } };
  }
}

const rowTone = (f: Finding): Tone => (f.ship || f.state === 'fixed' || f.state === 'open-pr' ? 'green' : f.state === 'asked' ? 'amber' : 'red');

function statusOf(f: Finding): Line {
  switch (f.state) {
    case 'fixed': return { tone: 'green', text: f.ship ? 'Fixed' : 'Fixed, pull request not opened yet' };
    case 'asked': return { tone: 'amber', text: 'Needs you' };
    case 'working': return { tone: 'blue', text: `Fixing, round ${f.rounds || 1}` };
    case 'queued': return { tone: 'grey', text: 'Queued, waiting for the fixer' };
    case 'stalled': return { tone: 'grey', text: 'Stalled' };
    case 'open-pr': return { tone: 'green', text: `Fix already open${f.openPr?.num ? ` in #${f.openPr.num}` : ''}` };
  }
}

function tasksOf(f: Finding, t: Trace): MapRow['tasks'] {
  const task = (e: Ev | undefined, fallback?: string): Task | undefined => {
    const id = taskOf(e, fallback);
    return id ? { id, standIn: t.dryRun || (e ? !boardReal(e) : false) } : undefined;
  };
  const queued = f.events.find((e) => e.kind === 'fix_queued');
  const fixEv = queued ?? f.events.find((e) => e.kind === 'fix_round');
  const review = reviewerEv(f, null);
  const publish = f.events.find((e) => e.kind === 'pr') ?? f.events.find((e) => e.kind === 'done');
  return { fix: task(fixEv, f.task), review: task(review), publish: task(publish) };
}

function findingRow(f: Finding, t: Trace): MapRow {
  const meta = checkMeta(f.id);
  const fx = fixNode(f, t);
  const rc = recheckNode(f);
  return {
    key: f.id,
    check: f.id,
    title: meta?.title ?? f.title,
    tone: rowTone(f),
    hole: true,
    routes: routesOf(f.before),
    risk: meta?.risk ?? 'Not listed for this check',
    result: f.before ? resultOf(f.before) : { kind: 'got-in' },
    fix: fx.fix,
    fixWait: fx.wait,
    recheck: rc.recheck,
    recheckWait: rc.wait,
    pr: prNode(f),
    status: statusOf(f),
    tasks: tasksOf(f, t),
    covered: f.state === 'open-pr',
  };
}

function checkRow(a: Obs, i: number): MapRow {
  const meta = checkMeta(a.id);
  const result = resultOf(a);
  return {
    key: a.id ?? `check-${i}`,
    check: a.id ?? '?',
    title: meta?.title ?? a.title ?? 'Attack',
    tone: 'grey',
    hole: false,
    routes: routesOf(a),
    risk: meta?.risk ?? 'Not listed for this check',
    result,
    status: result.kind === 'blocked' ? { tone: 'ink', text: 'Nothing got in' } : { tone: 'grey', text: result.kind === 'not-tested' ? 'Not tested' : 'No result' },
    tasks: {},
  };
}

// Every check of the scan in scan order, holes first in their own order, then the checks that did not get in.
export function mapRows(t: Trace): MapRow[] {
  const rows: MapRow[] = t.findings.map((f) => findingRow(f, t));
  const seen = new Set(rows.map((r) => r.check));
  t.attacks.forEach((a, i) => {
    if (a.id && seen.has(a.id)) return;
    rows.push(checkRow(a, i));
  });
  // Rows that share a data node sit next to each other, so the node can be centred on them.
  const firstAt = new Map<string, number>();
  rows.forEach((r, i) => { if (!firstAt.has(r.risk)) firstAt.set(r.risk, i); });
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => Number(!a.r.hole) - Number(!b.r.hole) || firstAt.get(a.r.risk)! - firstAt.get(b.r.risk)! || a.i - b.i)
    .map(({ r }) => r);
}

// ---------- the layout: fixed columns, a band of height per row ----------
// x is in percent of the graph's width, y in px. The SVG uses the same units (viewBox 0 0 100 H,
// preserveAspectRatio none, non-scaling strokes), so lines meet the HTML boxes at any desktop width.
export const COL_W = [13.5, 11.5, 11, 8.4, 17.2, 14.4, 9.6];
const GAP = (100 - COL_W.reduce((a, b) => a + b, 0)) / (COL_W.length - 1);
export const COL_X = COL_W.map((_, i) => COL_W.slice(0, i).reduce((a, b) => a + b, 0) + i * GAP);

const SLOT = 58; // one route node
const BAND = 112; // the least height of a row
const ROW_GAP = 20;

export interface Placed {
  key: string;
  col: number;
  y: number; // centre
  row: number; // index into rows, or the first row for a shared data node
}
export interface Edge {
  key: string;
  d: string;
  tone: Tone;
  reached: boolean;
}
export interface Layout {
  height: number;
  routes: (Placed & { route: string })[];
  data: (Placed & { risk: string; rows: number[] })[];
  rowY: number[]; // centre of each row's band
  edges: Edge[];
}

const curve = (c1: number, y1: number, c2: number, y2: number) => {
  const x1 = COL_X[c1] + COL_W[c1];
  const x2 = COL_X[c2];
  const xm = (x1 + x2) / 2;
  const f = (n: number) => Math.round(n * 100) / 100;
  return `M${f(x1)} ${f(y1)} C${f(xm)} ${f(y1)} ${f(xm)} ${f(y2)} ${f(x2)} ${f(y2)}`;
};

export function layout(rows: MapRow[]): Layout {
  const rowY: number[] = [];
  const top: number[] = [];
  const bottom: number[] = [];
  const routes: Layout['routes'] = [];
  let y = 0;
  rows.forEach((r, i) => {
    const h = Math.max(BAND, r.routes.length * SLOT);
    top[i] = y;
    bottom[i] = y + h;
    rowY[i] = y + h / 2;
    const first = rowY[i] - ((r.routes.length - 1) * SLOT) / 2;
    r.routes.forEach((route, k) => routes.push({ key: `${r.key}-route-${k}`, col: 0, y: first + k * SLOT, row: i, route }));
    y += h + ROW_GAP;
  });
  const height = Math.max(0, y - ROW_GAP);

  // Shared data nodes, centred on the rows that point at them.
  const data: Layout['data'] = [];
  rows.forEach((r, i) => {
    const node = data.find((d) => d.risk === r.risk);
    if (node) node.rows.push(i);
    else data.push({ key: `data-${data.length}`, col: 1, y: 0, row: i, risk: r.risk, rows: [i] });
  });
  for (const d of data) d.y = (top[d.rows[0]] + bottom[d.rows.at(-1)!]) / 2;

  const edges: Edge[] = [];
  rows.forEach((r, i) => {
    const dataY = data.find((d) => d.rows.includes(i))!.y;
    const lit = (reached: boolean) => (reached ? r.tone : 'grey');
    for (const rt of routes.filter((x) => x.row === i)) {
      edges.push({ key: `${rt.key}-e`, d: curve(0, rt.y, 1, dataY), tone: r.tone, reached: r.result.kind !== 'not-tested' });
    }
    const ran = r.result.kind !== 'not-tested'; // a check that did not run is drawn dashed
    edges.push({ key: `${r.key}-data-e`, d: curve(1, dataY, 2, rowY[i]), tone: r.tone, reached: ran });
    edges.push({ key: `${r.key}-check-e`, d: curve(2, rowY[i], 3, rowY[i]), tone: r.tone, reached: ran });
    if (!r.hole) return;
    const reached = [true, true, true, true, Boolean(r.fix), Boolean(r.recheck), Boolean(r.pr && (r.pr.num || r.pr.status?.tone !== 'grey'))];
    for (let c = 3; c < 6; c++) {
      const on = reached[c] && reached[c + 1];
      edges.push({ key: `${r.key}-${c}-e`, d: curve(c, rowY[i], c + 1, rowY[i]), tone: lit(on), reached: on });
    }
  });
  return { height, routes, data, rowY, edges };
}
