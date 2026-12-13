// Turns raw run records into what the pages show. Every field of a record is treated as optional,
// so a half-finished or oddly shaped live run still renders. Pure functions, no I/O.

type Any = Record<string, any>;

const isObj = (v: unknown): v is Any => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown): Any => (isObj(v) ? v : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function str(v: unknown): string | undefined {
  if (typeof v === 'string') return v.trim() ? v.trim() : undefined;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return undefined;
}
function num(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
}
// Epoch ms from an ISO string, a number or a numeric string. Anything outside 2001 to 2096 is not a time.
function toMs(v: unknown): number | undefined {
  const n = num(v);
  if (n !== undefined) return n > 1e12 && n < 4e12 ? n : undefined;
  if (typeof v === 'string') {
    const d = Date.parse(v);
    if (Number.isFinite(d) && d > 1e12 && d < 4e12) return d;
  }
  return undefined;
}

// ---------- records ----------
export interface Ev {
  key: string;
  kind: string;
  ms: number | null;
  attack: string | null;
  round: number | null;
  data: Any;
}

function normalize(raw: unknown): Ev[] {
  const rows = arr(raw)
    .filter(isObj)
    .map((e, i) => {
      const data = obj(e.data);
      const ms = toMs(e.at) ?? toMs(e.seq) ?? null;
      const attack = str(e.attack) ?? (isObj(data.attack) ? str(data.attack.id) : str(data.attack)) ?? null;
      return { kind: str(e.kind) ?? 'record', ms, attack, round: num(e.round) ?? null, data, seq: num(e.seq) ?? ms ?? 0, i };
    });
  rows.sort((a, b) => a.seq - b.seq || a.i - b.i);
  return rows.map(({ seq: _seq, i: _i, ...rest }, n) => ({ ...rest, key: `${n}-${rest.kind}` }));
}

// ---------- attack and flow results ----------
export interface Evidence {
  request?: string;
  status?: string;
  snippet?: string;
}
export interface Obs {
  id?: string;
  title?: string;
  gotIn: boolean | null; // null: the record does not say
  applicable: boolean;
  evidence: Evidence;
}
export interface Flow {
  name: string;
  ok: boolean;
  detail?: string;
}

function evidenceOf(v: unknown): Evidence {
  const e = obj(v);
  return { request: str(e.request), status: str(e.status), snippet: str(e.snippet) };
}
function obsOf(v: unknown): Obs | null {
  if (!isObj(v)) return null;
  return {
    id: str(v.id),
    title: str(v.title),
    gotIn: typeof v.succeeded === 'boolean' ? v.succeeded : null,
    applicable: v.applicable !== false,
    evidence: evidenceOf(v.evidence),
  };
}
function flowsOf(v: unknown): Flow[] | null {
  if (!Array.isArray(v)) return null;
  return v.filter(isObj).map((f) => ({ name: str(f.name) ?? 'unnamed flow', ok: f.ok === true, detail: str(f.detail) }));
}
export const flowCount = (flows: Flow[] | null) => (flows ? { ok: flows.filter((f) => f.ok).length, total: flows.length } : null);

// ---------- steps, read from one record each ----------
export interface Fix {
  summary?: string;
  diagnosis?: string;
  change?: string;
  lesson?: string;
  confidence?: string;
  files: string[];
  changed: boolean;
  sha?: string;
  branch?: string;
  diff?: string;
  model?: string;
}
export function fixOf(e: Ev): Fix {
  const d = e.data;
  return {
    summary: str(d.summary),
    diagnosis: str(d.diagnosis),
    change: str(d.change),
    lesson: str(d.lesson),
    confidence: str(d.confidence),
    files: arr(d.files).map(str).filter((f): f is string => Boolean(f)),
    changed: d.changed !== false,
    sha: str(d.sha),
    branch: str(d.branch),
    diff: [d.diff, d.patch, d.stagedDiff].find((x): x is string => typeof x === 'string' && x.trim().length > 0),
    model: str(d.model) ?? str(d.modelId),
  };
}

export interface Check {
  obs: Obs | null;
  flows: Flow[] | null;
  held: boolean; // the attack is blocked and every normal flow still passes
  brokeFlow: boolean;
  sha?: string;
  target?: string;
  round: number | null;
  ms: number | null;
}
export function checkOf(e: Ev): Check {
  const o = obsOf(e.data.attack);
  const flows = flowsOf(e.data.smoke);
  const brokeFlow = Boolean(flows && flows.some((f) => !f.ok));
  const held = typeof e.data.held === 'boolean' ? e.data.held : o?.gotIn === false && !brokeFlow;
  return { obs: o, flows, held, brokeFlow, sha: str(e.data.sha), target: str(e.data.target), round: e.round, ms: e.ms };
}

export interface ReviewLine {
  kind: 'check' | 'item' | 'label' | 'text';
  result?: string;
  text: string;
}
export interface Review {
  verdict?: string;
  skipped: boolean;
  lines: ReviewLine[];
}
export function reviewOf(e: Ev): Review {
  const skipped = e.data.skipped === true;
  const lines: ReviewLine[] = [];
  for (const raw of (str(e.data.text) ?? '').split('\n')) {
    const line = raw.trim();
    if (!line || /^verdict:/i.test(line)) continue;
    const check = /^[-*]\s*(PASS|FAIL|BLOCKED)\b[:\s]*(.*)$/.exec(line);
    if (check) lines.push({ kind: 'check', result: check[1], text: check[2] });
    else if (/^[-*]\s+/.test(line)) lines.push({ kind: 'item', text: line.replace(/^[-*]\s+/, '') });
    else if (/^[\w ]{2,24}:$/.test(line)) lines.push({ kind: 'label', text: line.slice(0, -1) });
    else lines.push({ kind: 'text', text: line });
  }
  return { verdict: str(e.data.verdict)?.toUpperCase(), skipped, lines };
}

// Which side effects were real when the record was written. Older records only carry dryRun.
function wasLive(e: Ev, effect: string): boolean {
  const live = str(e.data.live);
  if (live !== undefined) {
    const kinds = live.split(',').map((k) => k.trim());
    return kinds.includes(effect) || kinds.includes('all');
  }
  return e.data.dryRun !== true;
}
const httpUrl = (v: unknown): string | undefined => {
  const s = str(v);
  return s && /^https?:\/\/[^\s<>"']+$/i.test(s) ? s : undefined;
};

export interface Ship {
  pr?: string;
  preview?: string;
  branch?: string;
  branchUrl?: string;
  filesUrl?: string;
  repoUrl?: string;
  real: boolean; // false: stand-in values from a dry run or a sample, never shown as links
  rounds: number | null;
  ms: number | null;
}
function shipOf(e: Ev, sample: boolean, fallbackBranch?: string): Ship {
  const pr = httpUrl(e.data.pr);
  const preview = httpUrl(e.data.preview);
  const branch = str(e.data.branch) ?? fallbackBranch;
  const real = !sample && wasLive(e, 'gh') && !/dry-run/.test(`${pr ?? ''} ${preview ?? ''}`);
  const repo = real && pr ? /^(https:\/\/github\.com\/[^/]+\/[^/]+)\/pull\/\d+/.exec(pr) : null;
  return {
    pr,
    preview,
    branch,
    repoUrl: repo?.[1],
    branchUrl: repo && branch ? `${repo[1]}/tree/${branch.split('/').map(encodeURIComponent).join('/')}` : undefined,
    filesUrl: repo && pr ? `${pr.replace(/\/+$/, '')}/files` : undefined,
    real,
    rounds: num(e.data.rounds) ?? e.round,
    ms: e.ms,
  };
}

// ---------- one finding: an attack that got in, and its fix task ----------
export type FindingState = 'fixed' | 'asked' | 'working' | 'queued' | 'found';
export interface Finding {
  id: string;
  title: string;
  task?: string; // Board id of the fix task
  before: Obs | null;
  events: Ev[];
  state: FindingState;
  rounds: number;
  last: Check | null; // the latest re-attack
  ship: Ship | null;
  question?: string; // what the fixer asked the owner
  questionRound: number | null;
}

function findingOf(id: string, scanned: Obs | undefined, events: Ev[], sample: boolean): Finding {
  const queued = events.find((e) => e.kind === 'fix_queued');
  const checks = events.filter((e) => e.kind === 'reattack').map(checkOf);
  const last = checks.at(-1) ?? null;
  const queuedTitle = str(queued?.data.title)?.replace(new RegExp(`^Fix\\s+${id}\\s*:\\s*`, 'i'), '');
  const before: Obs | null =
    scanned ?? (queued ? { id, title: queuedTitle, gotIn: true, applicable: true, evidence: evidenceOf(queued.data.evidence) } : null);

  let state: FindingState = queued ? 'queued' : 'found';
  let ship = null as Ship | null;
  let question: string | undefined;
  let questionRound: number | null = null;
  let branch: string | undefined;
  for (const e of events) {
    if (e.kind === 'fix_round') branch = str(e.data.branch) ?? branch;
    if (e.kind === 'pr' || e.kind === 'done') {
      // The pr record comes first. A later done record only fills in what it lacked.
      const next = shipOf(e, sample, branch);
      ship = ship ? { ...ship, pr: ship.pr ?? next.pr, preview: ship.preview ?? next.preview, branch: ship.branch ?? next.branch } : next;
      state = 'fixed';
      question = undefined;
    } else if (state === 'fixed') {
      continue;
    } else if (e.kind === 'blocked') {
      state = 'asked';
      question = str(e.data.reason) ?? str(e.data.question) ?? 'The fixer asked the owner a question. The text was not recorded.';
      questionRound = e.round;
    } else if (e.kind === 'fix_round' || e.kind === 'reattack' || e.kind === 'review') {
      state = 'working';
      question = undefined;
    }
  }
  const rounds = Math.max(0, events.filter((e) => e.kind === 'fix_round').length, ...events.map((e) => e.round ?? 0));
  return {
    id,
    title: scanned?.title ?? queuedTitle ?? last?.obs?.title ?? 'Attack',
    task: str(queued?.data.task),
    before,
    events,
    state,
    rounds,
    last,
    ship,
    question,
    questionRound,
  };
}

// ---------- the whole run ----------
export type Phase = 'waiting' | 'scanning' | 'clean' | 'working' | 'fixed' | 'asked';
export interface Trace {
  id: string;
  sample: boolean;
  sampleNote?: string;
  events: Ev[];
  startMs: number | null; // first record
  lastMs: number | null; // latest record
  t0: number | null; // the deploy, else the first record
  source?: string;
  ref?: string;
  deploymentUrl?: string;
  intake?: Ev;
  scanStart?: Ev;
  scanDone?: Ev;
  scanTask?: string;
  attacks: Obs[]; // every attack the scan ran
  scanFlows: Flow[] | null;
  findings: Finding[];
  other: Ev[]; // records this page does not know, shown as they are
  applicable: number;
  gotIn: number;
  fixed: number;
  asked: number;
  inProgress: number;
  checked: number; // findings with at least one re-attack
  stillIn: number; // findings whose latest re-attack still got in, or that were never re-attacked
  flowsAfter: { ok: number; total: number } | null; // on the fixed copies that shipped
  minutesToFirstPr: number | null;
  phase: Phase;
  active: boolean; // unfinished and still moving, so the page keeps refreshing
  dryRun: boolean;
  fakeDroid: boolean;
}

const RUN_KINDS = new Set(['intake', 'scan']);
const ACTIVE_WINDOW_MS = 30 * 60_000;

export function buildTrace(id: string, raw: unknown, opts: { sample?: boolean; sampleNote?: string; now?: number } = {}): Trace {
  const sample = opts.sample === true;
  const now = opts.now ?? Date.now();
  const events = normalize(raw);

  const intake = events.find((e) => e.kind === 'intake');
  const scans = events.filter((e) => e.kind === 'scan');
  const isDone = (e: Ev) => e.data.status === 'done' || Array.isArray(e.data.attacks);
  const scanDone = scans.filter(isDone).at(-1);
  const scanStart = scans.find((e) => !isDone(e));

  const attacks = arr(scanDone?.data.attacks).map(obsOf).filter((a): a is Obs => a !== null);
  const scanFlows = flowsOf(scanDone?.data.smoke);

  const ids: string[] = [];
  for (const a of attacks) if (a.id && a.applicable && a.gotIn === true && !ids.includes(a.id)) ids.push(a.id);
  for (const e of events) if (e.attack && !RUN_KINDS.has(e.kind) && !ids.includes(e.attack)) ids.push(e.attack);
  const findings = ids.map((fid) =>
    findingOf(fid, attacks.find((a) => a.id === fid), events.filter((e) => e.attack === fid && !RUN_KINDS.has(e.kind)), sample),
  );
  const other = events.filter((e) => !RUN_KINDS.has(e.kind) && !e.attack);

  const times = events.map((e) => e.ms).filter((m): m is number => m !== null);
  const startMs = times.length ? Math.min(...times) : null;
  const lastMs = times.length ? Math.max(...times) : null;
  const deployed = toMs(intake?.data.deployedAt) ?? toMs(scanStart?.data.deployedAt) ?? toMs(scanDone?.data.deployedAt);
  // A deploy time that is after the first record, or days before it, is not a usable clock start.
  const t0 = deployed !== undefined && startMs !== null && deployed <= startMs && startMs - deployed < 24 * 3600_000 ? deployed : startMs;

  const fixed = findings.filter((f) => f.state === 'fixed').length;
  const asked = findings.filter((f) => f.state === 'asked').length;
  const inProgress = findings.length - fixed - asked;
  const prTimes = findings.map((f) => (f.state === 'fixed' ? f.ship?.ms : null)).filter((m): m is number => typeof m === 'number');
  const shippedFlows = findings.filter((f) => f.state === 'fixed' && f.last?.flows?.length).map((f) => flowCount(f.last!.flows)!);

  const phase: Phase = !scanDone
    ? findings.length
      ? inProgress ? 'working' : asked ? 'asked' : 'fixed'
      : scanStart ? 'scanning' : 'waiting'
    : !findings.length ? 'clean' : inProgress ? 'working' : asked ? 'asked' : 'fixed';
  const unfinished = phase === 'waiting' || phase === 'scanning' || phase === 'working';

  return {
    id,
    sample,
    sampleNote: opts.sampleNote,
    events,
    startMs,
    lastMs,
    t0,
    source: str(intake?.data.source) ?? str(scanStart?.data.source),
    ref: str(scanDone?.data.ref) ?? str(scanStart?.data.ref) ?? str(intake?.data.ref),
    deploymentUrl: httpUrl(intake?.data.deploymentUrl),
    intake,
    scanStart,
    scanDone,
    scanTask: str(intake?.data.task) ?? str(scanStart?.data.task) ?? str(scanDone?.data.task),
    attacks,
    scanFlows,
    findings,
    other,
    applicable: Math.max(attacks.filter((a) => a.applicable).length, findings.length),
    gotIn: findings.length,
    fixed,
    asked,
    inProgress,
    checked: findings.filter((f) => f.last).length,
    stillIn: findings.filter((f) => f.state !== 'fixed' && (f.last ? f.last.obs?.gotIn !== false : true)).length,
    flowsAfter: shippedFlows.length
      ? { ok: Math.min(...shippedFlows.map((c) => c.ok)), total: Math.max(...shippedFlows.map((c) => c.total)) }
      : null,
    minutesToFirstPr: prTimes.length && t0 !== null ? Math.max(0, Math.round((Math.min(...prTimes) - t0) / 6000) / 10) : null,
    phase,
    active: !sample && unfinished && lastMs !== null && now - lastMs < ACTIVE_WINDOW_MS,
    dryRun: events.some((e) => e.data.dryRun === true),
    fakeDroid: events.some((e) => e.data.droid === 'fake'),
  };
}

// ---------- small text helpers shared by the pages ----------
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const shortRef = (ref?: string) => (ref && /^[0-9a-f]{12,}$/i.test(ref) ? ref.slice(0, 7) : ref);

// "+1:05" since the run's clock start.
export function offset(ms: number | null, t0: number | null): string | null {
  if (ms === null || t0 === null) return null;
  const s = Math.max(0, Math.round((ms - t0) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `+${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
}
export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 90) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 90) return `${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} days`;
}
export function sourceLabel(source?: string): string {
  switch (source) {
    case 'deploy': return 'a deploy';
    case 'try': return 'the Try it button';
    case 'sweep': return 'the weekly sweep';
    case 'dry-run': return 'a dry-run seed';
    case 'board': return 'a task posted on the Board';
    case undefined: return 'an unrecorded source';
    default: return source;
  }
}
export function phaseLabel(t: Trace): string {
  switch (t.phase) {
    case 'waiting': return t.active ? 'Waiting for the scanner' : 'Never scanned';
    case 'scanning': return t.active ? 'Scanning now' : 'Scan did not finish';
    case 'clean': return 'No holes found';
    case 'working':
      if (!t.active) return 'Unfinished';
      return t.findings.some((f) => f.state === 'working') || t.fixed || t.asked ? 'Fixing now' : 'Waiting for the fixer';
    case 'asked': return 'Asked the owner';
    case 'fixed': return 'All fixed';
  }
}
