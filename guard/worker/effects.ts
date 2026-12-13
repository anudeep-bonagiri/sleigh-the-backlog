// The one switch for external side effects. Board writes, git push, gh, Blob and Sandbox all go
// through effect(). With GUARD_DRY_RUN=1 (the default) it logs what it would do and returns the
// stand-in value instead of calling anything.
import { config } from './config.ts';

export type EffectKind = 'board' | 'git' | 'gh' | 'blob' | 'sandbox';

const started = Date.now();
export function log(...parts: unknown[]) {
  const t = ((Date.now() - started) / 1000).toFixed(1).padStart(6);
  console.log(`[${t}s]`, ...parts);
}

export async function effect<T>(kind: EffectKind, what: string, run: () => Promise<T>, dryValue: T | (() => T)): Promise<T> {
  if (config.dryRun) {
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
