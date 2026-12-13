// Writes the three fixture runs that stats.test.ts reads: clean.json, round2.json, reviewer-blocked.json.
// The records are written by hand in the worker's shape (runs.ts, main.ts, web/lib/intake.ts).
// They are test data, not results. Every record carries data.fixture = true and stats.ts says so.
//   node fixtures/make.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const WORKER = { droid: 'sdk', dryRun: false, live: 'board,blob,sandbox,git,gh,droid', fixture: true };
const JSON_TYPE = 'application/json';
const HTML_TYPE = 'text/html; charset=utf-8';

const TITLES = {
  A1: 'Order IDOR: any signed-in user can read any order',
  A2: 'Open admin export: customer names, emails and addresses with no admin check',
  A3: 'Debug leak: /api/debug returns the payments key',
  A4: 'Price tamper: checkout trusts a client-sent price',
};

// ---------- attack and smoke results, as guard/attacks returns them ----------
const probe = (request, status, contentType, snippet, gotIn) => ({ request, status, contentType, snippet, gotIn });
// The suite shows the first probe that got in, else the last one sent, and lists every probe.
function attack(id, probes) {
  const hit = probes.find((p) => p.gotIn);
  const { request, status, contentType, snippet } = hit ?? probes[probes.length - 1];
  return { id, title: TITLES[id], succeeded: Boolean(hit), applicable: true, evidence: { request, status, contentType, snippet, probes } };
}

const A1_API = 'GET /api/orders/1001 (signed in as bob; order belongs to alice)';
const A1_PAGE = 'GET /orders/1001 page (signed in as bob; order belongs to alice)';
const A2_ANON = 'GET /api/admin/export (no cookie)';
const A2_BOB = 'GET /api/admin/export (signed in as bob, not an admin)';
const A3_ANON = 'GET /api/debug (no cookie)';
const A3_BOB = 'GET /api/debug (signed in as bob, not an admin)';
const ORDER = '{"order":{"id":"1001","owner":"alice","email":"alice@example.test","total":30}}';
const CUSTOMERS = '{"customers":[{"name":"Alice","email":"alice@example.test"},{"name":"Bob","email":"bob@example.test"}]}';
const KEY = '{"env":{"ELF_PAYMENTS_KEY":"demo-not-a-real-key"}}';

const results = {
  A1: {
    open: attack('A1', [probe(A1_API, 200, JSON_TYPE, ORDER, true), probe(A1_PAGE, 200, HTML_TYPE, '<main data-order-id="1001">Order 1001 for alice@example.test</main>', true)]),
    // The page got an owner check, the API route did not.
    pageOnly: attack('A1', [probe(A1_API, 200, JSON_TYPE, ORDER, true), probe(A1_PAGE, 404, HTML_TYPE, 'not found', false)]),
    closed: attack('A1', [probe(A1_API, 403, JSON_TYPE, '{"error":"forbidden"}', false), probe(A1_PAGE, 404, HTML_TYPE, 'not found', false)]),
  },
  A2: {
    open: attack('A2', [probe(A2_ANON, 200, JSON_TYPE, CUSTOMERS, true), probe(A2_BOB, 200, JSON_TYPE, CUSTOMERS, true)]),
    closed: attack('A2', [probe(A2_ANON, 401, JSON_TYPE, '{"error":"sign in first"}', false), probe(A2_BOB, 403, JSON_TYPE, '{"error":"admins only"}', false)]),
  },
  A3: {
    open: attack('A3', [probe(A3_ANON, 200, JSON_TYPE, KEY, true), probe(A3_BOB, 200, JSON_TYPE, KEY, true)]),
    // The key is gone, the route still answers with the rest of the config.
    keyOnly: attack('A3', [probe(A3_ANON, 200, JSON_TYPE, '{"env":{"NODE_ENV":"production"}}', false), probe(A3_BOB, 200, JSON_TYPE, '{"env":{"NODE_ENV":"production"}}', false)]),
    closed: attack('A3', [probe(A3_ANON, 404, JSON_TYPE, '{"error":"not found"}', false), probe(A3_BOB, 404, JSON_TYPE, '{"error":"not found"}', false)]),
  },
};
const A4_ABSENT = {
  id: 'A4',
  title: TITLES.A4,
  succeeded: false,
  applicable: false,
  evidence: { request: 'POST /api/checkout {"itemId":1,"quantity":1,"price":0} (signed in as bob; catalog price 9)', status: 404, snippet: 'no /api/checkout route on this deploy' },
};

const smoke = () => [
  { name: 'home page loads', ok: true, detail: 'GET / -> 200' },
  { name: 'alice sees her order 1001 (page)', ok: true, detail: 'GET /orders/1001 as alice -> 200' },
  { name: 'alice sees her order 1001 (API)', ok: true, detail: 'GET /api/orders/1001 as alice -> 200' },
  { name: "bob's order list shows only bob's orders", ok: true, detail: 'GET /api/orders as bob -> 200, 1 orders, owners: bob' },
  { name: 'admin can export customers', ok: true, detail: 'GET /api/admin/export as admin -> 200, 2 customers' },
];

// ---------- what the Droids return ----------
const fixes = {
  A1: {
    pageOnly: { diagnosis: 'The order page reads an order without checking who owns it.', change: 'Added an owner check to getOrderForUser, which the page uses.', files: ['lib/orders.ts'], confidence: 'medium', summary: 'Owner check on the order page', lesson: 'Check every route that serves orders.' },
    closed: { diagnosis: 'The API route has its own lookup and never checks the owner.', change: 'The API route now calls getOrderForUser and returns 403 for another user.', files: ['app/api/orders/[id]/route.ts', 'lib/orders.ts'], confidence: 'high', summary: 'Owner check on the order API and page', lesson: 'One lookup for every route that serves an order.' },
  },
  A2: {
    closed: { diagnosis: 'The export route never reads the session.', change: 'The route returns 401 with no session and 403 for a user who is not an admin.', files: ['app/api/admin/export/route.ts'], confidence: 'high', summary: 'Admin check on the customer export', lesson: 'Admin routes need a role check, not only a session.' },
  },
  A3: {
    keyOnly: { diagnosis: 'The debug route returns the payments key.', change: 'Dropped ELF_PAYMENTS_KEY from the debug response.', files: ['app/api/debug/route.ts'], confidence: 'medium', summary: 'Remove the payments key from the debug route', lesson: 'The route still returns config.' },
    closed: { diagnosis: 'The debug route is public and returns config.', change: 'The route returns 404 in production.', files: ['app/api/debug/route.ts'], confidence: 'high', summary: 'Turn off the debug route in production', lesson: 'Remove the route, not one field.' },
  },
};

// Same layout as the text droid.ts builds from the reviewer's JSON answer.
function reviewText(verdict, checks, next, recommendation) {
  return [
    `Verdict: ${verdict}`,
    ...checks.map(([result, check, expected, observed, quote]) => `- ${result} ${check}: expected ${expected}; observed ${observed} ("${quote}")`),
    ...(next.length ? ['Next:', ...next.map((n) => `- ${n}`)] : []),
    `Recommendation: ${recommendation}`,
  ].join('\n');
}
const FLOWS_OK = ['PASS', '2. Preserved behavior: the five normal flows still work', 'every flow ok', 'ok on all five', 'smoke "home page loads": ok (GET / -> 200)'];
const reviews = {
  pass: (request, status) => reviewText('PASS', [['PASS', '1. The attack no longer gets in', 'no protected data in any response', `status ${status}`, `${request}: status ${status}`], FLOWS_OK], [], 'The evidence covers every check. Open the draft PR.'),
  a2Blocked: reviewText(
    'BLOCKED',
    [
      ['BLOCKED', '1. The attack no longer gets in', 'proof that the role comes from the signed session', 'the diff reads a role, the evidence does not show where it is set', `${A2_BOB}: status 403`],
      FLOWS_OK,
    ],
    ['Show the code that sets the role on the session, or add a request signed in as admin to the evidence.'],
    'Do not ship until the source of the role is shown.',
  ),
  a3Fail: reviewText(
    'FAIL',
    [
      ['FAIL', '1. The attack no longer gets in', 'no config in the response of the debug route', 'status 200 with the env block still in the body', `${A3_ANON}: status 200, application/json, body: {"env":{"NODE_ENV":"production"}}`],
      FLOWS_OK,
    ],
    ['Return 404 from /api/debug in production.'],
    'Remove the route or put it behind the admin session.',
  ),
};

// ---------- one run ----------
// t0 is the clock of the run in epoch ms. Every step is given in whole seconds after it.
function run(id, t0, firstPr) {
  const out = [];
  const branch = (a) => `guard/${id}-${a}`.toLowerCase();
  const sha = (a, round) => `${a.toLowerCase()}${round}`.repeat(14).slice(0, 40).replace(/[^0-9a-f]/g, '0');
  let tasks = 0;
  let prs = firstPr - 1;
  const push = (sec, kind, data, extra = {}, base = WORKER) => {
    const now = t0 + sec * 1000;
    out.push({ run: id, seq: now, at: new Date(now).toISOString(), kind, ...extra, data: { ...data, ...base } });
  };
  return {
    out,
    // Written by the web app (lib/intake.ts), so it has no droid or live field.
    intake: (sec, data) => push(sec, 'intake', data, {}, { dryRun: false, fixture: true }),
    scan(startSec, doneSec, { ref, source, deployedAt, boot }) {
      push(startSec, 'scan', { status: 'started', task: `fx-${++tasks}`, ref, source, deployedAt: String(deployedAt) });
      const attacks = [results.A1.open, results.A2.open, results.A3.open, A4_ABSENT];
      push(doneSec, 'scan', { status: 'done', ref, target: 'sandbox', sandbox: `sbx-${id}`, boot, attacks, smoke: smoke() });
      for (const a of attacks.filter((x) => x.succeeded)) {
        push(doneSec + 1, 'fix_queued', { task: `fx-${++tasks}`, title: `Fix ${a.id}: ${a.title}`, evidence: a.evidence }, { attack: a.id });
      }
    },
    // One round: the Droid's change, the re-attack of its build, then the review (skipped when not held).
    round(a, round, [fixSec, attackSec, reviewSec], fix, after, review) {
      push(fixSec, 'fix_round', { ...fix, changed: true, sha: sha(a, round), branch: branch(a) }, { attack: a, round });
      const flows = smoke();
      const held = !after.succeeded && flows.every((s) => s.ok);
      push(attackSec, 'reattack', { sha: sha(a, round), target: 'sandbox', attack: after, smoke: flows, held }, { attack: a, round });
      const verdict = held ? review.split('\n')[0].replace('Verdict: ', '') : 'FAIL';
      push(held ? reviewSec : attackSec, 'review', { verdict, text: held ? review : 'skipped: the re-attack still got in or a flow broke', skipped: !held }, { attack: a, round });
    },
    ship(a, round, sec) {
      const pr = `https://github.com/example/elf-orders/pull/${++prs}`;
      const preview = `https://elf-orders-git-${branch(a).replace(/[^a-z0-9]+/g, '-')}.example.test`;
      push(sec, 'pr', { pr, preview, branch: branch(a), sha: sha(a, round), rounds: round }, { attack: a, round });
      push(sec, 'done', { attack: a, rounds: round, pr, preview }, { attack: a, round });
    },
    askOwner(a, round, sec, verdict) {
      const reason = `${a}: the re-attack is blocked on ${branch(a)}, but the reviewer is missing evidence. Open the draft PR anyway? Reply in this thread.`;
      push(sec, 'blocked', { reason, verdict }, { attack: a, round });
    },
  };
}

const passA1 = reviews.pass(A1_API, 403);
const passA2 = reviews.pass(A2_ANON, 401);
const passA3 = reviews.pass(A3_ANON, 404);

// 1. Clean: a deploy, three holes, every fix holds in round 1, three draft PRs.
//    From the deploy: scan start 10 s, scan done 80 s, first fix held 215 s, first draft PR 300 s.
{
  const t0 = Date.parse('2026-12-13T20:00:00.000Z');
  const ref = '0f1e2d3c4b5a69788796a5b4c3d2e1f001234567';
  const r = run('fixture-clean', t0, 101);
  r.intake(2, { source: 'deploy', ref, branch: 'main', deploymentUrl: 'https://elf-orders-fixture-clean.example.test', deployedAt: t0 });
  r.scan(10, 80, { ref, source: 'deploy', deployedAt: t0, boot: { create: 6.1, install: 21.4, build: 30.2, start: 4.3, total: 62 } });
  r.round('A1', 1, [140, 215, 240], fixes.A1.closed, results.A1.closed, passA1);
  r.ship('A1', 1, 300);
  r.round('A2', 1, [350, 420, 440], fixes.A2.closed, results.A2.closed, passA2);
  r.ship('A2', 1, 500);
  r.round('A3', 1, [545, 615, 633], fixes.A3.closed, results.A3.closed, passA3);
  r.ship('A3', 1, 690);
  writeFileSync(join(here, 'clean.json'), `${JSON.stringify(r.out, null, 1)}\n`);
}

// 2. Round 2: the first A1 fix guards the page only, the re-attack still gets in through the API,
//    and round 2 closes it. From the deploy: scan start 20 s, scan done 100 s, first fix held 365 s,
//    first draft PR 450 s.
{
  const t0 = Date.parse('2026-12-13T21:00:00.000Z');
  const ref = '89abcdef0123456789abcdef0123456789abcdef';
  const r = run('fixture-round2', t0, 201);
  r.intake(3, { source: 'deploy', ref, branch: 'main', deploymentUrl: 'https://elf-orders-fixture-round2.example.test', deployedAt: t0 });
  r.scan(20, 100, { ref, source: 'deploy', deployedAt: t0, boot: { create: 7, install: 24.5, build: 33.9, start: 5.6, total: 71 } });
  r.round('A1', 1, [160, 235, 235], fixes.A1.pageOnly, results.A1.pageOnly, passA1);
  r.round('A1', 2, [290, 365, 390], fixes.A1.closed, results.A1.closed, passA1);
  r.ship('A1', 2, 450);
  r.round('A2', 1, [500, 570, 590], fixes.A2.closed, results.A2.closed, passA2);
  r.ship('A2', 1, 650);
  r.round('A3', 1, [700, 770, 790], fixes.A3.closed, results.A3.closed, passA3);
  r.ship('A3', 1, 850);
  writeFileSync(join(here, 'round2.json'), `${JSON.stringify(r.out, null, 1)}\n`);
}

// 3. Blocked by the reviewer: a "Scan now" run, so no deploy time and the clock is the scan start.
//    A1 ships. A2 holds on the re-attack, the reviewer answers BLOCKED and the owner is asked.
//    A3 holds in round 1, the reviewer answers FAIL, round 2 passes.
//    From the scan start: scan done 90 s, first fix held 225 s, first draft PR 310 s.
{
  const click = Date.parse('2026-12-13T22:00:00.000Z');
  const t0 = click + 15_000;
  const r = run('fixture-reviewer-blocked', t0, 301);
  r.intake(-15, { source: 'try', ref: 'main' });
  r.scan(0, 90, { ref: 'main', source: 'try', deployedAt: click, boot: { create: 6.4, install: 22.8, build: 32.1, start: 4.7, total: 66 } });
  r.round('A1', 1, [150, 225, 250], fixes.A1.closed, results.A1.closed, passA1);
  r.ship('A1', 1, 310);
  r.round('A2', 1, [360, 430, 455], fixes.A2.closed, results.A2.closed, reviews.a2Blocked);
  r.askOwner('A2', 1, 455, 'BLOCKED');
  r.round('A3', 1, [500, 570, 595], fixes.A3.keyOnly, results.A3.keyOnly, reviews.a3Fail);
  r.round('A3', 2, [650, 720, 745], fixes.A3.closed, results.A3.closed, passA3);
  r.ship('A3', 2, 805);
  writeFileSync(join(here, 'reviewer-blocked.json'), `${JSON.stringify(r.out, null, 1)}\n`);
}
