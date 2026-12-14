// Vercel Board through the CLI: `vercel board ... --json --as <role>`. No shell is involved, long text
// goes through `--file` temp files (or stdin with `-` for task text), and the short inline strings
// that the CLI only takes inline (complete/block/fail) are stripped of `$` and backticks anyway.
//
// With GUARD_DRY_RUN=1, DryBoard prints the exact argv each call would run and keeps an in-memory
// queue so the loop can be exercised end to end.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { redact } from '../attacks/redact.ts';
import { config } from './config.ts';
import { isLive, log, showArgv } from './effects.ts';
import { exec } from './exec.ts';
import type { BoardTask } from './types.ts';

export type Role = 'scanner' | 'fixer' | 'reviewer' | 'publisher';
export type Step = 'scan' | 'fix' | 'review' | 'publish';

/** One task of a plan file: `needs` names other keys of the same plan. */
export interface PlanTask {
  key: string;
  text: string;
  labels: Record<string, string>;
  needs?: string[];
}

/** A task as `vercel board tasks <channel> --json` lists it. */
export interface TaskView extends BoardTask {
  state: string;
  needs: string[];
  result: string | null;
  /** Actor holding the claim right now (vercel:user:...+fixer), if any. */
  claimedBy: string | null;
}

/** One reply in a task's thread. kind is "person" or "agent". */
export interface ThreadReply {
  id: string;
  text: string;
  author: string;
  kind: string;
  at: string;
}

export interface Board {
  claimNext(step: Step, as: Role, wait: string): Promise<BoardTask | null>;
  createTask(title: string, body: string, labels: Record<string, string>, as: Role, key: string): Promise<string>;
  /** Every task of a plan in one write. Returns plan key -> task id. */
  createPlan(tasks: PlanTask[], as: Role, key: string): Promise<Record<string, string>>;
  /** Returns the reply's message id (null in a dry run that has none). */
  reply(id: string, text: string, as: Role, attach?: string): Promise<string | null>;
  renew(id: string, as: Role): Promise<void>;
  complete(id: string, result: string, as: Role): Promise<void>;
  block(id: string, question: string, as: Role): Promise<void>;
  fail(id: string, reason: string, as: Role): Promise<void>;
  /** As the task's owner (any of our profiles): ready again. */
  unblock(id: string, as: Role): Promise<void>;
  /** As the task's owner: ends a task that has not completed. */
  cancel(id: string, reason: string, as: Role): Promise<void>;
  label(id: string, labels: Record<string, string>, as: Role): Promise<void>;
  react(id: string, emoji: string, as: Role): Promise<void>;
  list(state: string, label?: string): Promise<TaskView[]>;
  replies(id: string): Promise<ThreadReply[]>;
}

const tmp = mkdtempSync(join(tmpdir(), 'guard-board-'));
let tmpN = 0;
function textFile(text: string): string {
  const p = join(tmp, `msg-${++tmpN}.md`);
  writeFileSync(p, text);
  return p;
}

// Board limits: task result/reason <= 1000 chars, labels one line. Inline text never carries $ or backticks.
export function inline(s: string, max = 900): string {
  return s.replace(/[$`]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

const ch = () => config.boardChannel;

// argv builders, shared by the real and the dry board so the dry log is exactly what would run.
export const argv = {
  claim: (step: Step, as: Role, wait: string) =>
    ['board', 'tasks', 'claim', '--ready', ch(), '--label', `step=${step}`, ...(step === 'scan' && config.claimFrom ? ['--from', config.claimFrom] : []), '--wait', wait, '--lease', config.claimLease, '--json', '--as', as],
  create: (title: string, labels: Record<string, string>, as: Role, key: string) => [
    'board', 'tasks', 'create', ch(), '-',
    ...Object.entries(labels).flatMap(([k, v]) => ['--label', `${k}=${inline(v, 200)}`]),
    '--idempotency-key', key, '--json', '--as', as,
  ],
  plan: (file: string, as: Role, key: string) => ['board', 'tasks', 'create', ch(), '--file', file, '--idempotency-key', key, '--json', '--as', as],
  unblock: (id: string, as: Role) => ['board', 'tasks', 'unblock', id, '--json', '--as', as],
  cancel: (id: string, reason: string, as: Role) => ['board', 'tasks', 'cancel', id, inline(reason), '--json', '--as', as],
  label: (id: string, labels: Record<string, string>, as: Role) => ['board', 'label', id, ...Object.entries(labels).map(([k, v]) => `${k}=${inline(v, 200)}`), '--json', '--as', as],
  react: (id: string, emoji: string, as: Role) => ['board', 'react', id, emoji, '--json', '--as', as],
  list: (state: string, label?: string) => ['board', 'tasks', ch(), '--state', state, ...(label ? ['--label', label] : []), '-n', '100', '--json'],
  read: (id: string) => ['board', 'read', id, '--json'],
  reply: (id: string, file: string, as: Role, attach?: string) =>
    ['board', 'reply', id, '--file', file, ...(attach ? ['--attach', attach] : []), '--json', '--as', as],
  renew: (id: string, as: Role) => ['board', 'tasks', 'renew', id, '--json', '--as', as],
  complete: (id: string, result: string, as: Role) => ['board', 'tasks', 'complete', id, inline(result), '--json', '--as', as],
  block: (id: string, q: string, as: Role) => ['board', 'tasks', 'block', id, inline(q), '--kind', 'needs_input', '--json', '--as', as],
  fail: (id: string, reason: string, as: Role) => ['board', 'tasks', 'fail', id, inline(reason), '--json', '--as', as],
};

// JSON shapes, seen live with Vercel CLI 69.1.0 on Dec 13:
//   tasks create --json  -> { task: { id: "msg_..._1", thread, channel, text, labels: { k: v, "board.task": state }, task: { state, owner, claim, ... } }, outcome: "created" }
//   tasks <ch> --json    -> { tasks: [{ message: { id, text, labels, task: {...} }, replies, last }], cursor }
//   tasks claim --json   -> { task: <the same message object as create's task>, claim: <the lease> }
//   a failed call exits 1 with one JSON document on stderr: { reason: "nothing_ready" | "timeout" | ..., next }
// claim --ready takes a plain channel name (factory-security); it only takes tasks whose owner is the CLI
// user unless --from names another owner (GUARD_CLAIM_FROM, e.g. guard-web's vercel:project:<id>:production).
// The parser still accepts the other likely spellings: { id }, { message: { id } }, labels as array or k=v.
function pick(o: any, ...keys: string[]): any {
  for (const k of keys) {
    const v = k.split('.').reduce((a, p) => (a == null ? a : a[p]), o);
    if (v != null) return v;
  }
  return undefined;
}
function normLabels(raw: any): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  if (Array.isArray(raw)) {
    for (const l of raw) {
      if (typeof l === 'string') {
        const i = l.indexOf('=');
        if (i > 0) out[l.slice(0, i)] = l.slice(i + 1);
      } else if (l && typeof l === 'object') out[String(l.key ?? l.name)] = String(l.value ?? '');
    }
  } else if (typeof raw === 'object') for (const [k, v] of Object.entries(raw)) out[k] = String(v);
  return out;
}
export function parseTask(json: any): BoardTask {
  const id = pick(json, 'task.id', 'id', 'message.id', 'thread.id', 'root.id');
  if (!id) throw new Error(`board: could not find a task id in ${JSON.stringify(json).slice(0, 300)}`);
  return {
    id: String(id),
    text: String(pick(json, 'task.text', 'text', 'message.text', 'root.text') ?? ''),
    labels: normLabels(pick(json, 'task.labels', 'labels', 'message.labels', 'root.labels')),
  };
}

// A listed or created message with its task state: { id, text, labels, task: { state, needs, result, claim } }.
export function parseView(m: any): TaskView {
  const t = parseTask(m);
  const st = m?.task ?? {};
  return {
    ...t,
    state: String(st.state ?? m?.labels?.['board.task'] ?? ''),
    needs: Array.isArray(st.needs) ? st.needs.map((n: any) => String(n?.id ?? n)) : [],
    result: st.result == null ? null : String(st.result),
    claimedBy: st.claim?.actor ? String(st.claim.actor) : null,
  };
}

// `tasks create --file plan.json --json` prints { tasks: [message, ...] } with no plan keys. Each plan
// here has one task per step, so a key is matched by the step label, then by position.
export function planIds(plan: PlanTask[], json: any): Record<string, string> {
  const made: TaskView[] = (Array.isArray(json?.tasks) ? json.tasks : []).map((m: any) => parseView(m?.message ?? m));
  const out: Record<string, string> = {};
  plan.forEach((p, i) => {
    const hit = made.find((m) => p.labels.step && m.labels.step === p.labels.step) ?? made[i];
    if (hit) out[p.key] = hit.id;
  });
  return out;
}

// `read <id> --json` -> { message, replies: [{ id, text, createdAt, author: { id, kind } }], cursor }
export function parseReplies(json: any): ThreadReply[] {
  return (Array.isArray(json?.replies) ? json.replies : []).map((r: any) => ({
    id: String(r.id),
    text: String(r.text ?? ''),
    author: String(r.author?.id ?? r.by?.actor ?? ''),
    kind: String(r.author?.kind ?? (r.by?.profile ? 'agent' : 'person')),
    at: String(r.createdAt ?? ''),
  }));
}

// "20s" / "10m" / "1h" -> ms, for the exec timeout around a claim's --wait.
function durationMs(d: string): number {
  const m = /^(\d+)(ms|s|m|h)?$/.exec(d.trim());
  if (!m) return 0;
  return Number(m[1]) * ({ ms: 1, s: 1000, m: 60_000, h: 3_600_000 } as const)[(m[2] ?? 's') as 'ms' | 's' | 'm' | 'h'];
}

class CliBoard implements Board {
  private sawClaim = false;
  // The CLI can take ~30 s a call on a slow network; a hung call is killed after timeoutMs.
  private async run(args: string[], input?: string, timeoutMs = 180_000): Promise<{ ok: boolean; json: any; reason?: string; raw: string }> {
    log(`RUN board   vercel ${showArgv(args)}`);
    // Telemetry off: one less subprocess that can keep the CLI's stdout open after the work is done.
    const r = await exec('vercel', args, { input, timeoutMs, env: { VERCEL_TELEMETRY_DISABLED: '1' } });
    const raw = (r.code === 0 ? r.stdout : r.stderr).trim();
    let json: any = undefined;
    try { json = raw ? JSON.parse(raw) : undefined; } catch { /* text output */ }
    return { ok: r.code === 0, json, reason: json?.reason ?? json?.error?.code, raw };
  }
  private async must(args: string[], input?: string, timeoutMs?: number) {
    const r = await this.run(args, input, timeoutMs);
    if (!r.ok) throw new Error(`vercel ${args.slice(0, 3).join(' ')} failed: ${r.reason ?? r.raw.slice(0, 400)}`);
    return r.json;
  }
  async claimNext(step: Step, as: Role, wait: string) {
    // Seen live: a claim can land on the board and the CLI then hang with no output, so the worker never
    // gets the claim. A short lease (renewed every minute while a task is worked) and a short timeout
    // keep such a task out of the queue for a few minutes at most.
    // A claim the network drops never answers; give up 20 s past its wait and try again next loop.
    const r = await this.run(argv.claim(step, as, wait), undefined, durationMs(wait) + 20_000);
    if (!r.ok) {
      if (r.reason === 'nothing_ready' || r.reason === 'timeout') return null;
      throw new Error(`claim failed: ${r.reason ?? (r.raw.slice(0, 400) || 'no output (killed after the exec timeout?)')}`);
    }
    if (!this.sawClaim) {
      this.sawClaim = true;
      log(`board claim --json keys: ${Object.keys(r.json ?? {}).join(', ')}`);
    }
    const t = parseTask(r.json);
    log(`claimed ${t.id} (step=${step}) as ${r.json?.task?.task?.claim?.actor ?? as}, lease until ${r.json?.claim?.until ?? '?'}`);
    return t;
  }
  async createPlan(tasks: PlanTask[], as: Role, key: string) {
    const file = join(tmp, `plan-${++tmpN}.json`);
    writeFileSync(file, JSON.stringify(tasks.map((t) => ({
      key: t.key,
      text: t.text,
      labels: Object.fromEntries(Object.entries(t.labels).map(([k, v]) => [k, inline(v, 200)])),
      ...(t.needs?.length ? { needs: t.needs.map((k) => ({ key: k })) } : {}),
    }))));
    const ids = planIds(tasks, await this.must(argv.plan(file, as, key)));
    if (Object.keys(ids).length !== tasks.length) throw new Error(`plan ${key}: made ${Object.keys(ids).length} of ${tasks.length} tasks`);
    return ids;
  }
  async createTask(title: string, body: string, labels: Record<string, string>, as: Role, key: string) {
    // Task text goes through stdin ("-"): `tasks create --file` means a plan, not text.
    const json = await this.must(argv.create(title, labels, as, key), `${title}\n\n${body}`);
    return parseTask(json).id;
  }
  async reply(id: string, text: string, as: Role, attach?: string) {
    const json = await this.must(argv.reply(id, textFile(text), as, attach));
    const mid = pick(json, 'message.id', 'id');
    return mid ? String(mid) : null;
  }
  async renew(id: string, as: Role) {
    const r = await this.run(argv.renew(id, as));
    if (!r.ok) log(`board renew ${id} failed: ${r.reason ?? r.raw.slice(0, 200)}`);
  }
  // Seen live: complete, cancel and claim can land on the board and the CLI then print nothing until it
  // is killed. So a state change that times out is checked by reading the task: if it is in the state
  // the call was for, the call worked.
  private async settle(args: string[], id: string, want: string[]) {
    const r = await this.run(args, undefined, 45_000);
    if (r.ok) return;
    if (!r.raw) {
      const st = await this.run(argv.read(id), undefined, 45_000);
      const state = String(st.json?.message?.task?.state ?? '');
      if (want.includes(state)) {
        log(`board ${args[2]} ${id}: no answer from the CLI, but the task is ${state}`);
        return;
      }
    }
    throw new Error(`vercel ${args.slice(0, 3).join(' ')} failed: ${r.reason ?? (r.raw.slice(0, 400) || 'no output (killed after the exec timeout)')}`);
  }
  async complete(id: string, result: string, as: Role) { await this.settle(argv.complete(id, result, as), id, ['completed']); }
  async block(id: string, q: string, as: Role) { await this.settle(argv.block(id, q, as), id, ['blocked']); }
  async fail(id: string, reason: string, as: Role) { await this.settle(argv.fail(id, reason, as), id, ['failed']); }
  async unblock(id: string, as: Role) { await this.settle(argv.unblock(id, as), id, ['ready', 'waiting']); }
  async cancel(id: string, reason: string, as: Role) { await this.settle(argv.cancel(id, reason, as), id, ['canceled']); }
  async label(id: string, labels: Record<string, string>, as: Role) { await this.must(argv.label(id, labels, as), undefined, 60_000); }
  async react(id: string, emoji: string, as: Role) { await this.must(argv.react(id, emoji, as), undefined, 60_000); }
  async list(state: string, label?: string) {
    const json = await this.must(argv.list(state, label), undefined, 45_000);
    return (Array.isArray(json?.tasks) ? json.tasks : []).map((t: any) => parseView(t?.message ?? t));
  }
  async replies(id: string) { return parseReplies(await this.must(argv.read(id), undefined, 45_000)); }
}

// In-memory board for GUARD_DRY_RUN: tasks keep a state, and a task that needs another becomes
// claimable only once that one completed, as on the real board.
interface DryTask extends BoardTask {
  step: Step;
  state: string;
  needs: string[];
  result: string | null;
  replies: ThreadReply[];
}

class DryBoard implements Board {
  private tasks: DryTask[] = [];
  private n = 0;
  constructor(seed: { labels: Record<string, string>; text: string }) {
    this.add('scan', seed.text, { step: 'scan', ...seed.labels });
    log(`DRY board   (seeded the queue with one scan task, as /api/intake/deploy would: labels ${JSON.stringify(seed.labels)})`);
  }
  private add(step: Step, text: string, labels: Record<string, string>, needs: string[] = []): string {
    const id = `dry-${++this.n}`;
    this.tasks.push({ id, step, text, labels, state: needs.length ? 'waiting' : 'ready', needs, result: null, replies: [] });
    return id;
  }
  private get(id: string) { return this.tasks.find((t) => t.id === id); }
  private set(id: string, state: string, result: string | null = null) {
    const t = this.get(id);
    if (!t) return;
    t.state = state;
    if (result !== null) t.result = result;
    if (state === 'completed') {
      for (const w of this.tasks) if (w.state === 'waiting' && w.needs.every((n) => this.get(n)?.state === 'completed')) w.state = 'ready';
    }
  }
  private show(args: string[], note = '') { log(`DRY board   vercel ${showArgv(args)}${note ? `   # ${note}` : ''}`); }
  async claimNext(step: Step, as: Role, wait: string) {
    const t = this.tasks.find((x) => x.step === step && x.state === 'ready');
    if (!t) return null;
    t.state = 'claimed';
    this.show(argv.claim(step, as, wait), `-> ${t.id}`);
    return { id: t.id, text: t.text, labels: t.labels };
  }
  async createTask(title: string, body: string, labels: Record<string, string>, as: Role, key: string) {
    const id = this.add(labels.step as Step, `${title}\n\n${body}`, labels);
    this.show(argv.create(title, labels, as, key), `stdin: ${JSON.stringify(title)} + ${body.length} chars -> ${id}`);
    return id;
  }
  async createPlan(plan: PlanTask[], as: Role, key: string) {
    const ids: Record<string, string> = {};
    for (const p of plan) ids[p.key] = this.add(p.labels.step as Step, p.text, p.labels, (p.needs ?? []).map((k) => ids[k]));
    this.show(argv.plan(join(tmp, 'plan.json'), as, key), plan.map((p) => `${p.key}=${ids[p.key]}${p.needs?.length ? ` needs ${p.needs.join(',')}` : ''}`).join(' '));
    return ids;
  }
  async reply(id: string, text: string, as: Role, attach?: string) {
    const t = this.get(id);
    const mid = `${id}-r${(t?.replies.length ?? 0) + 1}`;
    t?.replies.push({ id: mid, text, author: `dry+${as}`, kind: 'agent', at: new Date().toISOString() });
    this.show(argv.reply(id, textFile(text), as, attach), `${text.length} chars: ${JSON.stringify(text.split('\n')[0].slice(0, 80))}`);
    return mid;
  }
  async renew(id: string, as: Role) { this.show(argv.renew(id, as)); }
  async complete(id: string, result: string, as: Role) { this.set(id, 'completed', result); this.show(argv.complete(id, result, as)); }
  async block(id: string, q: string, as: Role) { this.set(id, 'blocked'); this.show(argv.block(id, q, as)); }
  async fail(id: string, reason: string, as: Role) { this.set(id, 'failed'); this.show(argv.fail(id, reason, as)); }
  async unblock(id: string, as: Role) {
    const t = this.get(id);
    this.set(id, t && t.needs.every((n) => this.get(n)?.state === 'completed') ? 'ready' : 'waiting');
    this.show(argv.unblock(id, as));
  }
  async cancel(id: string, reason: string, as: Role) { this.set(id, 'canceled'); this.show(argv.cancel(id, reason, as)); }
  async label(id: string, labels: Record<string, string>, as: Role) {
    const t = this.get(id);
    if (t) Object.assign(t.labels, labels);
    this.show(argv.label(id, labels, as));
  }
  async react(id: string, emoji: string, as: Role) { this.show(argv.react(id, emoji, as)); }
  async list(state: string, label?: string) {
    const [k, v] = label ? [label.slice(0, label.indexOf('=')), label.slice(label.indexOf('=') + 1)] : ['', ''];
    const open = ['waiting', 'ready', 'claimed', 'blocked'];
    return this.tasks
      .filter((t) => state === 'all' || t.state === state || (state === 'open' && open.includes(t.state)))
      .filter((t) => !k || t.labels[k] === v)
      .map((t) => ({ id: t.id, text: t.text, labels: t.labels, state: t.state, needs: t.needs, result: t.result, claimedBy: null }));
  }
  async replies(id: string) { return [...(this.get(id)?.replies ?? [])]; }
}

// Every text that goes to the Board passes redact() here, for the real and the dry board alike, so the
// dry log shows what would be posted. Labels are ids and refs, never app text, and stay as they are.
function redacting(b: Board): Board {
  return {
    claimNext: (step, as, wait) => b.claimNext(step, as, wait),
    createTask: (title, body, labels, as, key) => b.createTask(redact(title), redact(body), labels, as, key),
    createPlan: (tasks, as, key) => b.createPlan(tasks.map((t) => ({ ...t, text: redact(t.text) })), as, key),
    reply: (id, text, as, attach) => b.reply(id, redact(text), as, attach),
    renew: (id, as) => b.renew(id, as),
    complete: (id, result, as) => b.complete(id, redact(result), as),
    block: (id, q, as) => b.block(id, redact(q), as),
    fail: (id, reason, as) => b.fail(id, redact(reason), as),
    unblock: (id, as) => b.unblock(id, as),
    cancel: (id, reason, as) => b.cancel(id, redact(reason), as),
    // Label values are ids and counts, except the owner's quoted reply, so they go through redact() too.
    label: (id, labels, as) => b.label(id, Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, redact(v)])), as),
    react: (id, emoji, as) => b.react(id, emoji, as),
    list: (state, label) => b.list(state, label),
    replies: (id) => b.replies(id),
  };
}

export function makeBoard(seed: { labels: Record<string, string>; text: string }): Board {
  return redacting(isLive('board') ? new CliBoard() : new DryBoard(seed));
}
