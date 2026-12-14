// The first thing on the home page: one real finding, the request that got in before the fix and the
// same request after it, drawn as a finding card like the ones on a run page. lib/proof.ts picks which one.
import Link from 'next/link';
import { pickProof, type Part, type Request, type Side } from '@/lib/proof';
import { LocalTime } from './local-time';
import { CheckChips, StatusDot } from './status';
import type { Trace } from './trace';

// Only the leaked values and the few characters before each (their JSON key), so the proof reads at a glance.
function Body({ parts }: { parts: Part[] }) {
  if (!parts.length) return <code className="proof-body">(empty response)</code>;
  const firstM = parts.findIndex((p) => p.mark);
  const lastM = parts.length - 1 - [...parts].reverse().findIndex((p) => p.mark);
  const trim = (t: string, i: number) => {
    if (firstM < 0) return t;
    if (i > lastM) return i === lastM + 1 ? '...' : '';
    if (i < firstM - 1) return '';
    const tail = t.replace(/^\.+/, '');
    return tail.length > 12 || i < firstM ? `...${tail.slice(-11)}` : tail;
  };
  return (
    <code className="proof-body">
      {parts.map((p, i) => (p.mark ? <mark key={i}>{p.text}</mark> : <span key={i}>{trim(p.text, i)}</span>))}
    </code>
  );
}

function Req({ r }: { r: Request }) {
  return (
    <>
      <code className="req-code">{r.code}</code>
      {r.note ? <span className="muted">, {r.note}</span> : null}
    </>
  );
}

function Row({ name, side, before }: { name: string; side: Side; before: boolean }) {
  return (
    <div className={`proof-row${before ? ' before' : ''}`}>
      <span className="proof-when">{name}</span>
      <span className="proof-status">
        {side.status ? <code className="res-code">{side.status}</code> : null}
        {before ? <span className="badge got-in">Got in</span> : <span className="badge blocked">Blocked</span>}
      </span>
      <div className="proof-out">
        {side.request ? (
          <p className="proof-alt">
            Request: <Req r={side.request} />
          </p>
        ) : null}
        <Body parts={side.parts} />
      </div>
    </div>
  );
}

export function Proof({ live, samples }: { live: Trace[]; samples: Trace[] }) {
  const p = pickProof(live, samples);
  if (!p) return null;
  const run = `/runs/${p.runId}`;
  const copy = p.sandbox ? 'a fresh Sandbox' : 'a fresh local copy';
  return (
    <section className="card proof" aria-labelledby="proof-h">
      <div className="proof-top">
        <p className="proof-src">
          <Link href={run}>{p.sample ? 'Sample from a dry run' : <>Live run, <LocalTime ms={p.startMs} /></>}</Link>
        </p>
        <h2 id="proof-h" className="finding-title">{p.title}</h2>
        <div className="chips">
          <CheckChips id={p.attack} />
          <StatusDot s={p.fixed ? { tone: 'green', word: 'Fixed' } : { tone: 'blue', word: p.status }} />
        </div>
        <p className="finding-req">
          <span className="k">Request</span> <Req r={p.request} />
        </p>
      </div>
      <Row name="Before the fix" side={p.before} before />
      <Row name="After the fix" side={p.after} before={false} />
      <div className="proof-foot">
        <p className="proof-checks muted small">
          {p.standIn ? 'Stand-in fix' : 'Droid fix'}, re-attacked on {copy}{p.flows.total ? `, ${p.flows.ok}/${p.flows.total} flows pass` : ''}{p.verdict ? `, review ${p.verdict === 'PASS' ? 'passed' : 'needs you'}` : ''}.
        </p>
        <p className="proof-actions">
          {p.pr ? (
            <a className="btn btn-sm" target="_blank" rel="noopener noreferrer" href={p.pr}>Open draft pull request</a>
          ) : null}
          <Link className="btn btn-sm btn-quiet" href={`${run}#task-${p.attack}`}>See the whole run</Link>
        </p>
      </div>
    </section>
  );
}
