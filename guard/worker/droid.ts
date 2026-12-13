// Factory Droid SDK sessions: the fixer (edit-only tools, keeps its session across rounds) and the
// reviewer (read-only, system prompt = ~/.factory/droids/evidence-check.md).
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  AutonomyLevel,
  configure,
  createSession,
  DroidMessageType,
  listModels,
  OutputFormatType,
  type DroidSession,
} from '@factory/droid-sdk/node';
import { config, reloadFactoryKey } from './config.ts';
import { isLive, log } from './effects.ts';
import type { FixResult, ReviewResult, Verdict } from './types.ts';

export class DroidUnavailable extends Error {}

// GUESS on ids: confirmed at runtime with session.listTools() and logged. restrictToolIds is a ceiling,
// so an id the session does not have is simply not offered.
const FIXER_TOOLS = ['Read', 'Grep', 'Glob', 'LS', 'Edit', 'MultiEdit', 'Create', 'ApplyPatch'];
const REVIEWER_TOOLS = ['Read', 'Grep', 'Glob', 'LS'];

const FIXER_RULES = `You are the fixer in an automated security loop for a sample Next.js app with fake data.
Make the smallest root-cause change that stops the attack in the evidence. Fix every code path that serves
the same data (pages AND API routes), not only the one in the evidence.
Never edit tests, the attack suite, package.json, lockfiles, or anything under .git. Do not add dependencies.
Every normal flow listed in the prompt must keep working. You cannot run commands; a separate checker
re-attacks a fresh build of your change and tells you the result.`;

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

let configured = false;
function ensureDroid() {
  if (!config.factoryApiKey) {
    throw new DroidUnavailable(
      'FACTORY_API_KEY is missing. Add it to guard/.env.local (from app.factory.ai/settings/api-keys). The fixer and reviewer cannot run without it.',
    );
  }
  if (!configured) {
    configure({ apiKey: config.factoryApiKey });
    configured = true;
  }
}

// Model ids come from listModels(), never hand-built. The config value may be an exact id, an exact
// display name, or a unique case-insensitive fragment of either. Empty = Droid's default model.
const modelCache = new Map<string, string | undefined>();
export async function pickModel(want: string): Promise<string | undefined> {
  if (!want) return undefined;
  if (modelCache.has(want)) return modelCache.get(want);
  ensureDroid();
  const models = await listModels();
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

async function turn(session: DroidSession, prompt: string, schema: Record<string, unknown>): Promise<{ out: unknown; text: string }> {
  let result: any;
  for await (const m of session.stream(prompt, { outputFormat: { type: OutputFormatType.JsonSchema, schema } })) {
    if (m.type === DroidMessageType.ToolCall) log(`  droid tool: ${(m as any).name ?? (m as any).toolName ?? '?'}`);
    if (m.type === DroidMessageType.Result) result = m;
  }
  if (!result) throw new Error('Droid turn ended without a result');
  if (!result.success) {
    throw new Error(`Droid turn failed (${result.subtype}): ${result.structuredOutputError?.message ?? result.error?.message ?? 'no detail'}`);
  }
  if (result.structuredOutput == null) throw new Error('Droid returned no structured output');
  return { out: result.structuredOutput, text: result.text ?? '' };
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
  constructor(private cwd: string) {}
  async round(n: number, prompt: string): Promise<FixResult> {
    ensureDroid();
    const modelId = await pickModel(n === 1 ? config.modelFast : config.modelStrong || config.modelFast);
    if (!this.session) {
      this.session = await createSession({
        cwd: this.cwd,
        ...(modelId ? { modelId } : {}),
        autonomyLevel: AutonomyLevel.Low,
        restrictToolIds: FIXER_TOOLS,
        systemPrompt: { type: 'preset', preset: 'droid', append: FIXER_RULES },
      });
      const tools = await this.session.listTools();
      log(`fixer session ${this.session.id}: tools ${tools.filter((t: any) => t.allowed !== false).map((t: any) => t.id).join(', ')}`);
    } else if (modelId && this.session.settings.modelId !== modelId) {
      await this.session.updateSettings({ modelId });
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
  return new DroidFixer(cwd);
}

function reviewerPrompt(): string {
  const raw = readFileSync(config.evidenceCheckPath, 'utf8');
  return raw.replace(/^---\n[\s\S]*?\n---\n/, '').trim(); // drop the droid file's frontmatter
}

export async function review(cwd: string, input: string): Promise<ReviewResult> {
  if (config.fakeDroid) return { verdict: 'PASS', gaps: [], text: 'fake reviewer (GUARD_FAKE_DROID=1)' };
  ensureDroid();
  const modelId = await pickModel(config.modelFast);
  const session = await createSession({
    cwd,
    ...(modelId ? { modelId } : {}),
    autonomyLevel: AutonomyLevel.Low,
    restrictToolIds: REVIEWER_TOOLS,
    systemPrompt: reviewerPrompt(),
  });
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
