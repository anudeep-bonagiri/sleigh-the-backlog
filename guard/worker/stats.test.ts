// Checks stats.ts against the three fixture runs in fixtures/ (clean, round 2, blocked by the reviewer)
// and against small hand-built records for the cases the fixtures do not hold.
//   npm run stats:test
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compute, loadBlob, loadLocal, renderMarkdown, renderText, type FindingStat, type Loaded, type Rec, type RunStat, type Stats } from './stats.ts';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(here, 'fixtures');
const fixtures = () => compute(loadLocal(FIXTURES));

function runOf(s: Stats, id: string): RunStat {
  const r = s.runs.find((x) => x.run === id);
  assert.ok(r, `run ${id} is measured`);
  return r;
}
function findingOf(s: Stats, id: string, attack: string): FindingStat {
  const f = runOf(s, id).findings.find((x) => x.attack === attack);
  assert.ok(f, `finding ${id} ${attack}`);
  return f;
}

// ---------- the three fixture runs ----------
test('fixtures: three runs measured, three holes each', () => {
  const s = fixtures();
  assert.equal(s.runsSeen, 3);
  assert.deepEqual(s.runs.map((r) => r.run), ['fixture-clean', 'fixture-round2', 'fixture-reviewer-blocked']);
  assert.deepEqual(s.leftOut, []);
  assert.equal(s.skipped, 0);
  assert.equal(s.fixture, true);
  assert.equal(s.holes, 9);
  // A4 does not apply to these deploys, so 3 attacks ran and 3 got in.
  assert.deepEqual(s.runs.map((r) => [r.holes, r.attacksRun]), [[3, 3], [3, 3], [3, 3]]);
  assert.deepEqual(s.runs.map((r) => r.flowsBefore), [{ ok: 5, total: 5 }, { ok: 5, total: 5 }, { ok: 5, total: 5 }]);
  assert.deepEqual(s.runs.map((r) => [r.trigger, r.ref, r.target, r.mode]), [
    ['deploy', '0f1e2d3', 'sandbox', 'live'],
    ['deploy', '89abcde', 'sandbox', 'live'],
    ['try', 'main', 'sandbox', 'live'],
  ]);
});

test('fixtures: the clean run holds in round 1 and ships three draft PRs', () => {
  const s = fixtures();
  for (const [attack, num] of [['A1', 101], ['A2', 102], ['A3', 103]] as const) {
    assert.deepEqual(findingOf(s, 'fixture-clean', attack), {
      run: 'fixture-clean',
      attack,
      title: findingOf(s, 'fixture-clean', attack).title,
      rounds: 1,
      heldRound1: 'yes',
      held: 'yes',
      heldRound: 1,
      flows: { ok: 5, total: 5 },
      reviewer: 'PASS',
      outcome: 'draft PR',
      pr: `https://github.com/example/elf-orders/pull/${num}`,
      ownerReason: null,
    });
  }
  assert.equal(findingOf(s, 'fixture-clean', 'A1').title, 'Order IDOR: any signed-in user can read any order');
});

test('fixtures: a fix that misses in round 1 and holds in round 2', () => {
  const s = fixtures();
  const a1 = findingOf(s, 'fixture-round2', 'A1');
  assert.equal(a1.rounds, 2);
  assert.equal(a1.heldRound1, 'no');
  assert.equal(a1.held, 'yes');
  assert.equal(a1.heldRound, 2);
  assert.equal(a1.reviewer, 'PASS');
  assert.equal(a1.outcome, 'draft PR');
  // The other two findings of that run hold in round 1.
  assert.deepEqual(['A2', 'A3'].map((a) => findingOf(s, 'fixture-round2', a).heldRound1), ['yes', 'yes']);
  // The first fix that held in this run is A1 round 2, not A1 round 1.
  assert.equal(runOf(s, 'fixture-round2').ms.firstHeld, 365_000);
});

test('fixtures: a fix the reviewer blocked goes to the owner, with the reason', () => {
  const s = fixtures();
  const a2 = findingOf(s, 'fixture-reviewer-blocked', 'A2');
  assert.equal(a2.rounds, 1);
  assert.equal(a2.held, 'yes'); // the re-attack was blocked and the flows passed
  assert.equal(a2.reviewer, 'BLOCKED');
  assert.equal(a2.outcome, 'asked the owner');
  assert.equal(a2.pr, null);
  assert.equal(a2.ownerReason, 'the re-attack is blocked on guard/fixture-reviewer-blocked-a2, but the reviewer is missing evidence. Open the draft PR anyway? Reply in this thread.');

  // A3 held in round 1, the reviewer said FAIL, round 2 passed.
  const a3 = findingOf(s, 'fixture-reviewer-blocked', 'A3');
  assert.deepEqual([a3.rounds, a3.heldRound1, a3.held, a3.heldRound, a3.reviewer, a3.outcome], [2, 'yes', 'yes', 2, 'PASS', 'draft PR']);

  assert.deepEqual({ ...s.reviewer, blocks: s.reviewer.blocks.length }, { passed: 8, failed: 1, blocked: 1, noVerdict: 0, notRun: 1, blocks: 2 });
  assert.deepEqual(s.reviewer.blocks.map((b) => [b.run, b.attack, b.round, b.verdict, b.reason]), [
    ['fixture-reviewer-blocked', 'A2', 1, 'BLOCKED', 'BLOCKED 1. The attack no longer gets in: expected proof that the role comes from the signed session; observed the diff reads a role, the evidence does not show where it is set'],
    ['fixture-reviewer-blocked', 'A3', 1, 'FAIL', 'FAIL 1. The attack no longer gets in: expected no config in the response of the debug route; observed status 200 with the env block still in the body'],
  ]);
  assert.deepEqual(s.owner.map((o) => [o.run, o.attack]), [['fixture-reviewer-blocked', 'A2']]);
});

test('fixtures: hold rate in round 1 and overall', () => {
  const s = fixtures();
  assert.equal(s.attempted, 9);
  assert.deepEqual(s.round1, { held: 8, of: 9, notRecorded: 0 });
  assert.deepEqual(s.overall, { held: 9, of: 9, notRecorded: 0 });
  assert.equal(s.draftPrs, 8);
  assert.equal(s.askedOwner, 1);
});

test('fixtures: times from the clock start, median and max', () => {
  const s = fixtures();
  assert.deepEqual(s.runs.map((r) => [r.clock, r.ms.scanStart, r.ms.scanDone, r.ms.firstHeld, r.ms.firstPr, r.ms.boot]), [
    ['deploy', 10_000, 80_000, 215_000, 300_000, 62_000],
    ['deploy', 20_000, 100_000, 365_000, 450_000, 71_000],
    // "Scan now" has no deploy time: the clock is the scan start and the wait before it is not recorded.
    ['scan start', null, 90_000, 225_000, 310_000, 66_000],
  ]);
  assert.deepEqual(s.clocks, { deploy: 2, scanStart: 1, none: 0 });
  assert.deepEqual(s.times.scanDone, { n: 3, of: 3, median: 90_000, max: 100_000 });
  assert.deepEqual(s.times.firstHeld, { n: 3, of: 3, median: 225_000, max: 365_000 });
  assert.deepEqual(s.times.firstPr, { n: 3, of: 3, median: 310_000, max: 450_000 });
  assert.deepEqual(s.times.scanStart, { n: 2, of: 3, median: 15_000, max: 20_000 }); // even count: mean of the middle two
  assert.deepEqual(s.times.boot, { n: 3, of: 3, median: 66_000, max: 71_000 });
});

test('fixtures: the plain table', () => {
  const text = renderText(fixtures());
  const has = (re: RegExp) => assert.match(text, re);
  has(/^Measured results from run records\nSource: local folder .*fixtures\. 68 records in 3 runs, 3 measured\.$/m);
  has(/^TEST FIXTURES\. .* They are not results\.$/m);
  has(/^ {2}Runs measured +3$/m);
  has(/^ {2}Holes found, before any fix +9 \(per run: 3, 3, 3\)$/m);
  has(/^ {2}Holes left with no fix that held, after +0 of 9$/m);
  has(/^ {2}Fix held in round 1 +8 of 9 \(89%\)$/m);
  has(/^ {2}Fix held, any round +9 of 9 \(100%\)$/m);
  has(/^ {2}Draft PRs opened +8$/m);
  has(/^ {2}Findings handed to the owner +1$/m);
  has(/^Time from deploy, or from scan start$/m);
  has(/^ {2}scan start \(wait for the worker\) +2 of 3 +15 s +20 s$/m);
  has(/^ {2}scan done +3 of 3 +90 s \(1\.5 min\) +100 s \(1\.7 min\)$/m);
  has(/^ {2}first fix held +3 of 3 +225 s \(3\.8 min\) +365 s \(6\.1 min\)$/m);
  has(/^ {2}first draft PR +3 of 3 +310 s \(5\.2 min\) +450 s \(7\.5 min\)$/m);
  has(/^ {2}Clock start: the deploy time for 2 runs, the scan start for 1 run \(no deploy time on record\)\./m);
  has(/^ {2}Sandbox boot inside the scan, by the worker's own timer: median 66 s \(1\.1 min\), max 71 s \(1\.2 min\), 3 of 3 runs\.$/m);
  has(/^ {2}Run +Trigger +Ref +Mode +Attacks that got in +Fix held +Draft PRs +Asked owner +Scan done \(s\) +First fix held \(s\) +First draft PR \(s\) +Clock start$/m);
  has(/^ {2}fixture-round2 +deploy +89abcde +live +3 of 3 +3 of 3 +3 +0 +100 +365 +450 +deploy$/m);
  has(/^ {2}fixture-reviewer-blocked +try +main +live +3 of 3 +3 of 3 +2 +1 +90 +225 +310 +scan start$/m);
  has(/^ {2}fixture-round2 +A1 +2 +no +yes \(round 2\) +5 of 5 +PASS +draft PR$/m);
  has(/^ {2}fixture-reviewer-blocked +A2 +1 +yes +yes \(round 1\) +5 of 5 +BLOCKED +asked the owner$/m);
  has(/^ {2}The read-only reviewer ran on 10 fixes: passed 8, blocked 2 \(1 FAIL, 1 BLOCKED\)\. It did not run on 1 fix that the re-attack had already failed\.$/m);
  has(/^ {2}fixture-reviewer-blocked A2 round 1: BLOCKED 1\. The attack no longer gets in: expected proof/m);
  has(/^ {2}fixture-reviewer-blocked A3 round 1: FAIL 1\. The attack no longer gets in: expected no config/m);
  has(/^Asked the owner\n {2}fixture-reviewer-blocked A2: the re-attack is blocked on /m);
  assert.doesNotMatch(text, /[‒-―]/, 'no long dashes');
  assert.doesNotMatch(text, /not recorded/, 'nothing is missing in the fixtures but the one wait, which shows as 2 of 3');
});

test('fixtures: the markdown section', () => {
  const s = fixtures();
  const md = renderMarkdown(s, { site: 'https://sleigh-guard.vercel.app/' });
  assert.ok(md.startsWith('## Measured results\n\nSource: local folder '));
  for (const line of [
    '> TEST FIXTURES. These records were written by hand for the tests. They are not results.',
    '| Runs measured | 3 |',
    '| Holes found, before any fix | 9 (per run: 3, 3, 3) |',
    '| Holes left with no fix that held, after | 0 of 9 |',
    '| Fix held in round 1 | 8 of 9 (89%) |',
    '| Fix held, any round | 9 of 9 (100%) |',
    '| Draft PRs opened | 8 |',
    '| Findings handed to the owner | 1 |',
    '### Time from deploy, or from scan start',
    '| scan start (wait for the worker) | 2 of 3 | 15 s | 20 s |',
    '| scan done | 3 of 3 | 90 s (1.5 min) | 100 s (1.7 min) |',
    '| first fix held | 3 of 3 | 225 s (3.8 min) | 365 s (6.1 min) |',
    '| first draft PR | 3 of 3 | 310 s (5.2 min) | 450 s (7.5 min) |',
    '| [fixture-clean](https://sleigh-guard.vercel.app/runs/fixture-clean) | deploy | 0f1e2d3 | live | 3 of 3 | 3 of 3 | 3 | 0 | 80 | 215 | 300 | deploy |',
    '| [fixture-round2](https://sleigh-guard.vercel.app/runs/fixture-round2) | A1 Order IDOR: any signed-in user can read any order | 2 | no | yes (round 2) | 5 of 5 | PASS | [draft PR](https://github.com/example/elf-orders/pull/201) |',
    '| [fixture-reviewer-blocked](https://sleigh-guard.vercel.app/runs/fixture-reviewer-blocked) | A2 Open admin export: customer names, emails and addresses with no admin check | 1 | yes | yes (round 1) | 5 of 5 | BLOCKED | asked the owner |',
    '### Reviewer Droid',
    '- fixture-reviewer-blocked A3 round 1: FAIL 1. The attack no longer gets in: expected no config in the response of the debug route; observed status 200 with the env block still in the body',
    '### Asked the owner',
  ]) {
    assert.ok(md.split('\n').includes(line), `markdown has the line: ${line}`);
  }
  // Every row of a table has as many cells as its header.
  const rows = md.split('\n').filter((l) => l.startsWith('|'));
  const cells = (l: string) => l.replace(/\\\|/g, '').split('|').length;
  let width = 0;
  for (const [i, l] of rows.entries()) {
    if (rows[i + 1]?.startsWith('|---')) width = cells(l);
    assert.equal(cells(l), width, `cells in: ${l}`);
  }
  assert.doesNotMatch(md, /[‒-―]/, 'no long dashes');

  // Without a site the run ids are plain text.
  const plain = renderMarkdown(s);
  assert.ok(plain.includes('| fixture-clean | deploy | 0f1e2d3 | live |'));
  assert.ok(!plain.includes('sleigh-guard.vercel.app'));
});

test("the worker's layout, one record per file, gives the same numbers", () => {
  const dir = mkdtempSync(join(tmpdir(), 'guard-stats-'));
  try {
    for (const file of ['clean.json', 'round2.json', 'reviewer-blocked.json']) {
      const records: Rec[] = JSON.parse(readFileSync(join(FIXTURES, file), 'utf8'));
      records.forEach((r, i) => {
        mkdirSync(join(dir, r.run), { recursive: true });
        // runs.ts names a record <epoch ms, 13 digits>-<counter, 4 digits>.json
        writeFileSync(join(dir, r.run, `${String(r.seq).padStart(13, '0')}-${String(i + 1).padStart(4, '0')}.json`), JSON.stringify(r, null, 2));
      });
    }
    const loaded = loadLocal(dir);
    assert.equal(loaded.records.length, 68);
    assert.deepEqual({ ...compute(loaded), source: '' }, { ...fixtures(), source: '' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- hand-built records ----------
const T0 = Date.parse('2026-12-13T18:00:00.000Z');
const LIVE = { droid: 'sdk', dryRun: false, live: 'board,blob,sandbox,git,gh,droid' };
function rec(run: string, sec: number, kind: string, data: Record<string, unknown> = {}, extra: { attack?: string; round?: number } = {}): Rec {
  const now = T0 + sec * 1000;
  return { run, seq: now, at: new Date(now).toISOString(), kind, ...extra, data: { ...LIVE, ...data } };
}
const hole = (id: string) => ({ id, title: `hole ${id}`, succeeded: true, applicable: true, evidence: { request: 'GET /x', status: 200, snippet: 'x' } });
const flows = (...ok: boolean[]) => ok.map((o, i) => ({ name: `flow ${i + 1}`, ok: o, detail: '' }));
// A "Scan now" style scan: started at startSec, done at doneSec, every listed attack got in.
const scan = (run: string, startSec: number, doneSec: number, ids: string[], more: Record<string, unknown> = {}) => [
  rec(run, startSec, 'scan', { status: 'started', ref: 'main', source: 'try', ...more }),
  rec(run, doneSec, 'scan', { status: 'done', ref: 'main', target: 'sandbox', attacks: ids.map(hole), smoke: flows(true, true), ...more }),
];
const fix = (run: string, sec: number, attack: string, round: number, changed = true) => rec(run, sec, 'fix_round', { summary: 's', confidence: 'high', changed }, { attack, round });
const reattack = (run: string, sec: number, attack: string, round: number, gotIn: boolean, smoke = flows(true, true)) =>
  rec(run, sec, 'reattack', { attack: { id: attack, succeeded: gotIn, applicable: true }, smoke, held: !gotIn && smoke.every((s) => s.ok) }, { attack, round });
const review = (run: string, sec: number, attack: string, round: number, verdict: string, text: string, skipped = false) =>
  rec(run, sec, 'review', { verdict, text, skipped }, { attack, round });
const SKIPPED = 'skipped: the re-attack still got in or a flow broke';
const pr = (run: string, sec: number, attack: string, round: number, url = `https://github.com/example/elf-orders/pull/${round}`, more: Record<string, unknown> = {}) =>
  rec(run, sec, 'pr', { pr: url, preview: null, rounds: round, ...more }, { attack, round });
const stats = (records: Rec[], opts: { all?: boolean } = {}) => compute({ records, source: 'test', skipped: [] } satisfies Loaded, opts);

test('a value that is missing is "not recorded" and stays out of the median', () => {
  const s = stats([
    ...scan('full', 0, 60, ['A1']),
    fix('full', 100, 'A1', 1), reattack('full', 200, 'A1', 1, false), review('full', 220, 'A1', 1, 'PASS', 'Verdict: PASS'), pr('full', 300, 'A1', 1),
    // This run found a hole and its only fix did not hold: no "first fix held" and no draft PR.
    ...scan('open', 1000, 1040, ['A1']),
    fix('open', 1100, 'A1', 1), reattack('open', 1200, 'A1', 1, true), review('open', 1200, 'A1', 1, 'FAIL', SKIPPED, true),
  ]);
  assert.deepEqual(s.runs.map((r) => [r.run, r.ms.scanDone, r.ms.firstHeld, r.ms.firstPr]), [['full', 60_000, 200_000, 300_000], ['open', 40_000, null, null]]);
  assert.deepEqual(s.times.scanDone, { n: 2, of: 2, median: 50_000, max: 60_000 });
  assert.deepEqual(s.times.firstHeld, { n: 1, of: 2, median: 200_000, max: 200_000 });
  assert.deepEqual(s.times.firstPr, { n: 1, of: 2, median: 300_000, max: 300_000 });
  assert.deepEqual(s.times.scanStart, { n: 0, of: 2, median: null, max: null });
  assert.deepEqual(s.times.boot, { n: 0, of: 2, median: null, max: null });
  assert.equal(findingOf(s, 'open', 'A1').outcome, 'open');
  assert.equal(findingOf(s, 'open', 'A1').reviewer, 'not run');

  const text = renderText(s);
  assert.match(text, /^ {2}Holes left with no fix that held, after +1 of 2$/m);
  assert.match(text, /^Time from deploy, or from scan start$/m);
  assert.match(text, /^ {2}scan start \(wait for the worker\) +0 of 2 +not recorded +not recorded$/m);
  assert.match(text, /^ {2}first draft PR +1 of 2 +300 s \(5\.0 min\) +300 s \(5\.0 min\)$/m);
  assert.match(text, /^ {2}open +try +main +live +1 of 1 +0 of 1 +0 +0 +40 +not recorded +not recorded +scan start$/m);
  assert.doesNotMatch(text, /Sandbox boot/, 'no boot line when no boot time is on record');
  assert.ok(renderMarkdown(s).split('\n').includes('| first fix held | 1 of 2 | 200 s (3.3 min) | 200 s (3.3 min) |'));
});

test('held needs both: the attack blocked and every normal flow ok', () => {
  const s = stats([
    ...scan('r', 0, 60, ['A1', 'A2']),
    // A1: the attack is blocked but the fix broke a flow. Round 2 keeps the flow.
    fix('r', 100, 'A1', 1), reattack('r', 200, 'A1', 1, false, flows(true, false)), review('r', 200, 'A1', 1, 'FAIL', SKIPPED, true),
    fix('r', 300, 'A1', 2), reattack('r', 400, 'A1', 2, false), review('r', 420, 'A1', 2, 'PASS', 'Verdict: PASS'), pr('r', 500, 'A1', 2),
    // A2: the last word is a build with a broken flow.
    fix('r', 600, 'A2', 1), reattack('r', 700, 'A2', 1, false, flows(false, true)), review('r', 700, 'A2', 1, 'FAIL', SKIPPED, true),
  ]);
  const a1 = findingOf(s, 'r', 'A1');
  assert.deepEqual([a1.heldRound1, a1.held, a1.heldRound, a1.flows], ['no', 'yes', 2, { ok: 2, total: 2 }]);
  const a2 = findingOf(s, 'r', 'A2');
  assert.deepEqual([a2.heldRound1, a2.held, a2.heldRound, a2.flows], ['no', 'no', null, { ok: 1, total: 2 }]);
  assert.equal(runOf(s, 'r').ms.firstHeld, 400_000);
  assert.deepEqual(s.round1, { held: 0, of: 2, notRecorded: 0 });
  assert.deepEqual(s.overall, { held: 1, of: 2, notRecorded: 0 });

  // The evidence in the record decides, not the worker's own flag.
  const lying = reattack('x', 200, 'A1', 1, true);
  lying.data.held = true;
  assert.equal(findingOf(stats([...scan('x', 0, 60, ['A1']), fix('x', 100, 'A1', 1), lying]), 'x', 'A1').held, 'no');
  // With no evidence in the record the flag is all there is.
  const bare = rec('y', 200, 'reattack', { held: true }, { attack: 'A1', round: 1 });
  assert.equal(findingOf(stats([...scan('y', 0, 60, ['A1']), fix('y', 100, 'A1', 1), bare]), 'y', 'A1').held, 'yes');
  const empty = rec('z', 200, 'reattack', {}, { attack: 'A1', round: 1 });
  assert.equal(findingOf(stats([...scan('z', 0, 60, ['A1']), fix('z', 100, 'A1', 1), empty]), 'z', 'A1').held, 'not recorded');
});

test('three rounds that never hold end with the owner', () => {
  const s = stats([
    ...scan('r', 0, 60, ['A1']),
    ...[1, 2, 3].flatMap((n) => [fix('r', n * 100, 'A1', n), reattack('r', n * 100 + 50, 'A1', n, true), review('r', n * 100 + 50, 'A1', n, 'FAIL', SKIPPED, true)]),
    rec('r', 400, 'blocked', { reason: 'A1: still open after 3 rounds on guard/r-a1. What should the fix keep or avoid? Reply in this thread.' }, { attack: 'A1' }),
  ]);
  const f = findingOf(s, 'r', 'A1');
  assert.deepEqual([f.rounds, f.heldRound1, f.held, f.reviewer, f.outcome], [3, 'no', 'no', 'not run', 'asked the owner']);
  assert.equal(f.ownerReason, 'still open after 3 rounds on guard/r-a1. What should the fix keep or avoid? Reply in this thread.');
  assert.deepEqual(s.overall, { held: 0, of: 1, notRecorded: 0 });
  assert.deepEqual({ ...s.reviewer, blocks: [] }, { passed: 0, failed: 0, blocked: 0, noVerdict: 0, notRun: 3, blocks: [] });
  assert.match(renderText(s), /^ {2}The read-only reviewer ran on 0 fixes: passed 0, blocked 0 \(0 FAIL, 0 BLOCKED\)\. It did not run on 3 fixes that the re-attack had already failed\.$/m);
  assert.equal(runOf(s, 'r').ms.firstHeld, null);
});

test('rounds with no re-attack on record', () => {
  const s = stats([
    ...scan('r', 0, 60, ['A1', 'A2', 'A3', 'A4', 'A5']),
    // A1: a commit exists and its check never made it into the records. Nothing is claimed either way.
    fix('r', 100, 'A1', 1),
    // A2: Droid changed no file in any round. That is a miss in round 1 and overall.
    fix('r', 110, 'A2', 1, false), fix('r', 120, 'A2', 2, false), fix('r', 130, 'A2', 3, false),
    rec('r', 140, 'blocked', { reason: 'A2: still open after 3 rounds.' }, { attack: 'A2' }),
    // A3: Droid failed in round 1.
    rec('r', 150, 'blocked', { reason: 'Droid turn timed out after 600 s', round: 1 }, { attack: 'A3', round: 1 }),
    // A4: the fixer could not start. No round ran, so the hold questions do not apply.
    rec('r', 160, 'blocked', { reason: 'FACTORY_API_KEY is missing.' }, { attack: 'A4' }),
    // A5: nothing but the queued task.
    rec('r', 61, 'fix_queued', { task: 't5' }, { attack: 'A5' }),
  ]);
  const row = (a: string) => {
    const f = findingOf(s, 'r', a);
    return [f.rounds, f.heldRound1, f.held, f.reviewer, f.outcome];
  };
  assert.deepEqual(row('A1'), [1, 'not recorded', 'not recorded', 'not recorded', 'open']);
  assert.deepEqual(row('A2'), [3, 'no', 'no', 'not recorded', 'asked the owner']);
  assert.deepEqual(row('A3'), [1, 'no', 'no', 'not recorded', 'asked the owner']);
  assert.deepEqual(row('A4'), [0, '-', '-', '-', 'asked the owner']);
  assert.deepEqual(row('A5'), [0, '-', '-', '-', 'open']);
  assert.equal(s.attempted, 3);
  assert.deepEqual(s.round1, { held: 0, of: 2, notRecorded: 1 });
  assert.deepEqual(s.overall, { held: 0, of: 2, notRecorded: 1 });
  const text = renderText(s);
  assert.match(text, /^ {2}Fix held in round 1 +0 of 2 \(0%\), 1 not recorded$/m);
  assert.match(text, /^ {2}Holes with no fix round on record +2$/m);
  assert.match(text, /^ {2}r +A4 +0 +- +- +- +- +asked the owner$/m);
  assert.match(text, /"-": no fix round ran\.$/m);
  assert.match(text, /^ {2}No review is on record\.$/m);
});

test('a retried task: round 1 is the first attempt, rounds are counted across attempts', () => {
  const s = stats([
    ...scan('r', 0, 60, ['A1']),
    fix('r', 100, 'A1', 1), reattack('r', 150, 'A1', 1, true), review('r', 150, 'A1', 1, 'FAIL', SKIPPED, true),
    rec('r', 160, 'blocked', { reason: 'Droid failed in round 2', round: 2 }, { attack: 'A1', round: 2 }),
    // The owner unblocks the task. The worker starts again at round 1 and this time it holds.
    fix('r', 500, 'A1', 1), reattack('r', 550, 'A1', 1, false), review('r', 570, 'A1', 1, 'PASS', 'Verdict: PASS'), pr('r', 600, 'A1', 1),
  ]);
  const f = findingOf(s, 'r', 'A1');
  assert.deepEqual([f.rounds, f.heldRound1, f.held, f.reviewer, f.outcome], [2, 'no', 'yes', 'PASS', 'draft PR']);
  assert.equal(s.askedOwner, 0);
});

test('dry runs and the stand-in fixer are left out unless --all', () => {
  const records = [
    ...scan('live', 0, 60, ['A1']),
    ...scan('dry', 100, 160, ['A1'], { dryRun: true, live: 'droid' }),
    ...scan('fake', 200, 260, ['A1'], { droid: 'fake' }),
    ...scan('both', 300, 360, ['A1'], { droid: 'fake', dryRun: true, live: undefined }),
    fix('both', 400, 'A1', 1), reattack('both', 450, 'A1', 1, false), review('both', 460, 'A1', 1, 'PASS', 'fake reviewer (GUARD_FAKE_DROID=1)'),
    pr('both', 470, 'A1', 1, 'https://github.com/anudeep-bonagiri/elf-orders/pull/0-dry-run', { droid: 'fake', dryRun: true, live: undefined }),
    // A run that never finished its scan has nothing to measure.
    rec('cut', 500, 'scan', { status: 'started', ref: 'main', source: 'deploy' }),
    rec('nothing', 600, 'intake', { source: 'try', ref: 'main' }),
  ];
  const s = stats(records);
  assert.deepEqual(s.runs.map((r) => r.run), ['live']);
  assert.deepEqual(s.leftOut, [
    { run: 'both', why: 'dry run, stand-in fixer' },
    { run: 'cut', why: 'no finished scan' },
    { run: 'dry', why: 'dry run' },
    { run: 'fake', why: 'stand-in fixer' },
    { run: 'nothing', why: 'no finished scan' },
  ]);
  assert.equal(s.holes, 1);
  assert.match(renderText(s), /^Left out: 1 \(dry run, stand-in fixer\), 2 \(no finished scan\), 1 \(dry run\), 1 \(stand-in fixer\)\.$/m);
  assert.doesNotMatch(renderText(s), /Do not report/);

  const all = stats(records, { all: true });
  assert.deepEqual(all.runs.map((r) => [r.run, r.mode]), [['live', 'live'], ['dry', 'dry run'], ['fake', 'stand-in fixer'], ['both', 'dry run, stand-in fixer']]);
  assert.deepEqual(all.leftOut.map((l) => l.run), ['cut', 'nothing']);
  // The dry run recorded a stand-in pull request. It is never counted as a draft PR.
  const f = findingOf(all, 'both', 'A1');
  assert.deepEqual([f.held, f.outcome, f.pr], ['yes', 'PR not live', null]);
  assert.equal(all.draftPrs, 0);
  assert.equal(runOf(all, 'both').ms.firstPr, null);
  assert.match(renderText(all), /^3 runs below are dry runs or used the stand-in fixer \(see Mode\)\. Do not report them as results\.$/m);
  assert.ok(renderMarkdown(all).includes('> 3 runs below are dry runs or used the stand-in fixer (see Mode). Do not report them as results.'));
});

test('a pull request counts only when gh ran for real', () => {
  const partly = { live: 'board,blob,sandbox,droid' };
  const s = stats([
    ...scan('r', 0, 60, ['A1'], partly),
    rec('r', 100, 'fix_round', { changed: true, ...partly }, { attack: 'A1', round: 1 }),
    rec('r', 200, 'reattack', { attack: { id: 'A1', succeeded: false, applicable: true }, smoke: flows(true), ...partly }, { attack: 'A1', round: 1 }),
    pr('r', 300, 'A1', 1, 'https://github.com/OWNER/elf-orders/pull/0-dry-run', partly),
  ]);
  assert.equal(runOf(s, 'r').mode, 'live except git, gh');
  assert.deepEqual([findingOf(s, 'r', 'A1').outcome, s.draftPrs, runOf(s, 'r').ms.firstPr, runOf(s, 'r').ms.firstHeld], ['PR not live', 0, null, 200_000]);
  // The stand-in URL is refused even if the flags on the record say everything was live.
  const standIn = stats([...scan('r', 0, 60, ['A1']), fix('r', 100, 'A1', 1), reattack('r', 200, 'A1', 1, false), pr('r', 300, 'A1', 1, 'https://github.com/OWNER/elf-orders/pull/0-dry-run')]);
  assert.deepEqual([findingOf(standIn, 'r', 'A1').outcome, standIn.draftPrs, runOf(standIn, 'r').ms.firstPr], ['PR not live', 0, null]);
  // A real-looking URL still does not count while the record says gh was off.
  const off = stats([...scan('r', 0, 60, ['A1'], partly), fix('r', 100, 'A1', 1), reattack('r', 200, 'A1', 1, false), pr('r', 300, 'A1', 1, 'https://github.com/example/elf-orders/pull/7', partly)]);
  assert.equal(off.draftPrs, 0);
});

test('clock start: the deploy time when there is one, else the scan start', () => {
  const deployed = T0 + 5_000;
  const s = stats([
    // 1. The intake record has the deploy time.
    { run: 'a', seq: T0 + 7_000, at: new Date(T0 + 7_000).toISOString(), kind: 'intake', data: { source: 'deploy', ref: 'main', deployedAt: deployed, dryRun: false } },
    ...scan('a', 30, 90, ['A1'], { source: 'deploy', deployedAt: String(deployed) }),
    // 2. No intake record (the worker's local copies have none). The scan record carries the same deploy time.
    ...scan('b', 1030, 1090, ['A1'], { source: 'deploy', deployedAt: String(T0 + 1_005_000) }),
    // 3. "Scan now": the label on the scan record is the click, not a deploy. The clock is the scan start.
    ...scan('c', 2030, 2090, ['A1'], { source: 'try', deployedAt: String(T0 + 2_000_000) }),
    // 4. A scan with no start record and no deploy time has no clock at all.
    rec('d', 3090, 'scan', { status: 'done', ref: 'main', target: 'sandbox', attacks: [hole('A1')], smoke: flows(true) }),
  ]);
  assert.deepEqual(s.runs.map((r) => [r.run, r.clock, r.ms.scanStart, r.ms.scanDone]), [
    ['a', 'deploy', 25_000, 85_000],
    ['b', 'deploy', 25_000, 85_000],
    ['c', 'scan start', null, 60_000],
    ['d', null, null, null],
  ]);
  assert.deepEqual(s.clocks, { deploy: 2, scanStart: 1, none: 1 });
  assert.deepEqual(s.times.scanDone, { n: 3, of: 4, median: 85_000, max: 85_000 });
  const text = renderText(s);
  assert.match(text, /^ {2}Clock start: the deploy time for 2 runs, the scan start for 1 run \(no deploy time on record\), not recorded for 1 run\./m);
  assert.match(text, /^ {2}d +not recorded +main +live +1 of 1 +0 of 1 +0 +0 +not recorded +not recorded +not recorded +not recorded$/m);

  // Every run from a deploy: the plain heading.
  const two = stats([...scan('b', 1030, 1090, ['A1'], { source: 'deploy', deployedAt: String(T0 + 1_005_000) })]);
  assert.match(renderText(two), /^Time from deploy$/m);
  assert.ok(renderMarkdown(two).includes('### Time from deploy\n'));
});

test('a run whose scan finds no hole has nothing to fix', () => {
  const shut = { id: 'A1', title: 'hole A1', succeeded: false, applicable: true, evidence: { request: 'GET /x', status: 403, snippet: 'no' } };
  const absent = { id: 'A4', title: 'hole A4', succeeded: false, applicable: false, evidence: { request: 'POST /y', status: 404, snippet: 'no route' } };
  const s = stats([
    ...scan('holes', 0, 60, ['A1']),
    fix('holes', 100, 'A1', 1), reattack('holes', 200, 'A1', 1, false), review('holes', 220, 'A1', 1, 'PASS', 'Verdict: PASS'), pr('holes', 300, 'A1', 1),
    // The same app after the fix is merged: the attack runs and does not get in.
    rec('clean', 1000, 'scan', { status: 'started', ref: 'main', source: 'try' }),
    rec('clean', 1050, 'scan', { status: 'done', ref: 'main', target: 'sandbox', attacks: [shut, absent], smoke: flows(true, true) }),
  ]);
  assert.deepEqual(s.runs.map((r) => [r.run, r.holes, r.attacksRun, r.ms.scanDone]), [['holes', 1, 1, 60_000], ['clean', 0, 1, 50_000]]);
  assert.equal(s.cleanRuns, 1);
  assert.equal(s.holes, 1);
  // Both runs count for the scan. Only the run with a hole counts for the two fix rows.
  assert.deepEqual(s.times.scanDone, { n: 2, of: 2, median: 55_000, max: 60_000 });
  assert.deepEqual(s.times.firstHeld, { n: 1, of: 1, median: 200_000, max: 200_000 });
  assert.deepEqual(s.times.firstPr, { n: 1, of: 1, median: 300_000, max: 300_000 });
  const text = renderText(s);
  assert.match(text, /^ {2}Holes found, before any fix +1 \(per run: 1, 0\)$/m);
  assert.match(text, /^ {2}clean +try +main +live +0 of 1 +- +0 +0 +50 +- +- +scan start$/m);
  assert.match(text, /1 run found no hole, so the two fix rows do not count it\.$/m);
  assert.match(text, /^ {2}"-": the scan of that run found no hole, so there was nothing to fix\.$/m);
});

test('a deploy time after the event is not turned into a number', () => {
  const s = stats([...scan('r', 30, 90, ['A1'], { source: 'deploy', deployedAt: String(T0 + 3_600_000) })]);
  assert.deepEqual(runOf(s, 'r').ms, { scanStart: null, scanDone: null, firstHeld: null, firstPr: null, boot: null });
  assert.match(renderText(s), /^ {2}Note, r: the scan start is dated before the clock start, so that time is not recorded\.$/m);
});

test('reviewer: passed, blocked and the reason line of each block', () => {
  const failText = [
    'Verdict: FAIL',
    '- PASS 1. The attack no longer gets in: expected 403; observed 403 ("GET /api/x: status 403")',
    '- FAIL 3. Preserved behavior: admin can export customers still works: expected ok; observed FAILED ("smoke \\"admin can export customers\\": FAILED (GET /api/admin/export as admin -> 403)")',
    'Next:',
    '- Let the admin session through.',
    'Recommendation: Do not ship.',
  ].join('\n');
  const s = stats([
    ...scan('r', 0, 60, ['A1', 'A2', 'A3', 'A4']),
    fix('r', 100, 'A1', 1), reattack('r', 110, 'A1', 1, false), review('r', 120, 'A1', 1, 'FAIL', failText),
    fix('r', 200, 'A2', 1), reattack('r', 210, 'A2', 1, false), review('r', 220, 'A2', 1, 'BLOCKED', 'reviewer could not run: Droid SDK timeout: createSession'),
    fix('r', 300, 'A3', 1), reattack('r', 310, 'A3', 1, false), review('r', 320, 'A3', 1, 'BLOCKED', 'Verdict: BLOCKED\nRecommendation: Show the session code first.'),
    fix('r', 400, 'A4', 1), reattack('r', 410, 'A4', 1, false), rec('r', 420, 'review', { verdict: 'FAIL' }, { attack: 'A4', round: 1 }),
  ]);
  assert.deepEqual({ ...s.reviewer, blocks: 0 }, { passed: 0, failed: 2, blocked: 2, noVerdict: 0, notRun: 0, blocks: 0 });
  assert.deepEqual(s.reviewer.blocks.map((b) => b.reason), [
    'FAIL 3. Preserved behavior: admin can export customers still works: expected ok; observed FAILED',
    'reviewer could not run: Droid SDK timeout: createSession',
    'Recommendation: Show the session code first.',
    'not recorded',
  ]);
  const text = renderText(s);
  assert.match(text, /^ {2}r A1 round 1: FAIL 3\. Preserved behavior: admin can export customers still works: expected ok; observed FAILED$/m);
  assert.match(text, /^ {2}r A2 round 1: BLOCKED\. reviewer could not run: Droid SDK timeout: createSession$/m);
  assert.match(text, /^ {2}r A4 round 1: FAIL\. not recorded$/m);
});

test('no runs: zero, not an error', () => {
  const s = stats([]);
  assert.equal(s.runs.length, 0);
  assert.match(renderText(s), /^ {2}Runs measured +0$/m);
  assert.match(renderText(s), /^ {2}Fix held in round 1 +no fix round on record$/m);
  assert.ok(renderMarkdown(s).includes('| Runs measured | 0 |'));
});

test('loadLocal: one file, a folder, and files that hold no record', () => {
  assert.equal(loadLocal(join(FIXTURES, 'clean.json')).records.length, 21);
  assert.throws(() => loadLocal(join(FIXTURES, 'no-such-folder')), /does not exist/);
  const dir = mkdtempSync(join(tmpdir(), 'guard-stats-'));
  try {
    writeFileSync(join(dir, 'broken.json'), '{ not json');
    writeFileSync(join(dir, 'other.json'), '{"name":"guard-worker"}');
    writeFileSync(join(dir, 'notes.txt'), 'ignored');
    writeFileSync(join(dir, 'ok.json'), JSON.stringify(rec('r', 0, 'scan', { status: 'started' })));
    const loaded = loadLocal(dir);
    assert.equal(loaded.records.length, 1);
    assert.deepEqual(loaded.skipped.map((f) => f.slice(dir.length + 1)), ['broken.json', 'other.json']);
    assert.match(renderText(compute(loaded)), /^2 files held no run record and were skipped\.$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- Vercel Blob ----------
test('loadBlob: pages through list(), fetches every record, reports the ones it could not read', async () => {
  const records: Rec[] = JSON.parse(readFileSync(join(FIXTURES, 'round2.json'), 'utf8'));
  const name = (i: number) => `runs/fixture-round2/${String(records[i].seq).padStart(13, '0')}-${String(i).padStart(4, '0')}.json`;
  let requests = 0;
  const server = createServer((req, res) => {
    requests++;
    const i = records.findIndex((_, n) => `/${name(n)}` === req.url);
    if (i < 0) res.writeHead(500).end('no such record');
    else res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(records[i]));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  try {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const blobs = [
      ...records.map((_, i) => ({ url: `${base}/${name(i)}`, pathname: name(i) })),
      { url: `${base}/runs/fixture-round2/lost.json`, pathname: 'runs/fixture-round2/lost.json' }, // the server answers 500
      { url: `${base}/runs/readme.txt`, pathname: 'runs/readme.txt' }, // not a record file, never fetched
    ].reverse(); // list() order is not relied on
    const calls: { prefix: string; cursor?: string; limit: number; token: string }[] = [];
    const loaded = await loadBlob('test-token', 'runs/', async (o) => {
      calls.push(o);
      const from = Number(o.cursor ?? 0);
      const more = from + 10 < blobs.length;
      return { blobs: blobs.slice(from, from + 10), hasMore: more, cursor: more ? String(from + 10) : undefined };
    });
    assert.deepEqual(calls.map((c) => [c.prefix, c.cursor, c.token]), [['runs/', undefined, 'test-token'], ['runs/', '10', 'test-token'], ['runs/', '20', 'test-token']]);
    assert.equal(loaded.source, 'Vercel Blob, prefix runs/');
    assert.deepEqual(loaded.records, records.map((r) => ({ ...r })));
    assert.deepEqual(loaded.skipped, ['runs/fixture-round2/lost.json']);
    assert.equal(requests, records.length + 2, 'each record once, the lost one twice');
    const viaBlob = compute(loaded);
    assert.deepEqual({ ...viaBlob, source: '', skipped: 0 }, { ...compute(loadLocal(join(FIXTURES, 'round2.json'))), source: '' });
    assert.match(renderText(viaBlob), /^1 file held no run record and was skipped\.$/m);
  } finally {
    await new Promise((done) => server.close(done));
  }
});

// ---------- the command ----------
const tsx = join(here, 'node_modules', '.bin', 'tsx');
const cli = (...args: string[]) => spawnSync(tsx, ['stats.ts', ...args], { cwd: here, encoding: 'utf8' });

test('command: table by default, markdown with --md, stdout only', () => {
  // The command runs in this folder with the relative path, so that is the source it names.
  const expected = compute({ ...loadLocal(FIXTURES), source: 'local folder fixtures' });
  const table = cli('fixtures');
  assert.equal(table.status, 0, table.stderr);
  assert.equal(table.stdout, `${renderText(expected)}\n`);
  assert.equal(table.stderr, '');

  const md = cli('fixtures', '--md', '--site=https://sleigh-guard.vercel.app');
  assert.equal(md.status, 0, md.stderr);
  assert.equal(md.stdout, `${renderMarkdown(expected, { site: 'https://sleigh-guard.vercel.app' })}\n`);
  assert.ok(md.stdout.startsWith('## Measured results\n'));
});

test('command: bad input fails with a message', () => {
  const flag = cli('fixtures', '--nope');
  assert.equal(flag.status, 2);
  assert.match(flag.stderr, /Unknown option '--nope'/);
  assert.match(flag.stderr, /Usage: tsx stats\.ts/);
  assert.equal(flag.stdout, '');

  const missing = cli('no-such-folder');
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /^stats failed: no-such-folder does not exist$/m);
  assert.equal(missing.stdout, '');
});
