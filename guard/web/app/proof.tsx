// The first thing on the home page: one real finding, the request that got in before the fix and the
// same request after it, drawn as a finding card like the ones on a run page. lib/proof.ts picks which one.
import Link from 'next/link';
import { pickProof, type Part, type Request, type Side } from '@/lib/proof';
import { LocalTime } from './local-time';
import { CheckChips, StatusDot } from './status';
import type { Trace } from './trace';

function Body({ parts }: { parts: Part[] }) {
  if (!parts.length) return <code className="proof-body">(empty response)</code>;
  return (
    <code className="proof-body">
      {parts.map((p, i) => (p.mark ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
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
  const fixer = p.standIn ? 'A stand-in script (not a Factory Droid)' : 'The fixer agent (a Factory Droid with edit-only tools)';
  const copy = p.sandbox ? 'a fresh copy in a Vercel Sandbox' : 'a fresh local copy';
  return (
    <section className="card proof" aria-labelledby="proof-h">
      <div className="proof-top">
        <p className="proof-src">
          <Link href={run}>{p.sample ? 'Sample from a dry run' : <>From a live run, <LocalTime ms={p.startMs} /></>}</Link>
          <span className="muted">. {p.headline}</span>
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
        <p className="small">
          {fixer} wrote the fix{p.round ? ` in round ${p.round}` : ''}. The same request went to {copy} and did not get in
          {p.flows.total ? `, and ${p.flows.ok} of ${p.flows.total} normal flows still pass` : ''}.
          {p.verdict ? ` ${p.standIn ? 'A stand-in reviewer' : 'The reviewer agent'} ${p.verdict === 'PASS' ? 'passed it' : 'said it needs you'}.` : ''}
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
