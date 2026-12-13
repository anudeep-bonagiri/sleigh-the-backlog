// Usage: npx tsx cli.ts <baseUrl> [--json] [--attacks-only | --smoke-only]
// Env: VERCEL_PROTECTION_BYPASS adds x-vercel-protection-bypass to every request (protected Previews).
import { runAttacks, type AttackResult } from "./attacks.ts";
import type { RunOptions } from "./client.ts";
import { runSmoke, type SmokeResult } from "./smoke.ts";
import { assertAllowedUrl } from "./allowlist.ts";

const args = process.argv.slice(2);
const json = args.includes("--json");
const attacksOnly = args.includes("--attacks-only");
const smokeOnly = args.includes("--smoke-only");
const baseUrl = args.find((a) => !a.startsWith("--"));

if (!baseUrl) {
  console.error("usage: tsx cli.ts <baseUrl> [--json] [--attacks-only | --smoke-only]");
  process.exit(2);
}

try {
  assertAllowedUrl(baseUrl);
} catch (err) {
  console.error((err as Error).message);
  process.exit(2);
}

const opts: RunOptions = {};
if (process.env.VERCEL_PROTECTION_BYPASS) {
  opts.headers = { "x-vercel-protection-bypass": process.env.VERCEL_PROTECTION_BYPASS };
}

const pad = (s: string, n: number) => (s.length >= n ? s.slice(0, n) : s + " ".repeat(n - s.length));

function summarize(attacks: AttackResult[] | null, smoke: SmokeResult[] | null) {
  const applicable = attacks?.filter((a) => a.applicable) ?? [];
  return {
    attacksApplicable: applicable.length,
    attacksSucceeded: applicable.filter((a) => a.succeeded).length,
    smokeTotal: smoke?.length ?? 0,
    smokeOk: smoke?.filter((s) => s.ok).length ?? 0,
  };
}

try {
  const attacks = smokeOnly ? null : await runAttacks(baseUrl, opts);
  const smoke = attacksOnly ? null : await runSmoke(baseUrl, opts);
  const summary = summarize(attacks, smoke);

  if (json) {
    process.stdout.write(JSON.stringify({ baseUrl, ranAt: new Date().toISOString(), attacks, smoke, summary }, null, 2) + "\n");
  } else {
    console.log(`Target ${baseUrl}`);
    if (attacks) {
      console.log("\nATTACK  RESULT    STATUS  REQUEST");
      for (const a of attacks) {
        const result = !a.applicable ? "n/a" : a.succeeded ? "GOT IN" : "blocked";
        console.log(`${pad(a.id, 8)}${pad(result, 10)}${pad(String(a.evidence.status), 8)}${a.evidence.request}`);
        console.log(`${" ".repeat(26)}${a.title}`);
        if (a.applicable && a.succeeded) console.log(`${" ".repeat(26)}> ${a.evidence.snippet.slice(0, 140)}`);
      }
    }
    if (smoke) {
      console.log("\nSMOKE   FLOW");
      for (const s of smoke) console.log(`${pad(s.ok ? "ok" : "FAIL", 8)}${pad(s.name, 42)}${s.detail}`);
    }
    console.log(
      `\nSummary: ${summary.attacksSucceeded} of ${summary.attacksApplicable} applicable attacks got in; smoke ${summary.smokeOk} of ${summary.smokeTotal} ok.`,
    );
  }
} catch (err) {
  console.error(`run failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
