// Live check of droid.ts against a real Droid: `npm run droid:smoke`.
// Needs FACTORY_API_KEY in guard/.env.local or the environment (config.ts loads the file).
// Lists the models and the tools, then runs one read-only turn with a JSON-schema answer in a temp
// folder. Exit 0 = PASS, 1 = FAIL, 2 = no key. Never prints the key.
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { config } from './config.ts';

if (!config.factoryApiKey) {
  console.log('FACTORY_API_KEY missing');
  process.exit(2);
}

const started = Date.now();
const secs = () => `${((Date.now() - started) / 1000).toFixed(1)}s`;
const redact = (text: string) => text.split(config.factoryApiKey).join('[key]');

// Loaded after the key check, so a run without a key never touches the SDK.
const { FIXER_TOOLS, checkTools, listDroidModels, openSession, pickModel, turn } = await import('./droid.ts');
const { SDK_VERSION } = await import('@factory/droid-sdk/node');
type Opened = Awaited<ReturnType<typeof openSession>>;
type Tools = Opened['tools'];

const TURN_LIMIT_MS = 180_000;
const WORDS = ['sleigh', 'reindeer', 'snow', 'pine', 'bell', 'star', 'frost', 'holly', 'ember', 'north', 'mitten', 'cocoa'];
const LINES_SCHEMA = {
  type: 'object',
  properties: {
    file: { type: 'string', description: 'The file name' },
    lines: { type: 'integer', description: 'How many non-empty lines the file has' },
  },
  required: ['file', 'lines'],
  additionalProperties: false,
};

const show = (tools: Tools) => tools.map((t) => `${t.id} (${t.category})`).join(', ') || 'none';

function droidBinary(): string {
  const named = (process.env.GUARD_DROID_PATH ?? '').trim();
  if (named) return `${named} (GUARD_DROID_PATH)`;
  const found = (process.env.PATH ?? '').split(delimiter).filter(Boolean).map((dir) => join(dir, 'droid')).find((file) => existsSync(file));
  return found ?? 'not on PATH, so the SDK uses its own copy in ~/.factory/sdk-droid (downloaded on first use)';
}

// Returns null on PASS, or why it failed.
async function smoke(): Promise<string | null> {
  console.log(`droid-smoke: @factory/droid-sdk ${SDK_VERSION}, FACTORY_API_KEY set`);
  console.log(`droid binary: ${droidBinary()}`);

  // 1. Models. Ids come from listModels(); none is built by hand.
  const models = await listDroidModels();
  console.log(`\n1. models (${models.length}), ${secs()}`);
  for (const m of models) console.log(`   ${m.id}  (${m.displayName}${m.isCustom ? ', custom' : ''})`);
  let modelId: string | undefined;
  let why: string;
  if (config.modelFast) {
    modelId = await pickModel(config.modelFast);
    why = `GUARD_MODEL_FAST="${config.modelFast}"`;
  } else {
    modelId = models.find((m) => m.id.startsWith('custom:'))?.id;
    why = modelId ? 'first id that starts with "custom:"' : 'NOTE: no "custom:" id is listed, so this run uses Droid\'s default model';
  }
  console.log(`   picked: ${modelId ?? 'default'} (${why})`);

  // One small file with a line count the model cannot guess.
  const dir = mkdtempSync(join(tmpdir(), 'guard-droid-smoke-'));
  const expected = 5 + Math.floor(Math.random() * 7);
  writeFileSync(join(dir, 'notes.txt'), `${WORDS.slice(0, expected).join('\n')}\n`);

  let opened: Opened | undefined;
  try {
    // 2. Tools. The session is opened exactly like the reviewer's: read-only allow list, no prompts.
    opened = await openSession('reviewer', {
      cwd: dir,
      modelId,
      title: 'guard droid smoke',
      systemPrompt: { type: 'preset', preset: 'droid', append: 'This is a short smoke test. Use as few steps as you can.' },
    });
    const { session, tools } = opened;
    console.log(`\n2. tools (session ${session.id}, model ${session.settings.modelId}), ${secs()}`);
    if (!tools.length) {
      console.log('   listTools() gave nothing (see the log line above). The SDK still checked the allow list at create.');
    } else {
      const off = tools.filter((t) => !t.allowed);
      const native = off.filter((t) => (t.source ?? 'native') === 'native');
      console.log(`   read-only session can call: ${show(tools.filter((t) => t.allowed))}`);
      console.log(`   cannot call, native (${native.length}): ${show(native)}`);
      console.log(`   cannot call, mcp ${off.filter((t) => t.source === 'mcp').length}, connector ${off.filter((t) => t.source === 'connector').length}`);
      const unlisted = FIXER_TOOLS.filter((id) => !tools.some((t) => t.id === id));
      console.log(`   ids on our lists that this droid does not list: ${unlisted.join(', ') || 'none'}`);
      // Preview of the fixer's allow list on this model. Saves nothing; throws if the worker would refuse it.
      const preview = await session.listTools({ restrictToolIds: [...FIXER_TOOLS] }).catch((e: Error) => {
        console.log(`   fixer list preview failed: ${redact(e.message)}`);
        return null;
      });
      if (preview) console.log(`   fixer session could call: ${checkTools('fixer', preview).join(', ')}`);
    }

    // 3. One turn: read the file with a read-only tool, answer through the JSON schema.
    console.log(`\n3. turn (JSON-schema answer, limit ${TURN_LIMIT_MS / 1000} s), ${secs()}`);
    const { out, calls } = await turn(
      session,
      'Read the file notes.txt in the current folder with the Read tool. Count its non-empty lines. Return the JSON result with the file name and the count.',
      LINES_SCHEMA,
      TURN_LIMIT_MS,
    );
    console.log(`   tool calls: ${calls.join(', ') || 'none'}`);
    console.log(`   structured output: ${JSON.stringify(out)}`);
    const lines = (out as { lines?: unknown }).lines;
    if (lines !== expected) return `the answer says ${JSON.stringify(lines)} lines, notes.txt has ${expected}`;
    console.log(`   lines: ${expected}, as written`);
    return null;
  } finally {
    await opened?.session.close().catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  }
}

let failure: string | null;
try {
  failure = await smoke();
} catch (e) {
  failure = e instanceof Error ? e.message : String(e);
}
console.log(failure === null ? `\nPASS in ${secs()}` : `\nFAIL in ${secs()}: ${redact(failure)}`);
process.exit(failure === null ? 0 : 1);
