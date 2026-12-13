// The checker's decision after a re-attack. Plain code with no I/O, so it can be tested on its own.
import type { AttackResult, SmokeResult } from './types.ts';

export interface Judgement {
  held: boolean;
  /** Flows that ran at scan time and are missing from the fixed build. */
  missing: string[];
  /** Reasons the fixer cannot see in the attack and flow results, one line each. */
  gaps: string[];
}

// A fix holds only if the attack could still run against the fixed copy and did not get in, and every
// normal flow that existed at scan time still exists and passes. A route that is gone is not a fix:
// the attack then reports "not applicable" and the flow that would notice is skipped too.
export function judge(after: AttackResult, smoke: SmokeResult[], flowsBefore: string[]): Judgement {
  const missing = flowsBefore.filter((name) => !smoke.some((s) => s.name === name));
  const gaps: string[] = [];
  if (!after.applicable) {
    gaps.push(`The attack could not run against your change: ${after.evidence.request} answered ${after.evidence.status}. Removing or switching off the feature does not count as a fix. Keep it working and close the hole.`);
  }
  for (const name of missing) gaps.push(`The normal flow "${name}" ran before your change and is gone from your build. Keep it working.`);
  return { held: after.applicable && !after.succeeded && smoke.every((s) => s.ok) && missing.length === 0, missing, gaps };
}

/** The re-attack result in a few words, for logs, Board replies and the PR. */
export function attackWord(a: AttackResult): string {
  return !a.applicable ? 'could not run (its route is gone)' : a.succeeded ? 'still got in' : 'blocked';
}
