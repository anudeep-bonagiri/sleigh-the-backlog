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

export type Role = 'scanner' | 'fixer' | 'reviewer';
export type Step = 'scan' | 'fix';

export interface Board {
  claimNext(step: Step, as: Role, wait: string): Promise<BoardTask | null>;
  createTask(title: string, body: string, labels: Record<string, string>, as: Role, key: string): Promise<string>;
  reply(id: string, text: string, as: Role, attach?: string): Promise<void>;
  renew(id: string, as: Role): Promise<void>;
  complete(id: string, result: string, as: Role): Promise<void>;
  block(id: string, question: string, as: Role): Promise<void>;
  fail(id: string, reason: string, as: Role): Promise<void>;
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
    ['board', 'tasks', 'claim', '--ready', ch(), '--label', `step=${step}`, ...(step === 'scan' && config.claimFrom ? ['--from', config.claimFrom] : []), '--wait', wait, '--json', '--as', as],
  create: (title: string, labels: Record<string, string>, as: Role, key: string) => [
    'board', 'tasks', 'create', ch(), '-',
    ...Object.entries(labels).flatMap(([k, v]) => ['--label', `${k}=${inline(v, 200)}`]),
    '--idempotency-key', key, '--json', '--as', as,
  ],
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
    const r = await exec('vercel', args, { input, timeoutMs });
    const raw = (r.code === 0 ? r.stdout : r.stderr).trim();
    let json: any = undefined;
    try { json = raw ? JSON.parse(raw) : undefined; } catch { /* text output */ }
    return { ok: r.code === 0, json, reason: json?.reason ?? json?.error?.code, raw };
  }
  private async must(args: string[], input?: string) {
    const r = await this.run(args, input);
    if (!r.ok) throw new Error(`vercel ${args.slice(0, 3).join(' ')} failed: ${r.reason ?? r.raw.slice(0, 400)}`);
    return r.json;
  }
  async claimNext(step: Step, as: Role, wait: string) {
    const r = await this.run(argv.claim(step, as, wait), undefined, durationMs(wait) + 180_000);
    if (!r.ok) {
      if (r.reason === 'nothing_ready' || r.reason === 'timeout') return null;
      throw new Error(`claim failed: ${r.reason ?? (r.raw.slice(0, 400) || 'no output (killed after the exec timeout?)')}`);
    }
    if (!this.sawClaim) {
      this.sawClaim = true;
      log(`board claim --json keys: ${Object.keys(r.json ?? {}).join(', ')}`);
    }
    return parseTask(r.json);
  }
  async createTask(title: string, body: string, labels: Record<string, string>, as: Role, key: string) {
    // Task text goes through stdin ("-"): `tasks create --file` means a plan, not text.
    const json = await this.must(argv.create(title, labels, as, key), `${title}\n\n${body}`);
    return parseTask(json).id;
  }
  async reply(id: string, text: string, as: Role, attach?: string) {
    await this.must(argv.reply(id, textFile(text), as, attach));
  }
  async renew(id: string, as: Role) {
    const r = await this.run(argv.renew(id, as));
    if (!r.ok) log(`board renew ${id} failed: ${r.reason ?? r.raw.slice(0, 200)}`);
  }
  async complete(id: string, result: string, as: Role) { await this.must(argv.complete(id, result, as)); }
  async block(id: string, q: string, as: Role) { await this.must(argv.block(id, q, as)); }
  async fail(id: string, reason: string, as: Role) { await this.must(argv.fail(id, reason, as)); }
}

class DryBoard implements Board {
  private queue: (BoardTask & { step: Step })[] = [];
  private n = 0;
  constructor(seed: { labels: Record<string, string>; text: string }) {
    this.queue.push({ id: `dry-${++this.n}`, step: 'scan', text: seed.text, labels: { step: 'scan', ...seed.labels } });
    log(`DRY board   (seeded the queue with one scan task, as /api/intake/deploy would: labels ${JSON.stringify(seed.labels)})`);
  }
  private show(args: string[], note = '') { log(`DRY board   vercel ${showArgv(args)}${note ? `   # ${note}` : ''}`); }
  async claimNext(step: Step, as: Role, wait: string) {
    const i = this.queue.findIndex((t) => t.step === step);
    if (i < 0) return null;
    const [t] = this.queue.splice(i, 1);
    this.show(argv.claim(step, as, wait), `-> ${t.id}`);
    return t;
  }
  async createTask(title: string, body: string, labels: Record<string, string>, as: Role, key: string) {
    const id = `dry-${++this.n}`;
    this.show(argv.create(title, labels, as, key), `stdin: ${JSON.stringify(title)} + ${body.length} chars -> ${id}`);
    this.queue.push({ id, step: labels.step as Step, text: `${title}\n\n${body}`, labels });
    return id;
  }
  async reply(id: string, text: string, as: Role, attach?: string) {
    this.show(argv.reply(id, textFile(text), as, attach), `${text.length} chars: ${JSON.stringify(text.split('\n')[0].slice(0, 80))}`);
  }
  async renew(id: string, as: Role) { this.show(argv.renew(id, as)); }
  async complete(id: string, result: string, as: Role) { this.show(argv.complete(id, result, as)); }
  async block(id: string, q: string, as: Role) { this.show(argv.block(id, q, as)); }
  async fail(id: string, reason: string, as: Role) { this.show(argv.fail(id, reason, as)); }
}

// Every text that goes to the Board passes redact() here, for the real and the dry board alike, so the
// dry log shows what would be posted. Labels are ids and refs, never app text, and stay as they are.
function redacting(b: Board): Board {
  return {
    claimNext: (step, as, wait) => b.claimNext(step, as, wait),
    createTask: (title, body, labels, as, key) => b.createTask(redact(title), redact(body), labels, as, key),
    reply: (id, text, as, attach) => b.reply(id, redact(text), as, attach),
    renew: (id, as) => b.renew(id, as),
    complete: (id, result, as) => b.complete(id, redact(result), as),
    block: (id, q, as) => b.block(id, redact(q), as),
    fail: (id, reason, as) => b.fail(id, redact(reason), as),
  };
}

export function makeBoard(seed: { labels: Record<string, string>; text: string }): Board {
  return redacting(isLive('board') ? new CliBoard() : new DryBoard(seed));
}
