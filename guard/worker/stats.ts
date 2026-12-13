// Measured results from run records: holes found, fixes that held, rounds, reviewer verdicts and times.
// Every number comes from a record the factory wrote. A field that is missing prints as "not recorded"
// and stays out of the medians. Nothing is estimated.
//
//   npm run stats                  records from Vercel Blob (BLOB_READ_WRITE_TOKEN, e.g. in guard/.env.local)
//   npm run stats -- .runs         records from a local folder, or from one .json file
//   npm run -s stats -- --md       a markdown section for docs/RESULTS.md on stdout (-s drops npm's banner)
//   npm run stats -- --all         also count dry runs and runs with the stand-in fixer (they are marked)
//   --site=<url>                   with --md: link each run to <url>/runs/<run> (default for Blob: the live site)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const LIVE_SITE = 'https://sleigh-guard.vercel.app';
const NR = 'not recorded';
const EFFECTS = ['board', 'blob', 'sandbox', 'git', 'gh', 'droid'];

// Same shape as RunEvent in types.ts. Kind and data are read loosely, so old and new records both load.
export interface Rec {
  run: string;
  seq: number;
  at: string;
  kind: string;
  attack?: string;
  round?: number;
  data: Record<string, any>;
}

export interface Loaded {
  records: Rec[];
  source: string;
  /** Files or blobs that held no run record (bad JSON, failed fetch, another shape). */
  skipped: string[];
}

// ---------- loading ----------
function take(value: unknown, out: Rec[]): number {
  let n = 0;
  for (const v of Array.isArray(value) ? value : [value]) {
    if (!v || typeof v !== 'object' || typeof v.run !== 'string' || typeof v.kind !== 'string') continue;
    out.push({ ...v, data: v.data && typeof v.data === 'object' ? v.data : {} });
    n++;
  }
  return n;
}

// A folder is walked for .json files, in name order. That covers the worker's layout
// (.runs/<run>/<seq>.json, one record per file) and files that hold an array of records.
export function loadLocal(path: string): Loaded {
  const root = resolve(path);
  if (!existsSync(root)) throw new Error(`${path} does not exist`);
  const files: string[] = [];
  const walk = (p: string) => {
    if (statSync(p).isDirectory()) {
      for (const name of readdirSync(p).sort()) {
        if (name !== 'node_modules' && !name.startsWith('.')) walk(join(p, name));
      }
    } else if (p.endsWith('.json')) {
      files.push(p);
    }
  };
  walk(root);
  const records: Rec[] = [];
  const skipped: string[] = [];
  for (const f of files) {
    try {
      if (!take(JSON.parse(readFileSync(f, 'utf8')), records)) skipped.push(f);
    } catch {
      skipped.push(f);
    }
  }
  return { records, source: `local folder ${path}`, skipped };
}

async function fetchJson(url: string): Promise<unknown> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
      if (r.ok) return await r.json();
    } catch { /* one more try, then the blob is reported as skipped */ }
  }
  return null;
}

type ListFn = (o: { prefix: string; cursor?: string; limit: number; token: string }) => Promise<{ blobs: { url: string; pathname: string }[]; cursor?: string; hasMore: boolean }>;

// list() pages through runs/, then each record is fetched from its public URL, 16 at a time.
// The list function is a parameter so the tests can run this against a local server.
export async function loadBlob(token: string, prefix = 'runs/', listFn?: ListFn): Promise<Loaded> {
  const list: ListFn = listFn ?? (await import('@vercel/blob')).list;
  const blobs: { url: string; pathname: string }[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix, cursor, limit: 1000, token });
    blobs.push(...page.blobs.filter((b) => b.pathname.endsWith('.json')));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  blobs.sort((a, b) => (a.pathname < b.pathname ? -1 : a.pathname > b.pathname ? 1 : 0));
  const docs: unknown[] = new Array(blobs.length).fill(null);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(16, blobs.length) }, async () => {
      for (let i = next++; i < blobs.length; i = next++) docs[i] = await fetchJson(blobs[i].url);
    }),
  );
  const records: Rec[] = [];
  const skipped: string[] = [];
  blobs.forEach((b, i) => {
    if (!take(docs[i], records)) skipped.push(b.pathname);
  });
  return { records, source: `Vercel Blob, prefix ${prefix}`, skipped };
}

// ---------- per finding ----------
/** "-" means no fix round ran for the finding, so the question does not apply. */
export type Held = 'yes' | 'no' | 'not recorded' | '-';
export type Outcome = 'draft PR' | 'asked the owner' | 'PR not live' | 'open';

export interface FindingStat {
  run: string;
  attack: string;
  title: string;
  /** Fix rounds on record. 0 = the fixer never ran a round for this finding. */
  rounds: number;
  heldRound1: Held;
  /** The last re-attack on record: attack blocked AND every normal flow ok. */
  held: Held;
  heldRound: number | null;
  /** Normal flows on the last re-attacked build. */
  flows: { ok: number; total: number } | null;
  /** Last verdict the reviewer gave: PASS, FAIL, BLOCKED, "not run", "not recorded" or "-". */
  reviewer: string;
  outcome: Outcome;
  pr: string | null;
  ownerReason: string | null;
}

export interface ReviewStat {
  run: string;
  attack: string;
  round: number | null;
  skipped: boolean;
  verdict: string;
  reason: string;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const clip = (s: string, max = 220) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 3)}...` : one;
};

function timeOf(e: Rec): number | null {
  const t = Date.parse(e.at);
  if (Number.isFinite(t)) return t;
  return typeof e.seq === 'number' && Number.isFinite(e.seq) ? e.seq : null;
}

// deployedAt is epoch ms as a number (intake) or as a string (the Board label the scan record carries).
function toMs(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null;
  if (typeof v !== 'string' || !v.trim()) return null;
  const n = Number(v);
  const t = Number.isFinite(n) ? n : Date.parse(v);
  return Number.isFinite(t) && t > 0 ? t : null;
}

function countOk(smoke: unknown): { ok: number; total: number } | null {
  if (!Array.isArray(smoke)) return null;
  return { ok: smoke.filter((s) => s && s.ok === true).length, total: smoke.length };
}

// The checker's rule from main.ts, recomputed from the evidence in the record: the attack no longer
// gets in AND every normal flow is ok. The worker's own "held" flag is used only if the evidence is absent.
function heldOf(e: Rec): boolean | null {
  const flows = countOk(e.data.smoke);
  if (e.data.attack && typeof e.data.attack.succeeded === 'boolean' && flows) {
    return !e.data.attack.succeeded && flows.ok === flows.total;
  }
  return typeof e.data.held === 'boolean' ? e.data.held : null;
}
const asHeld = (b: boolean | null): Held => (b === null ? NR : b ? 'yes' : 'no');

// A pull request counts only when gh ran for real. A dry run records a stand-in URL instead.
function isLivePr(e: Rec): boolean {
  const url = e.data.pr;
  if (typeof url !== 'string' || !/^https?:\/\//.test(url) || url.includes('dry-run')) return false;
  if (typeof e.data.live === 'string') return e.data.live.split(',').includes('gh');
  return e.data.dryRun !== true;
}

const verdictOf = (e: Rec): string => (['PASS', 'FAIL', 'BLOCKED'].includes(e.data.verdict) ? e.data.verdict : NR);

// The reviewer's text is "Verdict: X", one "- RESULT check: expected ...; observed ..." line per check,
// "Next:" actions and a "Recommendation:" line (droid.ts). The reason is the first check that did not pass.
function reasonLine(text: unknown, verdict: string): string {
  if (typeof text !== 'string' || !text.trim()) return NR;
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const pick =
    lines.find((l) => l.startsWith(`- ${verdict} `)) ??
    lines.find((l) => /^- (FAIL|BLOCKED) /.test(l)) ??
    lines.find((l) => /^Recommendation: \S/.test(l)) ??
    lines.find((l) => !/^(Verdict:|Next:|Recommendation:)/.test(l)) ??
    lines[0];
  // Drop the evidence quote at the end of a check line. The run page has it in full.
  const line = pick.replace(/^- /, '');
  const quote = line.endsWith('")') ? line.indexOf(' ("', Math.max(0, line.indexOf('; observed '))) : -1;
  return clip(quote > 0 ? line.slice(0, quote) : line, 260);
}

function findingStat(run: string, a: any, mine: Rec[]): FindingStat {
  const of = (kind: string) => mine.filter((e) => e.kind === kind);
  const fixRounds = of('fix_round');
  const reattacks = of('reattack');
  const reviews = of('review');
  const blocks = of('blocked');
  const prs = of('pr');
  const roundNos = mine.map((e) => e.round).filter((n): n is number => typeof n === 'number' && n > 0);
  // A retried task starts again at round 1, so the count of fix rounds can be above the highest number.
  const rounds = Math.max(0, fixRounds.length, ...roundNos);

  let heldRound1: Held = '-';
  let held: Held = '-';
  let heldRound: number | null = null;
  let flows: FindingStat['flows'] = null;
  let reviewer = '-';
  if (rounds > 0) {
    // Round 1 is decided by its re-attack. With no re-attack it is a miss only when the record shows
    // why there was none: Droid changed no file, or Droid failed in that round.
    const first = mine.find((e) => e.round === 1 && (e.kind === 'reattack' || e.kind === 'blocked' || (e.kind === 'fix_round' && e.data.changed === false)));
    heldRound1 = !first ? NR : first.kind === 'reattack' ? asHeld(heldOf(first)) : 'no';

    const last = reattacks.at(-1);
    if (last) {
      held = asHeld(heldOf(last));
      if (held === 'yes') heldRound = typeof last.round === 'number' ? last.round : null;
      flows = countOk(last.data.smoke);
    } else {
      // No build was re-attacked. That is a miss unless a commit exists whose check is not on record.
      held = fixRounds.some((e) => e.data.changed !== false) ? NR : 'no';
    }
    const ran = reviews.filter((e) => e.data.skipped !== true);
    reviewer = ran.length ? verdictOf(ran[ran.length - 1]) : reviews.length ? 'not run' : NR;
  }

  const pr = prs.find(isLivePr);
  const outcome: Outcome = pr ? 'draft PR' : prs.length ? 'PR not live' : blocks.length ? 'asked the owner' : 'open';
  return {
    run,
    attack: String(a.id),
    title: str(a.title) ?? NR,
    rounds,
    heldRound1,
    held,
    heldRound,
    flows,
    reviewer,
    outcome,
    pr: pr ? String(pr.data.pr) : null,
    ownerReason: outcome === 'asked the owner' ? clip((str(blocks[blocks.length - 1].data.reason) ?? NR).replace(new RegExp(`^${a.id}: `), ''), 260) : null,
  };
}

// ---------- per run ----------
export interface RunStat {
  run: string;
  /** Time of the first and the last record, epoch ms. */
  firstAt: number | null;
  lastAt: number | null;
  /** What queued the scan: deploy, try, sweep, board, dry-run. */
  trigger: string;
  ref: string;
  /** Where the scan ran: sandbox or local-target. */
  target: string;
  /** live, "live except git, gh", "dry run", "stand-in fixer". */
  mode: string;
  dryRun: boolean;
  fakeDroid: boolean;
  fixture: boolean;
  /** Attacks that apply to this deploy, and how many of them got in (before any fix). */
  attacksRun: number;
  holes: number;
  flowsBefore: { ok: number; total: number } | null;
  findings: FindingStat[];
  reviews: ReviewStat[];
  /** What the times below are measured from. */
  clock: 'deploy' | 'scan start' | null;
  /** Milliseconds from the clock start. null = not recorded. */
  ms: { scanStart: number | null; scanDone: number | null; firstHeld: number | null; firstPr: number | null; boot: number | null };
  notes: string[];
}

function summarizeRun(run: string, evs: Rec[]): RunStat | null {
  const intake = evs.find((e) => e.kind === 'intake');
  const scanStart = evs.find((e) => e.kind === 'scan' && e.data.status === 'started');
  const scanDone = evs.find((e) => e.kind === 'scan' && e.data.status === 'done' && Array.isArray(e.data.attacks));
  if (!scanDone) return null;
  const notes: string[] = [];

  // Clock start: the deploy time when the run came from a deploy (the intake record, or the same value
  // on the scan record, which carries the Board task's "deployed" label). Otherwise the scan start.
  let start = toMs(intake?.data.deployedAt);
  let clock: RunStat['clock'] = start === null ? null : 'deploy';
  if (start === null && scanStart?.data.source === 'deploy') {
    start = toMs(scanStart.data.deployedAt);
    if (start !== null) clock = 'deploy';
  }
  if (start === null && scanStart) {
    start = timeOf(scanStart);
    if (start !== null) clock = 'scan start';
  }
  const since = (e: Rec | undefined, what: string): number | null => {
    const t = e ? timeOf(e) : null;
    if (t === null || start === null) return null;
    if (t < start) {
      notes.push(`${what} is dated before the clock start, so that time is ${NR}`);
      return null;
    }
    return t - start;
  };
  const boot = scanDone.data.boot?.total;

  const attacks: any[] = scanDone.data.attacks.filter((a: any) => a && a.applicable);
  const holes = attacks.filter((a) => a.succeeded);

  const dryRun = evs.some((e) => e.data.dryRun === true);
  const fakeDroid = evs.some((e) => e.data.droid === 'fake');
  const lists = evs.map((e) => e.data.live).filter((l): l is string => typeof l === 'string').map((l) => l.split(','));
  const off = EFFECTS.filter((k) => lists.some((l) => !l.includes(k)));
  const mode = dryRun || fakeDroid
    ? [dryRun ? 'dry run' : '', fakeDroid ? 'stand-in fixer' : ''].filter(Boolean).join(', ')
    : off.length ? `live except ${off.join(', ')}` : 'live';

  const ref = str(scanDone.data.ref) ?? str(scanStart?.data.ref) ?? str(intake?.data.ref) ?? NR;
  const times = evs.map(timeOf).filter((t): t is number => t !== null);
  return {
    run,
    firstAt: times.length ? Math.min(...times) : null,
    lastAt: times.length ? Math.max(...times) : null,
    trigger: str(intake?.data.source) ?? str(scanStart?.data.source) ?? NR,
    ref: /^[0-9a-f]{40}$/i.test(ref) ? ref.slice(0, 7) : ref,
    target: str(scanDone.data.target) ?? NR,
    mode,
    dryRun,
    fakeDroid,
    fixture: evs.some((e) => e.data.fixture === true),
    attacksRun: attacks.length,
    holes: holes.length,
    flowsBefore: countOk(scanDone.data.smoke),
    findings: holes.map((a) => findingStat(run, a, evs.filter((e) => e.attack === a.id))),
    reviews: evs.filter((e) => e.kind === 'review').map((e) => ({
      run,
      attack: e.attack ?? NR,
      round: typeof e.round === 'number' ? e.round : null,
      skipped: e.data.skipped === true,
      verdict: verdictOf(e),
      reason: reasonLine(e.data.text, verdictOf(e)),
    })),
    clock,
    ms: {
      // The wait for the worker is only known when the clock starts before the scan does.
      scanStart: clock === 'deploy' ? since(scanStart, 'the scan start') : null,
      scanDone: since(scanDone, 'the end of the scan'),
      firstHeld: since(evs.find((e) => e.kind === 'reattack' && heldOf(e) === true), 'the first fix that held'),
      firstPr: since(evs.find((e) => e.kind === 'pr' && isLivePr(e)), 'the first draft PR'),
      boot: typeof boot === 'number' && Number.isFinite(boot) && boot >= 0 ? boot * 1000 : null,
    },
    notes,
  };
}

// ---------- all runs ----------
export interface Agg {
  /** Runs with a value, out of the runs measured. */
  n: number;
  of: number;
  median: number | null;
  max: number | null;
}
export interface Rate {
  held: number;
  /** Findings where the answer is on record (yes or no). */
  of: number;
  notRecorded: number;
}

export interface Stats {
  source: string;
  records: number;
  skipped: number;
  runsSeen: number;
  /** True when a measured run is a test fixture. The output says so. */
  fixture: boolean;
  runs: RunStat[];
  leftOut: { run: string; why: string }[];
  holes: number;
  /** Findings with at least one fix round on record. */
  attempted: number;
  /** Measured runs whose scan found no hole. They have nothing to fix. */
  cleanRuns: number;
  round1: Rate;
  overall: Rate;
  draftPrs: number;
  askedOwner: number;
  times: { scanStart: Agg; scanDone: Agg; firstHeld: Agg; firstPr: Agg; boot: Agg };
  clocks: { deploy: number; scanStart: number; none: number };
  reviewer: { passed: number; failed: number; blocked: number; noVerdict: number; notRun: number; blocks: ReviewStat[] };
  owner: { run: string; attack: string; reason: string }[];
}

function agg(values: (number | null)[]): Agg {
  const v = values.filter((x): x is number => x !== null).sort((a, b) => a - b);
  const mid = v.length >> 1;
  return {
    n: v.length,
    of: values.length,
    median: !v.length ? null : v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2,
    max: v.length ? v[v.length - 1] : null,
  };
}

export function compute(loaded: Loaded, opts: { all?: boolean } = {}): Stats {
  const byRun = new Map<string, Rec[]>();
  for (const r of loaded.records) {
    const list = byRun.get(r.run);
    if (list) list.push(r);
    else byRun.set(r.run, [r]);
  }
  // seq is the epoch ms of the write. Records of one ms keep their load order, which is file name order.
  const key = (e: Rec) => (typeof e.seq === 'number' && Number.isFinite(e.seq) ? e.seq : timeOf(e) ?? 0);
  const runs: RunStat[] = [];
  const leftOut: Stats['leftOut'] = [];
  for (const [run, evs] of byRun) {
    evs.sort((a, b) => key(a) - key(b));
    const s = summarizeRun(run, evs);
    if (!s) leftOut.push({ run, why: 'no finished scan' });
    else if (!opts.all && (s.dryRun || s.fakeDroid)) leftOut.push({ run, why: s.mode });
    else runs.push(s);
  }
  runs.sort((a, b) => (a.firstAt ?? 0) - (b.firstAt ?? 0) || (a.run < b.run ? -1 : 1));
  leftOut.sort((a, b) => (a.run < b.run ? -1 : 1));

  const findings = runs.flatMap((r) => r.findings);
  const rate = (pick: (f: FindingStat) => Held): Rate => ({
    held: findings.filter((f) => pick(f) === 'yes').length,
    of: findings.filter((f) => pick(f) === 'yes' || pick(f) === 'no').length,
    notRecorded: findings.filter((f) => pick(f) === NR).length,
  });
  const reviews = runs.flatMap((r) => r.reviews);
  const ran = reviews.filter((r) => !r.skipped);
  const withHoles = runs.filter((r) => r.holes > 0);
  return {
    source: loaded.source,
    records: loaded.records.length,
    skipped: loaded.skipped.length,
    runsSeen: byRun.size,
    fixture: runs.some((r) => r.fixture),
    runs,
    leftOut,
    holes: findings.length,
    attempted: findings.filter((f) => f.rounds > 0).length,
    cleanRuns: runs.length - withHoles.length,
    round1: rate((f) => f.heldRound1),
    overall: rate((f) => f.held),
    draftPrs: findings.filter((f) => f.outcome === 'draft PR').length,
    askedOwner: findings.filter((f) => f.outcome === 'asked the owner').length,
    times: {
      scanStart: agg(runs.map((r) => r.ms.scanStart)),
      scanDone: agg(runs.map((r) => r.ms.scanDone)),
      // A run with no hole has no fix to wait for, so it is not a missing value in these two.
      firstHeld: agg(withHoles.map((r) => r.ms.firstHeld)),
      firstPr: agg(withHoles.map((r) => r.ms.firstPr)),
      boot: agg(runs.map((r) => r.ms.boot)),
    },
    clocks: {
      deploy: runs.filter((r) => r.clock === 'deploy').length,
      scanStart: runs.filter((r) => r.clock === 'scan start').length,
      none: runs.filter((r) => r.clock === null).length,
    },
    reviewer: {
      passed: ran.filter((r) => r.verdict === 'PASS').length,
      failed: ran.filter((r) => r.verdict === 'FAIL').length,
      blocked: ran.filter((r) => r.verdict === 'BLOCKED').length,
      noVerdict: ran.filter((r) => r.verdict === NR).length,
      notRun: reviews.length - ran.length,
      blocks: ran.filter((r) => r.verdict === 'FAIL' || r.verdict === 'BLOCKED'),
    },
    owner: findings.filter((f) => f.outcome === 'asked the owner').map((f) => ({ run: f.run, attack: f.attack, reason: f.ownerReason ?? NR })),
  };
}

// ---------- output ----------
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const secs = (ms: number | null) => (ms === null ? NR : String(Math.round(ms / 1000)));
function secsMin(ms: number | null): string {
  if (ms === null) return NR;
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${s} s (${(s / 60).toFixed(1)} min)` : `${s} s`;
}
const utc = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const count = (c: { ok: number; total: number } | null, none: string) => (c ? `${c.ok} of ${c.total}` : none);

function rateText(r: Rate): string {
  const main = r.of ? `${r.held} of ${r.of} (${Math.round((100 * r.held) / r.of)}%)` : 'no fix round on record';
  return r.notRecorded ? `${main}, ${r.notRecorded} ${NR}` : main;
}

function sourceLines(s: Stats): string[] {
  const firsts = s.runs.map((r) => r.firstAt).filter((t): t is number => t !== null);
  const lasts = s.runs.map((r) => r.lastAt).filter((t): t is number => t !== null);
  const lines = [`Source: ${s.source}. ${plural(s.records, 'record')} in ${plural(s.runsSeen, 'run')}, ${s.runs.length} measured.`];
  if (firsts.length) lines.push(`Records of the measured runs: ${utc(Math.min(...firsts))} to ${utc(Math.max(...lasts))}.`);
  if (s.skipped) lines.push(`${plural(s.skipped, 'file')} held no run record and ${s.skipped === 1 ? 'was' : 'were'} skipped.`);
  const why = new Map<string, number>();
  for (const l of s.leftOut) why.set(l.why, (why.get(l.why) ?? 0) + 1);
  if (why.size) lines.push(`Left out: ${[...why].map(([w, n]) => `${n} (${w})`).join(', ')}.`);
  return lines;
}

function warnings(s: Stats): string[] {
  const out: string[] = [];
  if (s.fixture) out.push('TEST FIXTURES. These records were written by hand for the tests. They are not results.');
  const marked = s.runs.filter((r) => r.dryRun || r.fakeDroid).length;
  if (marked) out.push(`${plural(marked, 'run')} below ${marked === 1 ? 'is a dry run or used' : 'are dry runs or used'} the stand-in fixer (see Mode). Do not report ${marked === 1 ? 'it' : 'them'} as results.`);
  return out;
}

function headline(s: Stats): [string, string][] {
  const rows: [string, string][] = [
    ['Runs measured', String(s.runs.length)],
    ['Holes found, before any fix', s.runs.length ? `${s.holes} (per run: ${s.runs.map((r) => r.holes).join(', ')})` : '0'],
    ['Holes left with no fix that held, after', s.holes ? `${s.holes - s.overall.held} of ${s.holes}` : '0'],
    ['Fix held in round 1', rateText(s.round1)],
    ['Fix held, any round', rateText(s.overall)],
    ['Draft PRs opened', String(s.draftPrs)],
    ['Findings handed to the owner', String(s.askedOwner)],
  ];
  if (s.holes > s.attempted) rows.push(['Holes with no fix round on record', String(s.holes - s.attempted)]);
  return rows;
}

function timeRows(s: Stats): string[][] {
  const row = (label: string, a: Agg) => [label, `${a.n} of ${a.of}`, secsMin(a.median), secsMin(a.max)];
  return [
    row('scan start (wait for the worker)', s.times.scanStart),
    row('scan done', s.times.scanDone),
    row('first fix held', s.times.firstHeld),
    row('first draft PR', s.times.firstPr),
  ];
}

// The worker times the Sandbox boot of the scan itself (create, npm ci, build, start). Part of "scan done".
function bootLine(s: Stats): string {
  const b = s.times.boot;
  return b.n ? `Sandbox boot inside the scan, by the worker's own timer: median ${secsMin(b.median)}, max ${secsMin(b.max)}, ${b.n} of ${plural(b.of, 'run')}.` : '';
}

function clockLine(s: Stats): string {
  const parts: string[] = [];
  if (s.clocks.deploy) parts.push(`the deploy time for ${plural(s.clocks.deploy, 'run')}`);
  if (s.clocks.scanStart) parts.push(`the scan start for ${plural(s.clocks.scanStart, 'run')} (no deploy time on record)`);
  if (s.clocks.none) parts.push(`${NR} for ${plural(s.clocks.none, 'run')}`);
  if (!parts.length) return '';
  const clean = s.cleanRuns ? ` ${plural(s.cleanRuns, 'run')} found no hole, so the two fix rows do not count ${s.cleanRuns === 1 ? 'it' : 'them'}.` : '';
  return `Clock start: ${parts.join(', ')}. A run with no value for a row is left out of that row.${clean}`;
}

const RUN_HEAD = ['Run', 'Trigger', 'Ref', 'Mode', 'Attacks that got in', 'Fix held', 'Draft PRs', 'Asked owner', 'Scan done (s)', 'First fix held (s)', 'First draft PR (s)', 'Clock start'];
function runRow(r: RunStat, name: string): string[] {
  return [
    name,
    r.trigger,
    r.ref,
    r.mode,
    `${r.holes} of ${r.attacksRun}`,
    r.holes ? `${r.findings.filter((f) => f.held === 'yes').length} of ${r.holes}` : '-',
    String(r.findings.filter((f) => f.outcome === 'draft PR').length),
    String(r.findings.filter((f) => f.outcome === 'asked the owner').length),
    secs(r.ms.scanDone),
    r.holes ? secs(r.ms.firstHeld) : '-',
    r.holes ? secs(r.ms.firstPr) : '-',
    r.clock ?? NR,
  ];
}

const CLEAN_NOTE = '"-": the scan of that run found no hole, so there was nothing to fix.';

const FINDING_HEAD = ['Run', 'Attack', 'Rounds', 'Held in round 1', 'Fix held', 'Flows after', 'Reviewer', 'Outcome'];
function findingRow(f: FindingStat, name: string, attack: string, outcome: string): string[] {
  return [
    name,
    attack,
    String(f.rounds),
    f.heldRound1,
    f.held === 'yes' && f.heldRound ? `yes (round ${f.heldRound})` : f.held,
    count(f.flows, f.rounds ? NR : '-'),
    f.reviewer,
    outcome,
  ];
}

function reviewerLine(s: Stats): string {
  const r = s.reviewer;
  const ran = r.passed + r.failed + r.blocked + r.noVerdict;
  if (!ran && !r.notRun) return 'No review is on record.';
  return [
    `The read-only reviewer ran on ${plural(ran, 'fix', 'fixes')}: passed ${r.passed}, blocked ${r.failed + r.blocked} (${r.failed} FAIL, ${r.blocked} BLOCKED)${r.noVerdict ? `, ${r.noVerdict} with no verdict on record` : ''}.`,
    r.notRun ? `It did not run on ${plural(r.notRun, 'fix', 'fixes')} that the re-attack had already failed.` : '',
  ].filter(Boolean).join(' ');
}
const blockLine = (b: ReviewStat, name: string) =>
  `${name} ${b.attack} round ${b.round ?? NR}: ${b.reason.startsWith(`${b.verdict} `) ? b.reason : `${b.verdict}. ${b.reason}`}`;

function textTable(head: string[], rows: string[][]): string {
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(w[i])).join('  ').trimEnd();
  return [line(head), line(w.map((n) => '-'.repeat(n))), ...rows.map(line)].map((l) => `  ${l}`).join('\n');
}

export function renderText(s: Stats): string {
  const out: string[] = ['Measured results from run records', ...sourceLines(s), ...warnings(s), ''];
  out.push(textTable(['Measure', 'Value'], headline(s)));
  if (!s.runs.length) return out.join('\n');
  out.push('', s.clocks.deploy === s.runs.length ? 'Time from deploy' : 'Time from deploy, or from scan start', textTable(['To', 'Runs with a time', 'Median', 'Max'], timeRows(s)));
  out.push(...[clockLine(s), bootLine(s)].filter(Boolean).map((l) => `  ${l}`));
  out.push('', 'Runs', textTable(RUN_HEAD, s.runs.map((r) => runRow(r, r.run))));
  if (s.cleanRuns) out.push(`  ${CLEAN_NOTE}`);
  for (const r of s.runs) for (const n of r.notes) out.push(`  Note, ${r.run}: ${n}.`);
  const findings = s.runs.flatMap((r) => r.findings);
  if (findings.length) {
    out.push('', 'Findings', textTable(FINDING_HEAD, findings.map((f) => findingRow(f, f.run, f.attack, f.outcome))));
    out.push(`  Held: the same attack was blocked on a fresh build of the fix and every normal flow passed.${findings.some((f) => !f.rounds) ? ' "-": no fix round ran.' : ''}`);
  }
  out.push('', 'Reviewer Droid', `  ${reviewerLine(s)}`, ...s.reviewer.blocks.map((b) => `  ${blockLine(b, b.run)}`));
  if (s.owner.length) out.push('', 'Asked the owner', ...s.owner.map((o) => `  ${o.run} ${o.attack}: ${o.reason}`));
  return out.join('\n');
}

function mdTable(head: string[], rows: string[][]): string {
  const esc = (c: string) => c.replace(/\|/g, '\\|').replace(/\s+/g, ' ');
  return [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(esc).join(' | ')} |`)].join('\n');
}

export function renderMarkdown(s: Stats, opts: { site?: string } = {}): string {
  const site = opts.site?.replace(/\/+$/, '');
  const name = (run: string) => (site ? `[${run}](${site}/runs/${run})` : run);
  const out: string[] = ['## Measured results', '', sourceLines(s).join(' '), ''];
  for (const w of warnings(s)) out.push(`> ${w}`, '');
  out.push(`Every number below comes from the run records the factory writes at each step. A value that is missing says "${NR}" and is left out of the medians.`, '');
  out.push(mdTable(['Measure', 'Value'], headline(s)));
  if (!s.runs.length) return out.join('\n');
  out.push('', 'A fix held when plain code ran the same attack against a fresh build of the fix, the attack was blocked, and every normal flow still passed.');
  out.push('', s.clocks.deploy === s.runs.length ? '### Time from deploy' : '### Time from deploy, or from scan start', '', mdTable(['To', 'Runs with a time', 'Median', 'Max'], timeRows(s)), '', [clockLine(s), bootLine(s)].filter(Boolean).join(' '));
  out.push('', '### Runs', '', mdTable(RUN_HEAD, s.runs.map((r) => runRow(r, name(r.run)))));
  if (s.cleanRuns) out.push('', CLEAN_NOTE);
  const notes = s.runs.flatMap((r) => r.notes.map((n) => `- ${r.run}: ${n}.`));
  if (notes.length) out.push('', ...notes);
  const findings = s.runs.flatMap((r) => r.findings);
  if (findings.length) {
    const rows = findings.map((f) => findingRow(f, name(f.run), `${f.attack} ${f.title}`, f.outcome === 'draft PR' && f.pr ? `[draft PR](${f.pr})` : f.outcome));
    out.push('', '### Findings', '', mdTable(FINDING_HEAD, rows));
    if (findings.some((f) => !f.rounds)) out.push('', '"-" means no fix round ran for that finding.');
  }
  out.push('', '### Reviewer Droid', '', reviewerLine(s));
  if (s.reviewer.blocks.length) out.push('', ...s.reviewer.blocks.map((b) => `- ${blockLine(b, b.run)}`));
  if (s.owner.length) out.push('', '### Asked the owner', '', ...s.owner.map((o) => `- ${o.run} ${o.attack}: ${o.reason}`));
  return out.join('\n');
}

// ---------- cli ----------
const USAGE = `Usage: tsx stats.ts [folder or .json file] [--md] [--all] [--site=<url>]
  no folder   read runs/ from Vercel Blob (needs BLOB_READ_WRITE_TOKEN)
  --md        print a markdown section for docs/RESULTS.md
  --all       also count dry runs and runs with the stand-in fixer
  --site      with --md, link each run to <url>/runs/<run>`;

export async function main(argv: string[]): Promise<number> {
  let args;
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { md: { type: 'boolean' }, all: { type: 'boolean' }, site: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
    });
  } catch (e) {
    console.error(`${(e as Error).message}\n${USAGE}`);
    return 2;
  }
  if (args.values.help) {
    console.log(USAGE);
    return 0;
  }
  if (args.positionals.length > 1) {
    console.error(`One folder at most.\n${USAGE}`);
    return 2;
  }
  let loaded: Loaded;
  let site = args.values.site;
  if (args.positionals[0]) {
    loaded = loadLocal(args.positionals[0]);
  } else {
    const { config } = await import('./config.ts'); // loads guard/.env.local, like the worker
    if (!config.blobToken) {
      console.error(`BLOB_READ_WRITE_TOKEN is not set and no folder was given.\n${USAGE}`);
      return 2;
    }
    console.error('Reading runs/ from Vercel Blob ...');
    loaded = await loadBlob(config.blobToken);
    console.error(`Read ${loaded.records.length} records.`);
    site ??= process.env.GUARD_SITE_URL || LIVE_SITE;
  }
  const stats = compute(loaded, { all: args.values.all });
  console.log(args.values.md ? renderMarkdown(stats, { site }) : renderText(stats));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (e: Error) => {
      console.error(`stats failed: ${e.message}`);
      process.exitCode = 1;
    },
  );
}
