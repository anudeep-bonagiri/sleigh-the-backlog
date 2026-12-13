// The first thing on the home page: one real finding, the request that got in before the fix and the
// same request after it. lib/proof.ts picks which one.
import Link from 'next/link';
import { pickProof, type Part, type Request, type Side } from '@/lib/proof';
import { LocalTime } from './local-time';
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
      <code>{r.code}</code>
      {r.note ? `, ${r.note}` : ''}
    </>
  );
}

function Row({ name, side, cls }: { name: string; side: Side; cls: string }) {
  return (
    <div className={`proof-row ${cls}`}>
      <span className="proof-when">{name}</span>
      <code className="proof-status">{side.status ?? ''}</code>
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
  const fixer = p.standIn ? 'A stand-in script' : 'A Factory Droid';
  const copy = p.sandbox ? 'a fresh copy in a Vercel Sandbox' : 'a fresh local copy';
  return (
    <section className="proof" aria-labelledby="proof-h">
      <div className="proof-head">
        <h2 id="proof-h" className="proof-title">{p.title}</h2>
        <p className="proof-src">
          <Link href={run}>{p.sample ? 'Sample from a dry run' : <>Live run, <LocalTime ms={p.startMs} /></>}</Link>
          <span className="proof-run">{p.headline}</span>
        </p>
      </div>
      <p className="proof-req">
        The request: <Req r={p.request} />
      </p>
      <Row name="Before the fix" side={p.before} cls="before" />
      <Row name="After the fix" side={p.after} cls="after" />
      <p className="proof-foot">
        {fixer} wrote the fix{p.round ? ` in round ${p.round}` : ''}. The same request went to {copy} and did not get in
        {p.flows.total ? `, and ${p.flows.ok} of ${p.flows.total} normal flows still pass` : ''}.
        {p.verdict ? ` ${p.standIn ? 'A stand-in reviewer' : 'A read-only reviewer Droid'} said ${p.verdict}.` : ''}
        {p.fixed ? '' : ` Status: ${p.status}.`}{' '}
        {p.pr ? (
          <>
            <a target="_blank" rel="noopener noreferrer" href={p.pr}>Draft pull request</a>.{' '}
          </>
        ) : null}
        <Link href={`${run}#task-${p.attack}`}>Every step, with its Board task</Link>
      </p>
    </section>
  );
}
