// The factory loop: claim scan tasks (scanner) and fix tasks (fixer) from the Board and work them.
//   scan  : boot the deployed ref -> attacks + smoke -> evidence reply -> one fix task per attack that got in
//   fix   : worktree -> Droid round -> commit -> re-attack + smoke on the fix (plain code) -> reviewer
//           -> pass: push, draft PR, Preview, reply, complete | miss: next round (max 3) | unsure: block, ask owner
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { allowLiteral, redact, redactDeep } from '../attacks/redact.ts';
import { makeBoard, type Board } from './board.ts';
import { attackWord, judge } from './check.ts';
import { config, describeConfig } from './config.ts';
import { createFixer, DroidUnavailable, fixerBlocker, review, type Fixer } from './droid.ts';
import { isLive, log } from './effects.ts';
import { commit, diffFromBase, ensureWorktree, openDraftPr, openGuardPrs, push, stagedDiff, waitForPreview, type GuardPr, type Worktree } from './git.ts';
import { newRunId, record, type RecordRef } from './runs.ts';
import { bootForCheck, bootForScan, BootFailed, type Target } from './sandbox.ts';
import type { AttackResult, AttackSuite, BoardTask, FixResult, ReviewResult, SmokeResult } from './types.ts';

async function loadSuite(): Promise<AttackSuite> {
  if (!existsSync(config.attacksModule)) {
    throw new Error(`attack suite not found at ${config.attacksModule} (guard/attacks/index.ts, or set GUARD_ATTACKS_MODULE)`);
  }
  const mod = await import(pathToFileURL(config.attacksModule).href);
  if (typeof mod.runAttacks !== 'function' || typeof mod.runSmoke !== 'function') {
    throw new Error(`${config.attacksModule} must export runAttacks(baseUrl) and runSmoke(baseUrl)`);
  }
  return mod as AttackSuite;
}

// ---------- text helpers ----------
const cell = (s: unknown) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').slice(0, 140);

function attackTable(rows: AttackResult[]): string {
  return [
    '| Attack | Got in | Status | Request | Snippet |',
    '|---|---|---|---|---|',
    ...rows.map((a) => `| ${a.id} ${cell(a.title)} | ${!a.applicable ? 'n/a' : a.succeeded ? 'YES' : 'no'} | ${a.evidence.status} | ${cell(a.evidence.request)} | ${cell(a.evidence.snippet)} |`),
  ].join('\n');
}
function smokeTable(rows: SmokeResult[]): string {
  return ['| Flow | OK | Detail |', '|---|---|---|', ...rows.map((s) => `| ${cell(s.name)} | ${s.ok ? 'yes' : 'NO'} | ${cell(s.detail)} |`)].join('\n');
}

const EVIDENCE_MARK = 'evidence-json: ';
const SMOKE_MARK = 'smoke-json: ';
function parseLine<T>(task: BoardTask, mark: string): T | null {
  const line = task.text.split('\n').find((l) => l.startsWith(mark));
  if (!line) return null;
  try { return JSON.parse(line.slice(mark.length)) as T; } catch { return null; }
}

// ---------- scanner ----------
async function handleScan(board: Board, suite: AttackSuite, task: BoardTask) {
  const run = task.labels.run || newRunId();
  const ref = task.labels.ref || config.elfBaseRef;
  allowLiteral(ref, task.id); // ids, not secrets: redact() leaves a commit sha or a task id as it is
  log(`scan ${task.id}: run ${run}, ref ${ref}`);
  await record(run, 'scan', { status: 'started', task: task.id, ref, source: task.labels.source ?? 'board', deployedAt: task.labels.deployed ?? null });

  const target = await bootForScan(ref);
  allowLiteral(target.id);
  let attacks: AttackResult[];
  let smoke: SmokeResult[];
  try {
    // The suite decides "got in" on the raw responses. From here on the worker only holds masked text.
    attacks = redactDeep(await suite.runAttacks(target.url));
    smoke = redactDeep(await suite.runSmoke(target.url));
  } finally {
    await target.stop();
  }
  const open = attacks.filter((a) => a.applicable && a.succeeded);
  const applicable = attacks.filter((a) => a.applicable).length;
  log(`scan ${run}: ${open.length} of ${applicable} attacks got in; smoke ${smoke.filter((s) => s.ok).length}/${smoke.length}`);
  await record(run, 'scan', { status: 'done', ref, target: target.where, sandbox: target.id ?? null, boot: target.timings ?? null, attacks, smoke });

  const t = target.timings;
  const where = target.where === 'sandbox'
    ? `a fresh Vercel Sandbox (${target.id}), booted in ${t?.total}s: create ${t?.create}s, npm ci ${t?.install}s, build ${t?.build}s, start ${t?.start}s`
    : target.where;
  await board.reply(
    task.id,
    `Scan of elf-orders@${ref} in ${where}: ${open.length} of ${applicable} attacks got in. Run ${run}.\n\n${attackTable(attacks)}\n\nNormal flows:\n\n${smokeTable(smoke)}`,
    'scanner',
  );

  // An attack that already has an open PR from the factory gets no second fix task. If the list
  // cannot be read, file the tasks as before: a duplicate PR is better than an unfixed hole.
  let existing = new Map<string, GuardPr>();
  if (open.length) {
    existing = await openGuardPrs().catch((e: Error) => {
      log(`scan ${run}: could not list open PRs, filing fix tasks without the duplicate check: ${e.message}`);
      return new Map<string, GuardPr>();
    });
  }
  const fixIds: string[] = [];
  const already: { line: string; url: string }[] = [];
  for (const a of open) {
    const pr = existing.get(a.id);
    if (pr) {
      const line = `${a.id} already has ${pr.draft ? 'draft PR' : 'open PR'} #${pr.number}`;
      log(`scan ${run}: ${line}, no new fix task`);
      already.push({ line, url: pr.url });
      await record(run, 'blocked', { reason: `${line}. No new fix task.`, existingPr: pr.url, skipped: true }, { attack: a.id });
      continue;
    }
    const title = `Fix ${a.id}: ${a.title}`;
    const body = [`run=${run} attack=${a.id} ref=${ref}`, `${EVIDENCE_MARK}${JSON.stringify(a)}`, `${SMOKE_MARK}${JSON.stringify(smoke.map((s) => s.name))}`].join('\n');
    const id = await board.createTask(title, body, { step: 'fix', attack: a.id, run, ref, ...(task.labels.branch ? { branch: task.labels.branch } : {}) }, 'scanner', `${run}-${a.id}`);
    allowLiteral(id);
    fixIds.push(id);
    await record(run, 'fix_queued', { task: id, title, evidence: a.evidence }, { attack: a.id });
  }
  if (already.length) {
    await board.reply(
      task.id,
      `${already.map((x) => (x.url ? `${x.line}: ${x.url}` : x.line)).join('\n')}\n\nNo new fix task for ${already.length === 1 ? 'it' : 'these'}. Merge or close the pull request, then scan again.`,
      'scanner',
    );
  }
  const queued = [fixIds.length ? `Fix tasks ${fixIds.join(', ')}.` : '', ...already.map((x) => `${x.line}.`)].filter(Boolean).join(' ');
  await board.complete(
    task.id,
    open.length
      ? `${open.length} of ${applicable} attacks got in (${open.map((a) => a.id).join(', ')}). ${queued} Smoke ${smoke.filter((s) => s.ok).length}/${smoke.length}.`
      : `0 of ${applicable} attacks got in. Smoke ${smoke.filter((s) => s.ok).length}/${smoke.length}.`,
    'scanner',
  );
}

// ---------- fixer, reviewer, checker, shipper ----------
// What the last round left for the next one. built=false: the change did not build or start, so the
// evidence is still the one from before it and the log tail is in gaps.
interface LastRound {
  attack: AttackResult;
  smoke: SmokeResult[];
  fix: FixResult;
  gaps: string[];
  built: boolean;
}
// One line of the PR's round list. failed: the phase (install, build, start) the fixed copy stopped at.
interface RoundLog {
  round: number;
  after: AttackResult;
  smoke: SmokeResult[];
  verdict: string;
  failed?: string;
}

function fixPrompt(a: AttackResult, smokeNames: string[], round: number, last?: LastRound) {
  const lines = [
    round === 1
      ? `Security finding ${a.id}: ${a.title}. This attack got in against a running copy of the app.`
      : last && !last.built
        ? `Round ${round}. Your previous change did not build or start, so the checker could not attack it. The log tail is under the gaps. The attack evidence below is from before your change.`
        : `Round ${round}. Your previous change did not survive the checker. New evidence from a fresh build of your change is below.`,
    '',
    'Attack evidence (automated, plain code):',
    `- request: ${(last?.attack ?? a).evidence.request}`,
    `- status: ${(last?.attack ?? a).evidence.status}`,
    `- response snippet: ${(last?.attack ?? a).evidence.snippet}`,
    `- attack still gets in: ${!(last?.attack ?? a).applicable ? 'it could not run, see the gaps below' : (last?.attack ?? a).succeeded ? 'yes' : 'no'}`,
    '(The checker masks secret values in snippets as "abcd[redacted]". The app sent the full value.)',
  ];
  if (last) {
    const broken = last.smoke.filter((s) => !s.ok);
    if (broken.length) lines.push('', 'Normal flows your change broke:', ...broken.map((s) => `- ${s.name}: ${s.detail}`));
    if (last.gaps.length) lines.push('', 'Gaps to close (from the checker and the reviewer):', ...last.gaps.map((g) => `- ${g}`));
    lines.push('', `Your last diagnosis: ${last.fix.diagnosis}`, `Your last lesson: ${last.fix.lesson}`);
  }
  lines.push(
    '',
    'Normal flows that must keep working:',
    ...smokeNames.map((n) => `- ${n}`),
    '',
    'Make the smallest root-cause change. Do not touch tests or the attack suite. Return the JSON result.',
  );
  return redact(lines.join('\n'));
}

function probeLines(e: AttackResult['evidence']): string[] {
  const probes = e.probes?.length ? e.probes : [{ request: e.request, status: e.status, contentType: e.contentType, snippet: e.snippet, gotIn: undefined as boolean | undefined }];
  return probes.map((p) => `- ${p.request}: status ${p.status}${p.contentType ? `, ${p.contentType}` : ''}${p.gotIn === undefined ? '' : `, got in: ${p.gotIn ? 'yes' : 'no'}`}, body: ${p.snippet}`);
}

function reviewInput(a: AttackResult, wt: Worktree, sha: string, diff: string, fix: FixResult, after: AttackResult, smoke: SmokeResult[], where: string) {
  const before = [
    `Original issue: ${a.id} ${a.title}`,
    '',
    'Numbered checks:',
    `1. The attack no longer gets in: none of these requests may return the protected data: ${(a.evidence.probes?.map((p) => p.request) ?? [a.evidence.request]).join('; ')}.`,
    ...smoke.map((s, i) => `${i + 2}. Preserved behavior: ${s.name} still works.`),
    '',
    'The checker masks secret values in all evidence, before and after the fix, as "abcd[redacted]". A masked value is not proof of a leak: "got in" was decided on the raw response.',
    '',
    'Evidence before the fix (automated, every request the attack sent):',
    ...probeLines(a.evidence),
    '',
    `Proposed commit ${sha} on ${wt.branch}. Implementer says: ${fix.change}`,
  ];
  const observed = [
    `Observations on a fresh build of commit ${sha} (${where}, automated, plain code, not a human report):`,
    `- re-attack overall: got in: ${after.succeeded ? 'yes' : 'no'}. Every request it sent:`,
    ...probeLines(after.evidence).map((l) => `  ${l}`),
    ...smoke.map((s) => `- smoke "${s.name}": ${s.ok ? 'ok' : 'FAILED'} (${s.detail})`),
  ];
  // Evidence and prose go through redact(). The diff is the repository's own code, which the reviewer
  // can read in full anyway, and it has to judge it as written.
  return [redact(before.join('\n')), 'Diff:', '```diff', diff.slice(0, 12_000), '```', '', redact(observed.join('\n'))].join('\n');
}

function prBody(a: AttackResult, fix: FixResult, rounds: RoundLog[]) {
  const last = rounds[rounds.length - 1];
  return [
    `## ${a.id}: ${a.title}`,
    '',
    `**Diagnosis.** ${fix.diagnosis}`,
    '',
    `**Change.** ${fix.change}`,
    '',
    '### Before and after (same attack, plain code)',
    '',
    '| | Request | Status | Got in |',
    '|---|---|---|---|',
    `| Before | ${cell(a.evidence.request)} | ${a.evidence.status} | yes |`,
    `| After | ${cell(last.after.evidence.request)} | ${last.after.evidence.status} | ${last.after.succeeded ? 'yes' : 'no'} |`,
    '',
    '### Normal flows on the fixed build',
    '',
    smokeTable(last.smoke),
    '',
    '### Rounds',
    '',
    ...rounds.map((r) =>
      r.failed
        ? `- Round ${r.round}: the change did not ${r.failed}, so it was not attacked`
        : `- Round ${r.round}: re-attack ${attackWord(r.after)}, flows ${r.smoke.filter((s) => s.ok).length}/${r.smoke.length}, reviewer ${r.verdict}`,
    ),
    '',
    'Preview: Vercel builds one for this branch. Its link appears on this pull request when the build is ready.',
    '',
    'Written by a Factory Droid (edit-only tools), checked by a read-only reviewer Droid and by re-running the attack. Merging is your call.',
  ].join('\n');
}

// Preview lookups that are still running. The loop does not wait for one between tasks, only before
// it exits.
const previews = new Set<Promise<void>>();

// Waits for the branch Preview in the background. When it is ready: one reply in the task's thread,
// and the same pr record again with the link in it, so the run page shows it next to the PR.
function postPreviewWhenReady(board: Board, taskId: string, run: string, attackId: string, round: number, branch: string, prData: { pr: string; preview: string | null }, prRecord: RecordRef) {
  const job = (async () => {
    const preview = await waitForPreview(branch);
    if (!preview) {
      log(`preview ${branch}: none found. The Vercel bot posts the link on the pull request.`);
      return;
    }
    allowLiteral(preview);
    await record(run, 'pr', { ...prData, preview }, { attack: attackId, round }, prRecord);
    await board.reply(taskId, `Preview of the ${attackId} fix is ready: ${preview}\nDraft PR ${prData.pr}`, 'fixer');
  })().catch((e: Error) => log(`preview ${branch}: ${e.message}`));
  previews.add(job);
  void job.finally(() => previews.delete(job));
}

async function handleFix(board: Board, suite: AttackSuite, task: BoardTask) {
  const run = task.labels.run || newRunId();
  const attackId = task.labels.attack || 'A?';
  const ref = task.labels.ref || config.elfBaseRef;
  const original = parseLine<AttackResult>(task, EVIDENCE_MARK);
  if (!original) {
    await board.block(task.id, `No evidence-json line in this task, so the fixer has nothing to work from. Re-run the scan for ${ref}?`, 'fixer');
    return;
  }
  allowLiteral(ref, task.id, task.labels.branch);
  log(`fix ${task.id}: ${attackId} run ${run}`);

  let wt: Worktree;
  let fixer: Fixer;
  try {
    wt = await ensureWorktree(run, attackId, ref, task.labels.branch);
    allowLiteral(wt.base, wt.branch);
    fixer = createFixer(wt.dir, attackId);
  } catch (e) {
    const msg = (e as Error).message;
    log(`fix ${attackId}: cannot start: ${msg}`);
    await record(run, 'blocked', { reason: msg }, { attack: attackId });
    await board.reply(task.id, `Fixer could not start: ${msg}`, 'fixer');
    await board.block(task.id, e instanceof DroidUnavailable ? 'Droid is not available (see the reply). Fix the setup and unblock to retry.' : 'Fixer setup failed (see the reply). Unblock to retry.', 'fixer');
    return;
  }

  const smokeNames = parseLine<string[]>(task, SMOKE_MARK) ?? [];
  const rounds: RoundLog[] = [];
  let last: LastRound | undefined;
  const renew = setInterval(() => void board.renew(task.id, 'fixer'), 4 * 60_000);

  try {
    for (let round = 1; round <= config.maxRounds; round++) {
      // 1. Droid writes a change
      let fix: FixResult;
      try {
        fix = await fixer.round(round, fixPrompt(original, smokeNames, round, last));
      } catch (e) {
        const msg = (e as Error).message;
        log(`fix ${attackId} round ${round}: droid failed: ${msg}`);
        await record(run, 'blocked', { reason: msg, round }, { attack: attackId, round });
        await board.reply(task.id, `Round ${round}: Droid could not finish: ${msg}`, 'fixer');
        await board.block(task.id, `Droid failed in round ${round} (see the reply). Unblock to retry, or tell me what to change.`, 'fixer');
        return;
      }
      const staged = await stagedDiff(wt.dir);
      if (!staged.trim()) {
        log(`fix ${attackId} round ${round}: no change`);
        await record(run, 'fix_round', { ...fix, changed: false }, { attack: attackId, round });
        last = { attack: last?.attack ?? original, smoke: last?.smoke ?? [], fix, gaps: ['Your last turn changed no files.'], built: last?.built ?? true };
        continue;
      }
      const sha = await commit(wt.dir, `guard: fix ${attackId} (round ${round})\n\n${fix.summary}\n\n${fix.diagnosis}`);
      allowLiteral(sha);
      await record(run, 'fix_round', { ...fix, changed: true, sha, branch: wt.branch }, { attack: attackId, round });
      await board.reply(task.id, `Round ${round}: ${fix.summary}\n\nDiagnosis: ${fix.diagnosis}\nChange: ${fix.change}\nFiles: ${fix.files.join(', ')}\nConfidence: ${fix.confidence}\nCommit ${sha.slice(0, 7)} on ${wt.branch}`, 'fixer');

      // 2. Checker: plain code re-attacks a fresh build of the commit
      if (!config.localTarget) await push(wt); // the Sandbox boots the pushed branch
      let target: Target;
      try {
        target = await bootForCheck(wt.branch, wt.dir);
      } catch (e) {
        if (!(e instanceof BootFailed)) throw e;
        // The fixed copy did not install, build or start. That is a failed round, not the end of the
        // task: record it, hand the fixer the end of the log, go on. The public record gets the short
        // reason only. The log tail goes to the Board and the fixer, redacted, in a code block.
        const before = last?.attack ?? original;
        const tail = redact(e.logTail).slice(-1200).replace(/`{3,}/g, "'''");
        log(`fix ${attackId} round ${round}: the fixed copy did not ${e.phase}, not held`);
        await record(run, 'reattack', { sha, held: false, failed: e.phase, reason: `The fixed copy did not ${e.phase}, so it was not attacked.`, attack: before }, { attack: attackId, round });
        rounds.push({ round, after: before, smoke: [], verdict: 'skipped', failed: e.phase });
        await board.reply(task.id, `Round ${round}: commit ${sha.slice(0, 7)} did not ${e.phase}, so it was not attacked. Not held. End of the log:\n\n\`\`\`\n${tail}\n\`\`\``, 'fixer');
        last = { attack: before, smoke: last?.smoke ?? [], fix, gaps: [`Your change did not ${e.phase}. End of the log:\n${tail}`], built: false };
        continue;
      }
      let after: AttackResult | undefined;
      let smoke: SmokeResult[] = [];
      try {
        after = redactDeep((await suite.runAttacks(target.url)).find((x) => x.id === attackId));
        smoke = redactDeep(await suite.runSmoke(target.url));
      } finally {
        await target.stop();
      }
      if (!after) throw new Error(`attack ${attackId} missing from the suite results`);
      // Held: the attack could run and did not get in, and every flow from the scan is still there and ok.
      const { held, missing, gaps } = judge(after, smoke, smokeNames);
      log(`fix ${attackId} round ${round}: re-attack ${attackWord(after)}, smoke ${smoke.filter((s) => s.ok).length}/${smoke.length}${missing.length ? `, missing flows: ${missing.join('; ')}` : ''}${held ? '' : ' -> not held'}`);
      await record(run, 'reattack', { sha, target: target.where, attack: after, smoke, held, missingFlows: missing }, { attack: attackId, round });

      // 3. Reviewer (read-only Droid) on the diff and the checker's observations. Skipped when the
      //    re-attack already failed: the plain-code result decides, the reviewer never replaces it.
      let rev: ReviewResult = { verdict: 'FAIL', gaps: [], text: 'skipped: the re-attack did not hold (the attack got in or could not run, or a flow broke or is gone)' };
      if (held) {
        try {
          rev = await review(wt.dir, reviewInput(original, wt, sha, await diffFromBase(wt.dir, wt.base), fix, after, smoke, target.where));
        } catch (e) {
          rev = { verdict: 'BLOCKED', gaps: [], text: `reviewer could not run: ${(e as Error).message}` };
        }
        await board.reply(task.id, `Review of ${sha.slice(0, 7)} (evidence-check):\n\n${rev.text}`, 'reviewer');
      }
      await record(run, 'review', { verdict: rev.verdict, text: rev.text, skipped: !held }, { attack: attackId, round });
      rounds.push({ round, after, smoke, verdict: held ? rev.verdict : 'skipped' });

      if (!held) {
        await board.reply(
          task.id,
          `Round ${round} re-attack on ${sha.slice(0, 7)}: the attack ${attackWord(after)}; flows ${smoke.filter((s) => s.ok).length}/${smoke.length}. Not held.${gaps.length ? `\n\n${gaps.map((g) => `- ${g}`).join('\n')}` : ''}\n\n${attackTable([after])}\n\n${smokeTable(smoke)}`,
          'fixer',
        );
        last = { attack: after, smoke, fix, gaps, built: true };
        continue;
      }
      if (rev.verdict === 'BLOCKED' || fix.confidence === 'low') {
        const q = `${attackId}: the re-attack is blocked on ${wt.branch}, but the reviewer ${rev.verdict === 'BLOCKED' ? 'is missing evidence' : 'passed it with low fixer confidence'}. Open the draft PR anyway? Reply in this thread.`;
        await record(run, 'blocked', { reason: q, verdict: rev.verdict }, { attack: attackId, round });
        await board.block(task.id, q, 'fixer');
        return;
      }
      if (rev.verdict === 'FAIL') {
        last = { attack: after, smoke, fix, gaps: rev.gaps, built: true };
        continue;
      }

      // 4. Shipper: push, draft PR, reply, complete. Never merge. The PR is not held for the Preview:
      //    the pr record (the "deploy to draft PR" clock) is written as soon as the PR is open, and the
      //    Preview link follows in this thread when Vercel has built it.
      await push(wt);
      const pr = await openDraftPr(wt, redact(`[guard] ${attackId}: ${fix.summary}`).slice(0, 120), prBody(original, fix, rounds));
      allowLiteral(pr);
      const prData = { pr, preview: null as string | null, branch: wt.branch, sha, rounds: round };
      const prRecord = await record(run, 'pr', prData, { attack: attackId, round });
      await board.reply(task.id, `${attackId} fixed in round ${round}.\n\n| | Status | Got in |\n|---|---|---|\n| Before | ${original.evidence.status} | yes |\n| After | ${after.evidence.status} | no |\n\nFlows ${smoke.filter((s) => s.ok).length}/${smoke.length}. Draft PR ${pr}\nPreview: Vercel is building it. The link follows in this thread.\nMerging is your call.`, 'fixer');
      await board.complete(task.id, `${attackId}: got in before, blocked after (round ${round}). PR ${pr}. The Preview link follows in the thread.`, 'fixer');
      await record(run, 'done', { attack: attackId, rounds: round, pr, preview: null }, { attack: attackId, round });
      postPreviewWhenReady(board, task.id, run, attackId, round, wt.branch, prData, prRecord);
      return;
    }
    const q = `${attackId}: still open after ${config.maxRounds} rounds on ${wt.branch}. What should the fix keep or avoid? Reply in this thread.`;
    await record(run, 'blocked', { reason: q }, { attack: attackId });
    await board.block(task.id, q, 'fixer');
  } finally {
    clearInterval(renew);
    await fixer.close();
  }
}

// ---------- loop ----------
async function main() {
  log(`guard worker: ${describeConfig()}`);
  if (!isLive('sandbox') && !config.localTarget) {
    console.error('Sandbox is dry (GUARD_DRY_RUN=1, or GUARD_LIVE without sandbox): set GUARD_LOCAL_TARGET (e.g. http://localhost:3000) so the scan has something to attack.');
    process.exit(2);
  }
  const suite = await loadSuite();
  const board = makeBoard({
    labels: { step: 'scan', run: newRunId(), ref: config.elfBaseRef, source: 'dry-run', deployed: String(Date.now()) },
    text: `Scan elf-orders@${config.elfBaseRef} (dry-run seed)`,
  });
  const boardLive = isLive('board');
  const wait = boardLive ? config.claimWait : '0s';
  let lastBlocker: string | null = null;
  for (;;) {
    let worked = false;
    for (const [step, role] of [['fix', 'fixer'], ['scan', 'scanner']] as const) {
      if (step === 'fix') {
        // Not claimed at all while the fixer cannot run: the fix tasks stay ready for when it can.
        const blocker = fixerBlocker();
        if (blocker !== lastBlocker) log(blocker ? `fixer: ${blocker}. Fix tasks are left open on the Board; not claiming them.` : 'fixer: ready, claiming fix tasks');
        lastBlocker = blocker;
        if (blocker) continue;
      }
      const task = await board.claimNext(step, role, wait).catch((e: Error) => { log(`claim ${step}: ${e.message}`); return null; });
      if (!task) continue;
      worked = true;
      try {
        if (step === 'scan') await handleScan(board, suite, task);
        else await handleFix(board, suite, task);
      } catch (e) {
        const msg = (e as Error).message;
        log(`${step} ${task.id} failed: ${msg}`);
        await board.fail(task.id, `worker error: ${msg}`, role).catch((err: Error) => log(`fail ${task.id}: ${err.message}`));
      }
    }
    if (!worked && (!boardLive || config.once)) break;
  }
  if (previews.size) {
    log(`waiting for ${previews.size} Preview lookup${previews.size === 1 ? '' : 's'}`);
    await Promise.allSettled([...previews]);
  }
  log('queue empty, exiting');
}

main().catch((e) => {
  console.error(`guard worker crashed: ${(e as Error).stack ?? e}`);
  process.exit(1);
});
