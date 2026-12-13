// The one switch for external side effects. Board writes, git push, gh, Blob and Sandbox all go
// through effect(). With GUARD_DRY_RUN=1 (the default) it logs what it would do and returns the
// stand-in value instead of calling anything. GUARD_LIVE=board,blob,... turns on only the kinds listed.
import { config } from './config.ts';

export type EffectKind = 'board' | 'git' | 'gh' | 'blob' | 'sandbox' | 'droid';

// Droid only edits a local worktree, so GUARD_DRY_RUN does not gate it; a GUARD_LIVE list without droid does.
export function isLive(kind: EffectKind): boolean {
  if (config.live) return config.live.has(kind) || config.live.has('all');
  return kind === 'droid' || !config.dryRun;
}
export const liveKinds = (): EffectKind[] => (['board', 'blob', 'sandbox', 'git', 'gh', 'droid'] as const).filter(isLive);

const started = Date.now();
export function log(...parts: unknown[]) {
  const t = ((Date.now() - started) / 1000).toFixed(1).padStart(6);
  console.log(`[${t}s]`, ...parts);
}

export async function effect<T>(kind: EffectKind, what: string, run: () => Promise<T>, dryValue: T | (() => T)): Promise<T> {
  if (!isLive(kind)) {
    log(`DRY ${kind.padEnd(7)} ${what}`);
    return typeof dryValue === 'function' ? (dryValue as () => T)() : dryValue;
  }
  log(`RUN ${kind.padEnd(7)} ${what}`);
  return run();
}

// Shell-free display of an argv, for logs. Quotes anything with spaces or quotes.
export function showArgv(argv: string[]): string {
  return argv.map((a) => (/^[\w@%+=:,./<>#-]+$/.test(a) ? a : `"${a.replace(/(["\\])/g, '\\$1')}"`)).join(' ');
}
