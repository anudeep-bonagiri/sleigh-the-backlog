import { TARGET } from './site';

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
export const ACTORS = ['intake', 'scanner', 'fixer', 'checker', 'reviewer', 'publisher', 'owner'] as const;
// Who acted on a record: data.actor when the worker wrote one, else the role that writes this kind.
export function actorOf(e: Ev, fallback: string): string {
  const a = str(e.data.actor)?.toLowerCase();
  return a && /^[a-z][\w-]{0,23}$/.test(a) ? a : fallback;
}
// The Board task a record belongs to: data.task when written, else the task of its finding or scan.
export function taskOf(e: Ev | undefined, fallback?: string): string | undefined {
  const t = e ? str(e.data.task) : undefined;
  return t && /^[\w.:-]{1,80}$/.test(t) ? t : fallback;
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
export interface Probe {
  request?: string;
  status?: string;
  contentType?: string;
  snippet?: string;
  gotIn: boolean | null;
}
export interface Evidence {
  request?: string;
  status?: string;
  contentType?: string;
  snippet?: string;
  probes: Probe[] | null; // every request the attack sent; null on older records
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

function probeOf(v: unknown): Probe | null {
  if (!isObj(v)) return null;
  return {
    request: str(v.request),
    status: str(v.status),
    contentType: str(v.contentType),
    snippet: str(v.snippet),
    gotIn: typeof v.gotIn === 'boolean' ? v.gotIn : null,
  };
}
function evidenceOf(v: unknown): Evidence {
  const e = obj(v);
  const probes = Array.isArray(e.probes) ? e.probes.map(probeOf).filter((p): p is Probe => p !== null) : [];
  return {
    request: str(e.request),
    status: str(e.status),
    contentType: str(e.contentType),
    snippet: str(e.snippet),
    probes: probes.length ? probes : null,
  };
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

// The requests of one attack result. Older records hold one request in the evidence fields, so it
// becomes a single probe marked partial: the other requests of that attack were not recorded.
export function probesOf(obs: Obs | null): { probes: Probe[]; partial: boolean } {
  if (!obs) return { probes: [], partial: true };
  const e = obs.evidence;
  if (e.probes) return { probes: e.probes, partial: false };
  if (!e.request && !e.status && !e.snippet) return { probes: [], partial: true };
  return { probes: [{ request: e.request, status: e.status, contentType: e.contentType, snippet: e.snippet, gotIn: obs.gotIn }], partial: true };
}

export interface ProbeRow {
  request: string;
  before?: Probe;
  after?: Probe;
}
// Lines up two attack results by request, in the order the attack sent them.
export function alignProbes(before: Probe[], after: Probe[]): ProbeRow[] {
  const rows: ProbeRow[] = [];
  const rowFor = (request: string) => {
    let r = rows.find((x) => x.request === request);
    if (!r) rows.push((r = { request }));
    return r;
  };
  for (const p of before) { const r = rowFor(p.request ?? 'request not recorded'); if (!r.before) r.before = p; }
  for (const p of after) { const r = rowFor(p.request ?? 'request not recorded'); if (!r.after) r.after = p; }
  return rows;
}

// One request's result: the HTTP status and "got in" or "blocked", nothing else.
// A4 (price tamper): the order is placed either way, so the words say what the price did.
const RESULT_WORDS: Record<string, { in: string; out: string }> = { A4: { in: 'got in, charged the sent price', out: 'blocked, charged the catalog price' } };
export function probeResult(attackId: string | undefined, p: Probe): { text: string; gotIn: boolean | null } {
  const lead = p.status ? `${p.status}, ` : '';
  const w = attackId ? RESULT_WORDS[attackId] : undefined;
  if (p.gotIn === true) return { text: `${lead}${w?.in ?? 'got in'}`, gotIn: true };
  if (p.gotIn === false) return { text: `${lead}${w?.out ?? 'blocked'}`, gotIn: false };
  return { text: 'no result recorded', gotIn: null };
}
// The reviewer's verdict in words: "passed", or "needs you" for anything else.
export const reviewWord = (verdict?: string) => (verdict === 'PASS' ? 'passed' : verdict ? 'needs you' : 'no verdict recorded');
// A check that did not run on this deploy, with the reason when it is known.
const NOT_TESTED: Record<string, string> = { A4: 'this deploy has no checkout route' };
export const notTested = (id?: string) => `Not tested${id && NOT_TESTED[id] ? `: ${NOT_TESTED[id]}` : ''}`;
// A short line for one attack result: the request that got in, or what each request returned.
export function obsLine(attackId: string | undefined, obs: Obs | null): string {
  const { probes } = probesOf(obs);
  if (!probes.length) return '';
  const hit = probes.find((p) => p.gotIn === true);
  if (hit) return probeResult(attackId, hit).text;
  const texts = [...new Set(probes.map((p) => probeResult(attackId, p).text))];
  return texts.length > 3 ? `${probes.length} requests, none got in` : texts.join('; ');
}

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
// A commit or branch link is real only when the record says git pushes were live and it is not a sample.
export const gitReal = (e: Ev, sample: boolean) => !sample && wasLive(e, 'git');
// A task id from a dry run was never posted to the Board.
export const boardReal = (e: Ev) => wasLive(e, 'board');
const pathPart = (s: string) => s.split('/').map(encodeURIComponent).join('/');
export const commitUrl = (sha: string) => (/^[0-9a-f]{7,40}$/i.test(sha) ? `${TARGET.repo}/commit/${sha}` : undefined);
export const branchUrl = (branch: string) => `${TARGET.repo}/tree/${pathPart(branch)}`;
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
    branchUrl: real && branch ? branchUrl(branch) : undefined,
    filesUrl: repo && pr ? `${pr.replace(/\/+$/, '')}/files` : undefined,
    real,
    rounds: num(e.data.rounds) ?? e.round,
    ms: e.ms,
  };
}

// ---------- one finding: an attack that got in, and its fix task ----------
// One state per finding. Every count and label on the pages comes from it.
//   fixed:   the fix held and the review passed, or a pull request was opened
//   asked:   needs you: blocked for the owner (the fixer asked a question)
//   working: a fix round is under way
//   queued:  the fix task waits for the fixer (shown as in progress)
//   stalled: working or queued, but the run has had no new record for 10 minutes
//   open-pr: a fix for this hole is already waiting in a draft pull request from an earlier run,
//            so this run filed no second fix task
export type FindingState = 'fixed' | 'asked' | 'working' | 'queued' | 'stalled' | 'open-pr';
export interface Finding {
  id: string;
  title: string;
  task?: string; // Board id of the fix task
  before: Obs | null;
  events: Ev[];
  state: FindingState;
  rounds: number;
  fixedRound: number | null; // the round whose fix held and passed review
  last: Check | null; // the latest re-attack
  ship: Ship | null; // the pull request record, if one was written
  question?: string; // what the fixer asked the owner
  questionRound: number | null;
  openPr?: { url?: string; num?: string }; // the earlier run's pull request (state open-pr)
  lastMs: number | null; // this task's latest record
}

function findingOf(id: string, scanned: Obs | undefined, events: Ev[], sample: boolean): Finding {
  const queued = events.find((e) => e.kind === 'fix_queued');
  const checks = events.filter((e) => e.kind === 'reattack').map(checkOf);
  const last = checks.at(-1) ?? null;
  const queuedTitle = str(queued?.data.title)?.replace(new RegExp(`^Fix\\s+${id}\\s*:\\s*`, 'i'), '');
  const before: Obs | null =
    scanned ?? (queued ? { id, title: queuedTitle, gotIn: true, applicable: true, evidence: evidenceOf(queued.data.evidence) } : null);

  let state: FindingState = 'queued';
  let ship = null as Ship | null;
  let question: string | undefined;
  let questionRound: number | null = null;
  let openPr: Finding['openPr'];
  let fixedRound: number | null = null;
  let branch: string | undefined;
  let held: { round: number | null } | null = null; // the latest re-attack held, review pending
  for (const e of events) {
    if (e.kind === 'fix_round') branch = str(e.data.branch) ?? branch;
    if (e.kind === 'pr' || e.kind === 'done') {
      // The pr record comes first. A later done record only fills in what it lacked.
      const next = shipOf(e, sample, branch);
      ship = ship ? { ...ship, pr: ship.pr ?? next.pr, preview: ship.preview ?? next.preview, branch: ship.branch ?? next.branch } : next;
      state = 'fixed';
      fixedRound = fixedRound ?? ship.rounds ?? e.round;
      question = undefined;
    } else if (ship) {
      continue; // a pull request is final
    } else if (e.kind === 'blocked' && e.data.skipped === true) {
      const url = httpUrl(e.data.existingPr);
      state = 'open-pr';
      openPr = { url: sample ? undefined : url, num: /\/pull\/(\d+)/.exec(url ?? '')?.[1] ?? /#(\d+)/.exec(str(e.data.reason) ?? '')?.[1] };
      question = undefined;
    } else if (e.kind === 'blocked') {
      state = 'asked';
      question = str(e.data.reason) ?? str(e.data.question) ?? 'The fixer asked the owner a question. The text was not recorded.';
      questionRound = e.round;
      fixedRound = null;
    } else if (e.kind === 'reattack') {
      state = 'working';
      held = checkOf(e).held ? { round: e.round } : null;
      fixedRound = null;
    } else if (e.kind === 'review') {
      const r = reviewOf(e);
      if (held && !r.skipped && r.verdict === 'PASS' && (held.round === null || e.round === null || held.round === e.round)) {
        state = 'fixed';
        fixedRound = held.round ?? e.round;
      } else {
        state = 'working';
      }
      held = null;
    } else if (e.kind === 'fix_round') {
      state = 'working';
      held = null;
      fixedRound = null;
      question = undefined;
    }
  }
  const rounds = Math.max(0, events.filter((e) => e.kind === 'fix_round').length, ...events.map((e) => e.round ?? 0));
  const times = events.map((e) => e.ms).filter((m): m is number => m !== null);
  return {
    id,
    title: scanned?.title ?? queuedTitle ?? last?.obs?.title ?? 'Attack',
    task: taskOf(queued),
    before,
    events,
    state,
    rounds,
    fixedRound,
    last,
    ship,
    question,
    questionRound,
    openPr,
    lastMs: times.length ? Math.max(...times) : null,
  };
}

export const STATE_LABEL: Record<FindingState, string> = {
  fixed: 'Fixed',
  asked: 'Needs you',
  working: 'In progress',
  queued: 'In progress',
  stalled: 'Stalled',
  'open-pr': 'Fix already open',
};
// The short status of one finding, used on its badge and in the summary.
export function findingStatus(f: Finding): string {
  switch (f.state) {
    case 'fixed':
      return `Fixed${f.fixedRound ? ` in round ${f.fixedRound}` : ''}${f.ship ? '' : ', pull request not opened yet'}`;
    case 'asked': return 'Needs you';
    case 'working': return `In progress, round ${f.rounds || 1}`;
    case 'queued': return 'In progress, waiting for the fixer';
    case 'stalled': return 'Stalled';
    case 'open-pr': return `Fix already open${f.openPr?.num ? ` in draft pull request #${f.openPr.num}` : ''}`;
  }
}

// ---------- the whole run ----------
export type Phase = 'waiting' | 'scanning' | 'clean' | 'working' | 'fixed' | 'asked';
export interface Counts {
  gotIn: number; // findings: attacks that got in before any fix
  fixed: number;
  asked: number;
  inProgress: number; // working or queued
  stalledTasks: number; // stalled findings
  alreadyOpen: number; // open-pr findings: a draft pull request from an earlier run covers them
}
export interface Trace extends Counts {
  id: string;
  sample: boolean;
  sampleNote?: string;
  replay: { shown: number; total: number } | null; // the page shows only the first records
  events: Ev[];
  startMs: number | null; // first record
  lastMs: number | null; // latest record
  lastEv: Ev | null;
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
  prPending: number; // fixed, but no pull request record yet
  flowsAfter: { ok: number; total: number } | null; // on the fixed copies
  minutesToFirstPr: number | null;
  phase: Phase;
  finished: boolean;
  stalled: boolean; // unfinished and no new record for STALL_MS
  live: boolean; // unfinished and still moving
  active: boolean; // live and not a sample or replay, so the page keeps refreshing
  dryRun: boolean;
  fakeDroid: boolean;
}

const RUN_KINDS = new Set(['intake', 'scan']);
export const STALL_MS = 10 * 60_000;

export function buildTrace(
  id: string,
  raw: unknown,
  opts: { sample?: boolean; sampleNote?: string; now?: number; upto?: number } = {},
): Trace {
  const sample = opts.sample === true;
  const all = normalize(raw);
  const upto = opts.upto !== undefined && Number.isInteger(opts.upto) && opts.upto >= 0 && opts.upto < all.length ? opts.upto : null;
  const events = upto === null ? all : all.slice(0, upto);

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
  const lastEv = [...events].reverse().find((e) => e.ms === lastMs) ?? events.at(-1) ?? null;
  // A replay looks at the run as it was just after its last shown record.
  const now = upto !== null ? (lastMs ?? 0) : opts.now ?? Date.now();
  const deployed = toMs(intake?.data.deployedAt) ?? toMs(scanStart?.data.deployedAt) ?? toMs(scanDone?.data.deployedAt);
  // A deploy time that is after the first record, or days before it, is not a usable clock start.
  const t0 = deployed !== undefined && startMs !== null && deployed <= startMs && startMs - deployed < 24 * 3600_000 ? deployed : startMs;

  const open = findings.filter((f) => f.state === 'working' || f.state === 'queued').length;
  const prPending = findings.filter((f) => f.state === 'fixed' && !f.ship).length;
  const scanned = Boolean(scanDone) || findings.length > 0;
  const finished = scanned && !open && !prPending;
  const stalled = !finished && lastMs !== null && now - lastMs >= STALL_MS;
  if (stalled) for (const f of findings) if (f.state === 'working' || f.state === 'queued') f.state = 'stalled';

  const count = (s: FindingState) => findings.filter((f) => f.state === s).length;
  const fixed = count('fixed');
  const asked = count('asked');
  const inProgress = count('working') + count('queued');
  const prTimes = findings.map((f) => f.ship?.ms).filter((m): m is number => typeof m === 'number');
  const fixedFlows = findings.filter((f) => f.state === 'fixed' && f.last?.flows?.length).map((f) => flowCount(f.last!.flows)!);

  const phase: Phase = !scanned
    ? scanStart ? 'scanning' : 'waiting'
    : !findings.length ? 'clean' : open || prPending ? 'working' : asked ? 'asked' : 'fixed';
  const live = !finished && !stalled && lastMs !== null;

  return {
    id,
    sample,
    sampleNote: opts.sampleNote,
    replay: upto === null ? null : { shown: upto, total: all.length },
    events,
    startMs,
    lastMs,
    lastEv,
    t0,
    source: str(intake?.data.source) ?? str(scanStart?.data.source),
    ref: str(scanDone?.data.ref) ?? str(scanStart?.data.ref) ?? str(intake?.data.ref),
    deploymentUrl: httpUrl(intake?.data.deploymentUrl),
    intake,
    scanStart,
    scanDone,
    scanTask: taskOf(intake) ?? taskOf(scanStart) ?? taskOf(scanDone),
    attacks,
    scanFlows,
    findings,
    other,
    applicable: Math.max(attacks.filter((a) => a.applicable).length, findings.length),
    gotIn: findings.length,
    fixed,
    asked,
    inProgress,
    stalledTasks: count('stalled'),
    alreadyOpen: count('open-pr'),
    prPending,
    flowsAfter: fixedFlows.length
      ? { ok: Math.min(...fixedFlows.map((c) => c.ok)), total: Math.max(...fixedFlows.map((c) => c.total)) }
      : null,
    minutesToFirstPr: prTimes.length && t0 !== null ? Math.max(0, Math.round((Math.min(...prTimes) - t0) / 6000) / 10) : null,
    phase,
    finished,
    stalled,
    live,
    active: live && !sample && upto === null,
    dryRun: events.some((e) => e.data.dryRun === true),
    fakeDroid: events.some((e) => e.data.droid === 'fake'),
  };
}

// ---------- small text helpers shared by the pages ----------
const KIND_TEXT: Record<string, string> = {
  intake: 'scan queued',
  scan: 'scan',
  fix_queued: 'fix task created',
  fix_round: 'fix',
  reattack: 're-attack',
  review: 'review',
  pr: 'pull request',
  blocked: 'asked you',
  done: 'task completed',
};
// A record named in a few words: "A2 round 2 fix".
export function stepName(e: Ev): string {
  return `${e.attack ? `${e.attack} ` : ''}${e.round ? `round ${e.round} ` : ''}${KIND_TEXT[e.kind] ?? e.kind}`;
}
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
// How the run started, in plain words: "started by a deploy".
export function startedBy(source?: string): string {
  switch (source) {
    case 'deploy': return 'started by a deploy';
    case 'try': return 'started from the site';
    case 'manual': return 'started by hand';
    case 'sweep': return 'started by the weekly sweep';
    case 'dry-run': return 'started by a dry-run seed';
    case 'board': return 'started from a Board task';
    case undefined: return 'start not recorded';
    default: return `started by ${source}`;
  }
}

// ---------- status: one colour, one meaning ----------
//   red:   an open hole, an attack that got in
//   green: fixed (the fix held and the reviewer passed, or a pull request was opened)
//   amber: needs you (blocked for the owner)
//   blue:  running
//   grey:  stalled or queued, always with the reason or the last step
//   ink:   nothing got in (every attack blocked)
export type Tone = 'red' | 'green' | 'amber' | 'blue' | 'grey' | 'ink';
export interface Status {
  tone: Tone;
  word: string;
  detail?: string; // muted, after the word
  at?: number | null; // a time printed after the detail
}

const lastStep = (t: Trace): Status => ({
  tone: 'grey',
  word: 'Stalled',
  detail: `last step ${t.lastEv ? stepName(t.lastEv) : 'not recorded'}`,
  at: t.lastMs,
});

export function runStatus(t: Trace): Status {
  if (t.stalled) return lastStep(t);
  switch (t.phase) {
    case 'waiting': return { tone: 'grey', word: 'Queued', detail: 'waiting for the worker' };
    case 'scanning': return { tone: 'blue', word: 'Running', detail: 'attacking a copy' };
    case 'clean': return { tone: 'ink', word: 'Nothing got in' };
    case 'asked': return { tone: 'amber', word: 'Needs you' };
    case 'fixed': return { tone: 'green', word: 'Fixed' };
    case 'working':
      if (!t.inProgress && t.prPending) return { tone: 'blue', word: 'Running', detail: 'opening pull requests' };
      return t.findings.some((f) => f.state === 'working') || t.fixed || t.asked
        ? { tone: 'blue', word: 'Running', detail: 'fixing' }
        : { tone: 'grey', word: 'Queued', detail: 'waiting for the fixer' };
  }
}

export function findingTone(f: Finding, t: Trace): Status {
  switch (f.state) {
    case 'fixed':
      return { tone: 'green', word: 'Fixed', detail: f.ship ? undefined : 'pull request not opened yet' };
    case 'asked': return { tone: 'amber', word: 'Needs you' };
    case 'working': return { tone: 'blue', word: 'Fixing', detail: `round ${f.rounds || 1}` };
    case 'queued': return { tone: 'grey', word: 'Queued', detail: 'waiting for the fixer' };
    case 'stalled': return lastStep(t);
    case 'open-pr': return { tone: 'green', word: 'Fix already open', detail: f.openPr?.num ? `draft pull request #${f.openPr.num}` : undefined };
  }
}

// The run's one-word state, for tags.
export function phaseLabel(t: Trace): string {
  if (t.stalled) return 'Stalled';
  switch (t.phase) {
    case 'waiting': return 'Scan queued';
    case 'scanning': return 'Scanning now';
    case 'clean': return 'No holes found';
    case 'working':
      if (!t.inProgress && t.prPending) return 'Opening pull requests';
      return t.findings.some((f) => f.state === 'working') || t.fixed || t.asked ? 'Fixing now' : 'Waiting for the fixer';
    case 'asked': return 'Needs you';
    case 'fixed': return 'All fixed';
  }
}

// The counts after the fix, in words, from the finding states: "2 fixed, 1 needs you".
export function countsText(t: Counts): string {
  const parts: string[] = [];
  if (t.fixed) parts.push(t.fixed === t.gotIn ? (t.gotIn === 1 ? 'it is fixed' : t.gotIn === 2 ? 'both are fixed' : `all ${t.gotIn} are fixed`) : `${t.fixed} fixed${t.alreadyOpen ? ' in this run' : ''}`);
  if (t.asked) parts.push(`${t.asked} ${t.asked === 1 ? 'needs' : 'need'} you`);
  if (t.inProgress) parts.push(`${t.inProgress} in progress`);
  if (t.stalledTasks) parts.push(`${t.stalledTasks} stalled`);
  if (t.alreadyOpen) parts.push(`${t.fixed || t.asked || t.inProgress || t.stalledTasks ? 'the other ' : ''}${t.alreadyOpen} already ${t.alreadyOpen === 1 ? 'has a fix' : 'have fixes'} waiting in open draft pull requests`);
  return parts.join(', ');
}

// The run in one sentence. The run page uses it as its title and the home page as its headline.
export function headline(t: Trace): string {
  switch (t.phase) {
    case 'waiting':
      return t.stalled ? 'Scan queued, waiting for the worker. Stalled.' : 'Scan queued, waiting for the worker.';
    case 'scanning':
      return t.stalled ? 'The scan started and stalled before a result.' : 'The scanner is attacking a copy of the deploy now.';
    case 'clean':
      return t.applicable ? `None of the ${t.applicable} attacks got in.` : 'No attack got in.';
    default: {
      const rest = countsText(t);
      const lead = `${plural(t.gotIn, 'attack')} got in.`;
      if (!rest) return lead;
      return `${lead} ${rest.charAt(0).toUpperCase()}${rest.slice(1)}.`;
    }
  }
}
