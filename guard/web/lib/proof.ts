// Picks the one finding the home page shows first, as proof: a request that got in before the fix and
// the same request after it. Built on the Trace objects from loadRuns() and the finding states in
// app/trace.ts. Pure functions, no I/O.
import { plainTitle } from './checks';
import { alignProbes, findingStatus, headline, probesOf, reviewOf, type Finding, type Probe, type Trace } from '@/app/trace';

export interface Part {
  text: string;
  mark: boolean; // the part that leaked
}
export interface Request {
  code: string; // method, path and body, shown in mono
  note?: string; // who sent it, in words
}
export interface Side {
  status?: string;
  parts: Part[];
  request?: Request; // only when it differs from the request above the rows (older records)
}
export interface Proof {
  runId: string;
  attack: string;
  sample: boolean;
  startMs: number | null;
  headline: string; // the run in one sentence
  title: string;
  request: Request;
  before: Side;
  after: Side;
  fixed: boolean; // the finding's state is fixed
  status: string; // the finding's state in words, shown when it is not fixed
  standIn: boolean; // a test script wrote the fix, not a Droid
  round: number | null;
  sandbox: boolean; // the check ran in a Vercel Sandbox
  flows: { ok: number; total: number };
  verdict?: string; // the reviewer's, when one was recorded
  pr?: string; // a real draft pull request
}

// ---------- which finding qualifies ----------
// The latest re-attack did not get in and every normal flow still passed.
const held = (f: Finding) => f.last?.obs?.gotIn === false && Boolean(f.last.flows?.length) && f.last.flows!.every((x) => x.ok);
const realPr = (f: Finding) => (f.ship?.real && f.ship.pr ? f.ship.pr : undefined);
const liveRun = (t: Trace) => !t.sample && !t.dryRun && !t.fakeDroid;

// The request that got in before the fix, and the same request in the latest re-attack.
function pair(f: Finding): { before: Probe; after: Probe } | null {
  const rows = alignProbes(probesOf(f.before).probes, probesOf(f.last?.obs ?? null).probes);
  const row = rows.find((r) => r.before?.gotIn === true && r.after) ?? rows.find((r) => r.before?.gotIn === true);
  if (!row?.before?.request || !row.before.status) return null;
  // Older records keep one request per result, so the after side may be a different request.
  const after = row.after ?? probesOf(f.last?.obs ?? null).probes.at(-1);
  return after?.status ? { before: row.before, after } : null;
}

const qualifies = (f: Finding) => f.before?.gotIn === true && (f.state === 'fixed' || held(f)) && f.last?.obs?.gotIn === false && pair(f) !== null;

// In one run: a finding with a real draft PR first, then one in state fixed, then one that held.
function bestIn(t: Trace): Finding | undefined {
  const ok = t.findings.filter(qualifies);
  return ok.find(realPr) ?? ok.find((f) => f.state === 'fixed') ?? ok[0];
}

// The newest live run with a qualifying finding (the list comes newest first, hidden runs already out).
// No live run qualifies: the sample recorded from a dry run, labeled as one. A sample written by hand
// is never used, since no Droid or script ever ran it.
// A refusal reads at a glance (200, then 404). A check that is blocked with the same status, such as a
// checkout that still answers 201 but charges the right price, needs the body read, so the newest run
// with a refusal comes first and the newest run with any qualifying finding second.
const refused = (f: Finding) => {
  const p = pair(f);
  return Boolean(p && p.before.status !== p.after.status && Number(p.after.status) >= 400);
};

export function pickProof(live: Trace[], samples: Trace[]): Proof | null {
  const runs = [...live.filter(liveRun), ...samples.filter((s) => s.dryRun)];
  for (const t of runs) {
    const ok = t.findings.filter((f) => qualifies(f) && refused(f));
    const f = ok.find(realPr) ?? ok.find((x) => x.state === 'fixed') ?? ok[0];
    if (f) return build(t, f);
  }
  for (const t of runs) {
    const f = bestIn(t);
    if (f) return build(t, f);
  }
  return null;
}

// ---------- shaping it for the page ----------
// "GET /api/debug (no cookie)" -> GET /api/debug, not signed in
export function splitRequest(r: string): Request {
  const m = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(r);
  if (!m) return { code: r };
  return { code: m[1], note: m[2].replace(/^no cookie$/i, 'not signed in') };
}

type Range = [number, number];

// Where the leaked values sit in a response snippet.
function leaks(attack: string, text: string): Range[] {
  const out: Range[] = [];
  const quoted = (re: RegExp) => {
    for (const m of text.matchAll(re)) {
      const end = m.index! + m[0].length - 1; // the closing quote
      if (m[1]) out.push([end - m[1].length, end]);
    }
  };
  if (attack === 'A3') quoted(/"ELF_PAYMENTS_KEY"\s*:\s*"([^"]*)"/g);
  if (attack === 'A1' || attack === 'A2') {
    for (const m of text.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) out.push([m.index!, m.index! + m[0].length]);
    quoted(/"address"\s*:\s*"([^"]*)"/g);
  }
  if (attack === 'A4') {
    const m = /"(?:total|price)"\s*:\s*(-?\d+(?:\.\d+)?)/.exec(text);
    if (m) out.push([m.index + m[0].length - m[1].length, m.index + m[0].length]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

const AROUND = 220;

// About 220 characters around the first leaked value, with the leaks marked.
export function marked(attack: string, text: string): Part[] {
  const ranges = leaks(attack, text);
  let from = 0;
  let to = text.length;
  if (text.length > AROUND) {
    const first = ranges[0]?.[0] ?? 0;
    from = Math.max(0, Math.min(first - 70, text.length - AROUND));
    to = Math.min(text.length, from + AROUND);
    // Start at a field or word boundary, not halfway through one.
    if (from > 0) {
      const cut = text.slice(from, first).search(/[\s,{]/);
      if (cut >= 0) from += cut + 1;
    }
  }
  const parts: Part[] = [];
  let at = from;
  for (const [a, b] of ranges) {
    const s = Math.max(a, from);
    const e = Math.min(b, to);
    if (e <= s || s < at) continue;
    if (s > at) parts.push({ text: text.slice(at, s), mark: false });
    parts.push({ text: text.slice(s, e), mark: true });
    at = e;
  }
  if (at < to) parts.push({ text: text.slice(at, to), mark: false });
  if (from > 0) parts.unshift({ text: '...', mark: false });
  if (to < text.length) parts.push({ text: '...', mark: false });
  return parts;
}

function build(t: Trace, f: Finding): Proof {
  const { before, after } = pair(f)!;
  const last = f.last!;
  const reviewEv = f.events.filter((e) => e.kind === 'review' && e.round === last.round).at(-1);
  const review = reviewEv ? reviewOf(reviewEv) : null;
  const flows = last.flows ?? [];
  return {
    runId: t.id,
    attack: f.id,
    sample: t.sample,
    startMs: t.startMs,
    headline: headline(t),
    title: plainTitle(f.id, f.title),
    request: splitRequest(before.request!),
    before: { status: before.status, parts: marked(f.id, before.snippet ?? '') },
    after: {
      status: after.status,
      parts: marked('', after.snippet ?? ''),
      request: after.request && after.request !== before.request ? splitRequest(after.request) : undefined,
    },
    fixed: f.state === 'fixed',
    status: findingStatus(f),
    standIn: t.sample || t.fakeDroid,
    round: f.fixedRound ?? last.round,
    sandbox: last.target === 'sandbox',
    flows: { ok: flows.filter((x) => x.ok).length, total: flows.length },
    verdict: review && !review.skipped ? review.verdict : undefined,
    pr: realPr(f),
  };
}
