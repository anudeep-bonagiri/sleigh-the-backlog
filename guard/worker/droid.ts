// Factory Droid SDK sessions: the fixer (edit-only tools, keeps its session across rounds) and the
// reviewer (read-only, system prompt = ~/.factory/droids/evidence-check.md).
//
// Checked against @factory/droid-sdk 0.12.0 as installed: dist/node.d.mts, the bundled types, the
// bundle and examples/node. The machine that did this had no API key and no droid binary, so nothing
// here ran against a live Droid. `npm run droid:smoke` is the live check.
//
// Verified from the SDK:
// - It is not HTTP only. It spawns `droid daemon --listen ipc`, one child per Node process, and talks
//   JSON-RPC over IPC. It takes `droid` from PATH, else its store (~/.factory/sdk-droid/), else it
//   downloads Factory's latest release there. configure({ execPath, download }) controls that.
// - Auth is configure({ apiKey }) or FACTORY_API_KEY. A `droid login` is not used. A missing or
//   refused key throws AuthenticationError. createSession() refuses apiKey, execPath and env.
// - Other env it reads: HOME or FACTORY_HOME_OVERRIDE (store), and FACTORY_AIRGAP_ENABLED,
//   FACTORY_EXPECTED_PREM_ORIGIN, FACTORY_DOWNLOADS_BUCKET, FACTORY_DOWNLOADS_PREFIX (download gate).
// - Droid versions: 1.0.0 minimum, 1.9.0 for outputFormat, 1.26.0 for listTools(). An older droid
//   gets a ConnectionError that names the version it needs.
// - createSession options: cwd, modelId, title, interactionMode, autonomyLevel (AutonomyLevel.Off,
//   Low, Medium, High), restrictToolIds, permissionHandler, autoRejectPermissionRequests,
//   systemPrompt (a string replaces Droid's prompt, { type: 'preset', preset: 'droid', append }
//   keeps it).
// - restrictToolIds is an allow-only ceiling. An empty list is refused. The SDK compares the list the
//   session reports with the one asked for and throws ProtocolError when they differ.
// - Tool ids, from DROID_TOOL_NAMES in the bundle: Read, Grep, Glob, LS, Edit, MultiEdit, Create,
//   ApplyPatch, StructuredOutput. Shell is Execute, network is FetchUrl and WebSearch, subagents are
//   Task. Those four are on neither list below.
// - listTools() gives { id, category: 'read' | 'edit' | 'execute' | 'other', allowed, source }.
// - stream(prompt, { outputFormat: { type: OutputFormatType.JsonSchema, schema }, abortSignal }) ends
//   with { type: 'result', success, subtype, structuredOutput, structuredOutputError, error, text }.
//   A tool call is { type: 'tool_call', name }.
// - Timeouts: createSession() 120 s, listModels() 30 s, both TimeoutError. A turn has none, so turn()
//   aborts it. An abort stops the turn in the daemon and the stream throws the signal's reason.
// - With no permissionHandler the SDK cancels every permission prompt, and a handler that throws or
//   picks an option that was not offered counts as a cancel. So a turn cannot hang on a prompt.
// - listModels() gives ModelInfo[] ({ id, displayName, isCustom }) without disabled models.
//
// Not verifiable without FACTORY_API_KEY and a droid binary:
// - Which model ids the account lists, and that Gateway models show up with "custom:" ids.
// - Which edit tools a given model is offered (Edit and MultiEdit, or ApplyPatch).
// - That the session reports an allow list unchanged when a model is not offered every id on it.
//   openSession() retries once with the subset the session applied.
// - Whether StructuredOutput has to be on the allow list for outputFormat. It is listed either way.
// - That AutonomyLevel.Low runs Edit and Create inside cwd without a permission prompt. If Droid
//   does ask, fixerPermissions() allows edits inside the worktree only.
// - How long a turn takes and what it costs.
//
// Optional env, read here: GUARD_DROID_PATH (droid binary), GUARD_DROID_TURN_TIMEOUT_S (default 600),
// GUARD_DROID_TOOL_CHECK=warn (log a tool outside the allow list instead of refusing the session).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import {
  AuthenticationError,
  AutonomyLevel,
  configure,
  ConnectionError,
  createSession,
  DroidInteractionMode,
  DroidMessageType,
  listModels,
  OutputFormatType,
  ProtocolError,
  TimeoutError,
  ToolConfirmationOutcome,
  ToolConfirmationType,
  type ClientPermissionHandler,
  type CreateLocalSessionOptions,
  type DroidConfig,
  type DroidResultMessage,
  type DroidSession,
  type ModelInfo,
  type SystemPromptConfig,
  type ToolInfo,
} from '@factory/droid-sdk/node';
import { addSecret } from '../attacks/redact.ts';
import { config, reloadFactoryKey } from './config.ts';
import { isLive, log } from './effects.ts';
import type { FixResult, ReviewResult, Verdict } from './types.ts';

export class DroidUnavailable extends Error {}

export type DroidRole = 'fixer' | 'reviewer';

// Allow-only lists (restrictToolIds). File tools only: no Execute (so no shell and no git), no FetchUrl
// or WebSearch (no network), no Task (no subagents). StructuredOutput only returns the JSON answer.
const READ_TOOLS = ['Read', 'Grep', 'Glob', 'LS'];
const EDIT_TOOLS = ['Edit', 'MultiEdit', 'Create', 'ApplyPatch'];
const ANSWER_TOOLS = ['StructuredOutput'];
export const FIXER_TOOLS: readonly string[] = [...READ_TOOLS, ...EDIT_TOOLS, ...ANSWER_TOOLS];
export const REVIEWER_TOOLS: readonly string[] = [...READ_TOOLS, ...ANSWER_TOOLS];
// Tools Droid keeps outside an allow list (SDK docs for restrictToolIds). Script and WaitForScript
// reach only listed tools. It keeps AskUser and ExitSpecMode in Spec mode only, which is never used here.
const DROID_OWN_TOOLS = ['Script', 'WaitForScript', 'ToolSearch', 'AskUser', 'ExitSpecMode'];

const TURN_TIMEOUT_MS = (Number(process.env.GUARD_DROID_TURN_TIMEOUT_S) || 600) * 1000;

const FIXER_RULES = `You are the fixer in an automated security loop for a sample Next.js app with fake data.
Make the smallest root-cause change that stops the attack in the evidence. Fix every code path that serves
the same data (pages AND API routes), not only the one in the evidence.
Never edit tests, the attack suite, package.json, lockfiles, or anything under .git. Do not add dependencies.
Every normal flow listed in the prompt must keep working. You cannot run commands; a separate checker
re-attacks a fresh build of your change and tells you the result.`;

// Used only when the evidence-check droid file is missing on this machine.
const REVIEWER_FALLBACK = `You are a read-only evidence reviewer. You cannot edit files or run commands.
Judge each numbered check only on the evidence in the message and on what you can read in the repository.
PASS a check only when a quote from the evidence shows it. FAIL it when the evidence shows the opposite.
Mark it BLOCKED when the evidence is missing. Give the quote, what was expected and what was observed.
The verdict is PASS only when every check passes. List one next action per gap.`;

const FIX_SCHEMA = {
  type: 'object',
  properties: {
    diagnosis: { type: 'string', description: 'Root cause, one or two sentences' },
    change: { type: 'string', description: 'What you changed and why it closes the hole' },
    files: { type: 'array', items: { type: 'string' } },
    confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
    summary: { type: 'string', description: 'One line for the pull request title' },
    lesson: { type: 'string', description: 'What to remember if the re-attack still gets in' },
  },
  required: ['diagnosis', 'change', 'files', 'confidence', 'summary', 'lesson'],
  additionalProperties: false,
};

const REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['PASS', 'FAIL', 'BLOCKED'] },
    checks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          check: { type: 'string' },
          result: { type: 'string', enum: ['PASS', 'FAIL', 'BLOCKED'] },
          quote: { type: 'string' },
          expected: { type: 'string' },
          observed: { type: 'string' },
        },
        required: ['check', 'result', 'quote', 'expected', 'observed'],
        additionalProperties: false,
      },
    },
    next_actions: { type: 'array', items: { type: 'string' }, description: 'One next action per gap' },
    recommendation: { type: 'string' },
  },
  required: ['verdict', 'checks', 'next_actions', 'recommendation'],
  additionalProperties: false,
};

// Why the fixer cannot take fix tasks right now, or null when it can. The loop checks this before it
// claims, so a missing key leaves the fix tasks open on the Board instead of blocking or failing them.
export function fixerBlocker(): string | null {
  if (config.fakeDroid) return null;
  if (!reloadFactoryKey()) return 'waiting for FACTORY_API_KEY (add it to guard/.env.local)';
  if (!isLive('droid')) return 'Droid is off (GUARD_LIVE does not list droid)';
  return null;
}

// The key never goes into a log line, an error or the Board.
function redact(text: string): string {
  return config.factoryApiKey ? text.split(config.factoryApiKey).join('[key]') : text;
}

// SDK errors as short messages that say what to fix. Auth and startup problems become DroidUnavailable.
function explain(e: unknown): Error {
  if (e instanceof DroidUnavailable) return e;
  const msg = redact(e instanceof Error ? e.message : String(e));
  if (e instanceof AuthenticationError) return new DroidUnavailable(`Factory did not accept FACTORY_API_KEY: ${msg}`);
  if (e instanceof ConnectionError && /start droid|too old/i.test(msg)) return new DroidUnavailable(msg);
  if (e instanceof TimeoutError) return new Error(`Droid SDK timeout: ${msg}`);
  return e instanceof Error && msg === e.message ? e : new Error(msg);
}

// configure() must run before the first SDK call of the process and throws once droid is running.
let configured = false;
function ensureDroid() {
  if (!config.factoryApiKey) {
    throw new DroidUnavailable(
      'FACTORY_API_KEY is missing. Add it to guard/.env.local (from app.factory.ai/settings/api-keys). The fixer and reviewer cannot run without it.',
    );
  }
  addSecret(config.factoryApiKey); // the shared redact() then removes it from every record, post and prompt
  if (configured) return;
  const droid: DroidConfig = { apiKey: config.factoryApiKey };
  const execPath = (process.env.GUARD_DROID_PATH ?? '').trim();
  if (execPath) droid.execPath = execPath;
  try {
    configure(droid);
  } catch (e) {
    throw explain(e);
  }
  configured = true;
}

// The first SDK call of a process also starts droid, inside listModels()'s 30 s limit. One more try.
export async function listDroidModels(): Promise<ModelInfo[]> {
  ensureDroid();
  try {
    return await listModels();
  } catch (e) {
    if (!(e instanceof TimeoutError)) throw explain(e);
    log('listModels() timed out (droid may still be starting), trying once more');
    return await listModels().catch((again: unknown) => { throw explain(again); });
  }
}

// Model ids come from listModels(), never hand-built. The config value may be an exact id, an exact
// display name, or a unique case-insensitive fragment of either. Empty = Droid's default model.
const modelCache = new Map<string, string | undefined>();
export async function pickModel(want: string): Promise<string | undefined> {
  if (!want) return undefined;
  if (modelCache.has(want)) return modelCache.get(want);
  const models = await listDroidModels();
  const w = want.toLowerCase();
  let hits = models.filter((m) => m.id === want || m.displayName === want);
  if (!hits.length) hits = models.filter((m) => m.id.toLowerCase().includes(w) || m.displayName.toLowerCase().includes(w));
  if (hits.length > 1 && hits.filter((m) => m.isCustom).length === 1) hits = hits.filter((m) => m.isCustom);
  if (hits.length !== 1) {
    const list = models.map((m) => `${m.id} (${m.displayName}${m.isCustom ? ', custom' : ''})`).join('; ');
    throw new DroidUnavailable(`Model "${want}" ${hits.length ? 'is ambiguous' : 'not found'}. Available: ${list}`);
  }
  const chosen = hits[0];
  log(`model "${want}" -> ${chosen.id} (${chosen.displayName})`);
  modelCache.set(want, chosen.id);
  return chosen.id;
}

// The ids a session can call, from session.listTools(). Throws when one is outside the role's allow
// list, or when the fixer has no edit tool, unless GUARD_DROID_TOOL_CHECK=warn.
export function checkTools(role: DroidRole, tools: ToolInfo[]): string[] {
  const ok = new Set([...(role === 'fixer' ? FIXER_TOOLS : REVIEWER_TOOLS), ...DROID_OWN_TOOLS]);
  const allowed = tools.filter((t) => t.allowed).map((t) => t.id);
  const problems = tools.filter((t) => t.allowed && !ok.has(t.id)).map((t) => `${t.id} (${t.category}) is outside the ${role} allow list`);
  if (role === 'fixer' && !allowed.some((id) => EDIT_TOOLS.includes(id))) problems.push('no edit tool is available to this model');
  if (problems.length) {
    const msg = `${role} session tools: ${problems.join('; ')}. Allowed now: ${allowed.join(', ') || 'none'}`;
    if (process.env.GUARD_DROID_TOOL_CHECK !== 'warn') throw new DroidUnavailable(`${msg}. Set GUARD_DROID_TOOL_CHECK=warn to run anyway.`);
    log(`WARNING ${msg}`);
  }
  return allowed;
}

// The subset of the allow list the session applied, when the SDK refused the create over a mismatch.
function appliedSubset(e: unknown, asked: readonly string[]): string[] | null {
  if (!(e instanceof ProtocolError) || e.metadata?.option !== 'restrictToolIds') return null;
  const applied: unknown = e.metadata.appliedToolIds;
  if (!Array.isArray(applied) || !applied.length) return null;
  const ids = applied.filter((id): id is string => typeof id === 'string' && asked.includes(id));
  return ids.length === applied.length && ids.includes('Read') ? ids : null;
}

// The fixer's answer if Droid asks before a tool call, which AutonomyLevel.Low should not need for a
// file edit. Says yes, once, to edits of files inside the worktree and no to everything else.
export function fixerPermissions(cwd: string): ClientPermissionHandler {
  const root = resolve(cwd);
  const inside = (file: string) => {
    const full = resolve(root, file);
    return full.startsWith(root + sep) && !full.slice(root.length).split(sep).includes('.git');
  };
  return ({ toolUses, options }) => {
    const files: string[] = [];
    let editsOnly = toolUses.length > 0;
    for (const { details } of toolUses) {
      if (details.type === ToolConfirmationType.Edit || details.type === ToolConfirmationType.Create) {
        files.push(details.filePath);
      } else if (details.type === ToolConfirmationType.ApplyPatch) {
        const patched = (details.files ?? []).flatMap((f) => (f.moveTo ? [f.filePath, f.moveTo] : [f.filePath]));
        files.push(...(patched.length ? patched : [details.filePath]));
      } else {
        editsOnly = false;
      }
    }
    const yes = editsOnly && files.length > 0 && files.every(inside) && options.some((o) => o.value === ToolConfirmationOutcome.ProceedOnce);
    log(`  droid asked: ${toolUses.map((t) => t.details.type).join(', ')} ${files.join(', ')} -> ${yes ? 'allowed once' : 'refused'}`);
    return yes ? ToolConfirmationOutcome.ProceedOnce : ToolConfirmationOutcome.Cancel;
  };
}

export interface OpenOptions {
  cwd: string;
  systemPrompt: SystemPromptConfig;
  modelId?: string;
  title?: string;
}

// One session with the role's tool ceiling. Edits and reads run without a prompt (AutonomyLevel.Low).
// A prompt that does come up is answered at once (fixer: fixerPermissions, reviewer: always no), so an
// unattended turn never waits on one.
export async function openSession(role: DroidRole, opts: OpenOptions): Promise<{ session: DroidSession; tools: ToolInfo[] }> {
  ensureDroid();
  const create = (ids: readonly string[]) => {
    const options: CreateLocalSessionOptions = {
      cwd: opts.cwd,
      title: opts.title,
      interactionMode: DroidInteractionMode.Auto,
      autonomyLevel: AutonomyLevel.Low,
      ...(role === 'fixer' ? { permissionHandler: fixerPermissions(opts.cwd) } : { autoRejectPermissionRequests: true }),
      restrictToolIds: [...ids],
      systemPrompt: opts.systemPrompt,
      ...(opts.modelId ? { modelId: opts.modelId } : {}),
    };
    return createSession(options);
  };
  const asked = role === 'fixer' ? FIXER_TOOLS : REVIEWER_TOOLS;
  let session: DroidSession;
  try {
    session = await create(asked);
  } catch (e) {
    const subset = appliedSubset(e, asked);
    if (!subset) throw explain(e);
    log(`${role} session: the allow list came back as ${subset.join(', ')}, creating the session with that list`);
    session = await create(subset).catch((again: unknown) => { throw explain(again); });
  }
  try {
    let tools: ToolInfo[] = [];
    try {
      tools = await session.listTools();
    } catch (e) {
      // The SDK already checked the list the session runs with. This second check is extra.
      log(`${role} session ${session.id}: listTools() failed (${redact((e as Error).message)}), relying on the SDK's own check`);
      return { session, tools };
    }
    const allowed = checkTools(role, tools);
    log(`${role} session ${session.id}: model ${session.settings.modelId}, tools ${allowed.join(', ')}`);
    return { session, tools };
  } catch (e) {
    await session.close().catch(() => {});
    throw e;
  }
}

// Last resort when a result carries no structuredOutput: a JSON object in the final text.
function jsonFromText(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const value: unknown = JSON.parse(text.slice(start, end + 1));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

// One prompt, streamed to its result message. The turn is aborted (and stopped in the daemon) at the limit.
async function ask(session: DroidSession, prompt: string, schema: Record<string, unknown>, timeoutMs: number, calls: string[]): Promise<DroidResultMessage> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(new Error(`Droid turn timed out after ${Math.round(timeoutMs / 1000)} s`)), timeoutMs);
  let result: DroidResultMessage | undefined;
  try {
    const stream = session.stream(prompt, { outputFormat: { type: OutputFormatType.JsonSchema, schema }, abortSignal: abort.signal });
    for await (const m of stream) {
      if (m.type === DroidMessageType.ToolCall) {
        calls.push(m.name);
        log(`  droid tool: ${m.name}`);
      } else if (m.type === DroidMessageType.ToolResult) {
        if (m.isError) log(`  droid tool failed: ${m.toolName}`);
      } else if (m.type === DroidMessageType.LlmRetry) {
        log(`  droid model request retry ${m.attempt} (${m.reason})`);
      } else if (m.type === DroidMessageType.Error) {
        log(`  droid error: ${redact(m.message)}`);
      } else if (m.type === DroidMessageType.Result) {
        result = m;
      }
    }
  } catch (e) {
    throw explain(e);
  } finally {
    clearTimeout(timer);
  }
  if (!result) throw new Error('Droid turn ended without a result');
  return result;
}

const JSON_ONLY = 'Your last reply did not include the JSON result in the required format. Do not read or change any files now. Reply with the JSON result for the work you already did.';

// One turn with a JSON-schema answer. If the turn ends without that answer, asks once more in the
// same session, so an edit that was already made is not lost over a missing summary.
export async function turn(
  session: DroidSession,
  prompt: string,
  schema: Record<string, unknown>,
  timeoutMs = TURN_TIMEOUT_MS,
): Promise<{ out: unknown; text: string; calls: string[] }> {
  const calls: string[] = [];
  let why = '';
  for (const text of [prompt, JSON_ONLY]) {
    const result = await ask(session, text, schema, timeoutMs, calls);
    if (result.subtype === 'interrupted') throw new Error('Droid turn was interrupted');
    if (result.subtype === 'error_during_execution') {
      throw new Error(`Droid turn failed: ${redact(result.error?.message ?? 'no detail')}`);
    }
    const out = result.success ? (result.structuredOutput ?? jsonFromText(result.text)) : null;
    if (out != null) return { out, text: result.text, calls };
    const err = result.structuredOutputError;
    why = err ? `${err.code}: ${redact(err.message)}` : 'the answer had no JSON result';
    log(`  droid gave no structured output (${why})`);
  }
  throw new Error(`Droid returned no structured output (${why})`);
}

function asFix(o: any): FixResult {
  const conf = ['low', 'medium', 'high'].includes(o?.confidence) ? o.confidence : 'low';
  return {
    diagnosis: String(o?.diagnosis ?? ''),
    change: String(o?.change ?? ''),
    files: Array.isArray(o?.files) ? o.files.map(String) : [],
    confidence: conf,
    summary: String(o?.summary ?? ''),
    lesson: String(o?.lesson ?? ''),
  };
}

export interface Fixer {
  round(n: number, prompt: string): Promise<FixResult>;
  close(): Promise<void>;
}

class DroidFixer implements Fixer {
  private session?: DroidSession;
  constructor(private cwd: string, private attack: string) {}
  async round(n: number, prompt: string): Promise<FixResult> {
    const modelId = await pickModel(n === 1 ? config.modelFast : config.modelStrong || config.modelFast);
    if (!this.session) {
      const opened = await openSession('fixer', {
        cwd: this.cwd,
        modelId,
        title: `guard fix ${this.attack}`,
        systemPrompt: { type: 'preset', preset: 'droid', append: FIXER_RULES },
      });
      this.session = opened.session;
    } else if (modelId && this.session.settings.modelId !== modelId) {
      await this.session.updateSettings({ modelId }).catch((e: unknown) => { throw explain(e); });
      log(`fixer session: round ${n} model -> ${modelId}`);
    }
    const { out } = await turn(this.session, prompt, FIX_SCHEMA);
    return asFix(out);
  }
  async close() { await this.session?.close().catch(() => {}); }
}

// Test seam (GUARD_FAKE_DROID=1): runs guard-fake-fix.mjs from the worktree root, which only a mock repo
// ships. Never used for a recorded run; run records mark it as droid=fake.
class FakeFixer implements Fixer {
  constructor(private cwd: string, private attack: string) {}
  async round(n: number): Promise<FixResult> {
    const script = join(this.cwd, 'guard-fake-fix.mjs');
    if (!existsSync(script)) throw new DroidUnavailable(`GUARD_FAKE_DROID=1 but ${script} does not exist`);
    const out = execFileSync('node', [script, this.attack, String(n)], { cwd: this.cwd, encoding: 'utf8' });
    return asFix(JSON.parse(out));
  }
  async close() {}
}

export function createFixer(cwd: string, attack: string): Fixer {
  if (config.fakeDroid) return new FakeFixer(cwd, attack);
  ensureDroid();
  return new DroidFixer(cwd, attack);
}

function reviewerPrompt(): string {
  if (!existsSync(config.evidenceCheckPath)) {
    log(`reviewer prompt ${config.evidenceCheckPath} not found, using the built-in evidence-check rules`);
    return REVIEWER_FALLBACK;
  }
  const raw = readFileSync(config.evidenceCheckPath, 'utf8');
  return raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim() || REVIEWER_FALLBACK; // drop the droid file's frontmatter
}

export async function review(cwd: string, input: string): Promise<ReviewResult> {
  if (config.fakeDroid) return { verdict: 'PASS', gaps: [], text: 'fake reviewer (GUARD_FAKE_DROID=1)' };
  const modelId = await pickModel(config.modelFast);
  const { session } = await openSession('reviewer', { cwd, modelId, title: 'guard review', systemPrompt: reviewerPrompt() });
  try {
    const { out } = await turn(session, input, REVIEW_SCHEMA);
    const o = out as any;
    const verdict: Verdict = ['PASS', 'FAIL', 'BLOCKED'].includes(o?.verdict) ? o.verdict : 'BLOCKED';
    const checks = Array.isArray(o?.checks) ? o.checks : [];
    const text = [
      `Verdict: ${verdict}`,
      ...checks.map((c: any) => `- ${c.result} ${c.check}: expected ${c.expected}; observed ${c.observed} ("${c.quote}")`),
      ...(o?.next_actions?.length ? ['Next:', ...o.next_actions.map((a: string) => `- ${a}`)] : []),
      `Recommendation: ${o?.recommendation ?? ''}`,
    ].join('\n');
    return { verdict, gaps: Array.isArray(o?.next_actions) ? o.next_actions.map(String) : [], text };
  } finally {
    await session.close().catch(() => {});
  }
}
