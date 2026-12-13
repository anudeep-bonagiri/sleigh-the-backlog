'use client';

// The "Try it" button. With JavaScript it POSTs to /api/try and shows the answer in place. Without it,
// the same form posts normally and /api/try redirects back to /?scan=..., which arrives here as `initial`.
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

type State =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'queued'; run: string }
  | { kind: 'dry' }
  | { kind: 'wait'; left: number }
  | { kind: 'ready' }
  | { kind: 'error' };

const WINDOW_SEC = 5 * 60;
const clampWait = (n: number) => Math.min(WINDOW_SEC, Math.max(1, Math.ceil(Number.isFinite(n) ? n : WINDOW_SEC)));

function fromQuery(q?: string): State {
  if (!q) return { kind: 'idle' };
  if (q === 'dry-run') return { kind: 'dry' };
  const wait = /^wait-(\d+)$/.exec(q);
  if (wait) return { kind: 'wait', left: clampWait(Number(wait[1])) };
  const queued = /^queued-([\w-]+)$/.exec(q);
  if (queued) return { kind: 'queued', run: queued[1] };
  return { kind: 'idle' };
}

function waitText(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (!m) return `${s} s`;
  return s ? `${m} min ${s} s` : `${m} min`;
}

// Lives in the top bar of every page. The no-JavaScript answer arrives as ?scan=... on the home page.
export function TryIt() {
  const router = useRouter();
  const initial = useSearchParams().get('scan') ?? undefined;
  const [state, setState] = useState<State>(() => fromQuery(initial));

  // Drop ?scan=... from the address bar so a reload does not replay an old answer.
  useEffect(() => {
    if (initial && window.location.search) window.history.replaceState(null, '', window.location.pathname);
  }, [initial]);

  const waiting = state.kind === 'wait';
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      setState((s) => (s.kind !== 'wait' ? s : s.left <= 1 ? { kind: 'ready' } : { kind: 'wait', left: s.left - 1 }));
    }, 1000);
    return () => clearInterval(timer);
  }, [waiting]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (state.kind === 'sending' || state.kind === 'wait') return;
    setState({ kind: 'sending' });
    try {
      const res = await fetch('/api/try', { method: 'POST', headers: { accept: 'application/json' } });
      const body = await res.json().catch(() => ({}));
      if (res.status === 429) {
        setState({ kind: 'wait', left: clampWait(Number(body?.retryInSec)) });
      } else if (!res.ok || !body?.queued) {
        setState({ kind: 'error' });
      } else if (body.dryRun || typeof body.run !== 'string' || !/^[\w-]+$/.test(body.run)) {
        setState({ kind: 'dry' });
      } else {
        setState({ kind: 'queued', run: body.run });
        router.refresh();
      }
    } catch {
      setState({ kind: 'error' });
    }
  }

  const busy = state.kind === 'sending' || state.kind === 'wait';
  const shown = state.kind !== 'idle' && state.kind !== 'sending';
  return (
    <form method="post" action="/api/try" onSubmit={onSubmit} className="try">
      <button type="submit" className="btn" disabled={busy} aria-disabled={busy} title="Runs the whole loop on elf-orders, our demo shop. One scan per 5 minutes.">
        {state.kind === 'sending' ? 'Queueing a scan' : 'Run a scan on the demo shop'}
      </button>
      <div className={`try-msg${shown ? ' on' : ''}`} role="status" aria-live="polite">
        {shown && state.kind !== 'wait' ? (
          <button type="button" className="try-close" onClick={() => setState({ kind: 'idle' })} aria-label="Dismiss">
            Close
          </button>
        ) : null}
        {state.kind === 'queued' ? (
          <p className="note">
            <strong>Scan queued.</strong> The scanner usually claims it from the Board within a minute. The fixes follow.{' '}
            <Link href={`/runs/${state.run}`}>Watch run {state.run}</Link>
          </p>
        ) : state.kind === 'wait' ? (
          <p className="note">
            <strong>One scan per 5 minutes, and one just started.</strong> Each scan boots a real Sandbox and runs real
            agents, so they are paced. You can try again in <span className="count">{waitText(state.left)}</span>. Until
            then, a finished run below shows the same thing.
          </p>
        ) : state.kind === 'ready' ? (
          <p className="note">The 5 minutes are up. You can run a scan now.</p>
        ) : state.kind === 'dry' ? (
          <p className="note">
            <strong>Dry run.</strong> This site is not posting to the Board right now, so the scan was logged and nothing
            else happened. The runs below show full traces.
          </p>
        ) : state.kind === 'error' ? (
          <p className="note">
            <strong>The scan could not be queued just now.</strong> Nothing is wrong on your side. The runs below still show
            full traces, and you can try again in a moment.
          </p>
        ) : null}
      </div>
    </form>
  );
}
