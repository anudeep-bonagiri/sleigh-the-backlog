import Link from 'next/link';
import { NAME } from '@/lib/brand';
import { AutoRefresh } from './auto-refresh';
import { LocalTime } from './local-time';
import { Proof } from './proof';
import { loadRuns } from './run-data';
import { TARGET } from './site';
import { TotalsStrip } from './totals';
import { StatusDot } from './status';
import { duration, runStatus, shortRef, startedBy, type Trace } from './trace';

export const dynamic = 'force-dynamic';

const SHOWN = 12;

// The same six stages as the stepper on a run page.
const HOW: { title: string; text: string }[] = [
  {
    title: 'Boot copy',
    text: 'Your app deploys as usual, nothing is held up, and a scan task lands on Vercel Board, a private channel where each step is a Board task the agents claim. The scanner boots a throwaway copy of the deploy in a Vercel Sandbox.',
  },
  { title: 'Attack', text: 'Plain code attacks the copy, never your live app. No model decides whether an attack got in. You only hear about a hole when a request actually got in, never because a package version matched a list.' },
  { title: 'Fix', text: 'Each attack that got in becomes a Board task for the fixer agent (a Factory Droid with edit-only tools), which writes the smallest fix on its own branch.' },
  { title: 'Re-attack', text: 'The same requests go to a fresh build of the fix, along with the normal flows a real user needs. Up to 3 rounds.' },
  { title: 'Review', text: 'The reviewer agent, read-only, checks the diff against the evidence. If no fix holds, the task needs you: it asks you in the Board thread.' },
  { title: 'Pull request', text: 'A fix that holds becomes a draft pull request with a Vercel Preview. You review it and merge. Nothing merges on its own.' },
];

// The muted line under a run id: why it stopped, what it is doing, or how it started.
function subline(t: Trace): React.ReactNode {
  const s = runStatus(t);
  if ((s.tone === 'grey' || s.tone === 'blue') && s.detail) {
    return (
      <>
        {s.detail.charAt(0).toUpperCase()}
        {s.detail.slice(1)}
        {s.at ? <> at <LocalTime ms={s.at} mode="clock" /></> : null}
      </>
    );
  }
  return startedBy(t.source);
}

function Num({ n, label }: { n: number; label: string }) {
  return (
    <span className={`run-num${n ? '' : ' zero'}`}>
      <strong>{n}</strong> {label}
    </span>
  );
}

function RunRow({ t, now }: { t: Trace; now: number }) {
  const scanned = Boolean(t.scanDone) || t.findings.length > 0;
  const ref = shortRef(t.ref);
  const isSha = Boolean(t.ref && /^[0-9a-f]{7,40}$/i.test(t.ref));
  return (
    <li>
      <Link href={`/runs/${t.id}`} className="run-row">
        <span className="run-status"><StatusDot s={runStatus(t)} plain /></span>
        <span className="run-id">
          <span className="mono-id">{t.id}</span>
          {t.sample ? <span className="chip">Sample</span> : t.dryRun ? <span className="chip">Dry run</span> : null}
          <span className="run-sub">{subline(t)}</span>
        </span>
        <span className="run-ref">
          {ref ? <><span className="muted">{isSha ? 'commit' : 'branch'}</span> <code>{ref}</code></> : <span className="muted">ref not recorded</span>}
        </span>
        {scanned ? (
          <>
            <Num n={t.gotIn} label="found" />
            <Num n={t.fixed} label="fixed" />
            {t.asked ? (
              <Num n={t.asked} label="needs you" />
            ) : t.alreadyOpen ? (
              <Num n={t.alreadyOpen} label="fix already open" />
            ) : (
              <span className="run-num zero" aria-hidden="true" />
            )}
          </>
        ) : (
          <span className="run-num-none muted">no scan result</span>
        )}
        <span className="run-time">
          {t.startMs === null ? 'no time' : t.sample ? <LocalTime ms={t.startMs} mode="day" /> : `${duration(now - t.startMs)} ago`}
        </span>
      </Link>
    </li>
  );
}

export default async function Home() {
  const { live, samples, failed } = await loadRuns();
  const now = Date.now();
  // Live runs first, then the two sample runs as rows of their own, each tagged Sample.
  const runs = [...live.slice(0, SHOWN), ...samples];
  const anyActive = live.some((t) => t.active);
  return (
    <main className="wrap">
      <section className="hero" aria-label={NAME}>
        <h1 className="pitch">
          <span className="for">For owners of small web apps who ship fast, often with AI-written code:</span>{' '}
          {NAME} attacks a copy of your app on every deploy, fixes what got in, and hands you a draft pull request with the proof.
        </h1>
        <p className="muted small hero-hint">
          &ldquo;Run a scan on the demo shop&rdquo; runs the whole loop on <a target="_blank" rel="noopener noreferrer" href={TARGET.url}>{TARGET.name}</a>, a shop with fake data and holes left in on purpose. One scan per 5 minutes.
        </p>
        <Proof live={live} samples={samples} />
        <TotalsStrip live={live} />
      </section>

      <section aria-labelledby="runs-h" id="runs">
        <h2 id="runs-h">Recent runs</h2>
        {failed ? <p className="note">The live run records could not be read just now. The sample runs below still open.</p> : null}
        {!live.length && !failed ? <p className="muted small">No live run is recorded yet. These two are sample runs.</p> : null}
        <ol className="runs">
          {runs.map((t) => (
            <RunRow key={t.id} t={t} now={now} />
          ))}
        </ol>
        {live.length > SHOWN ? <p className="muted small">Showing the latest {SHOWN} of {live.length} live runs, then the samples.</p> : null}
      </section>

      <section aria-labelledby="how-h" id="how">
        <h2 id="how-h">How it works</h2>
        <p className="muted small">
          <Link href="/tour">Walk through a run in 3D</Link>, room by room.
        </p>
        <ol className="how">
          {HOW.map((s, i) => (
            <li key={s.title}>
              <p className="how-title">
                <span className="how-n">{i + 1}</span> {s.title}
              </p>
              <p className="how-text">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>
      {anyActive ? <AutoRefresh everyMs={8000} /> : null}
    </main>
  );
}
