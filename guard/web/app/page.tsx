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
  { title: 'Boot copy', text: 'Your deploy, copied into a Vercel Sandbox.' },
  { title: 'Attack', text: 'Plain code. Only real hits count.' },
  { title: 'Fix', text: 'A Factory Droid writes the fix.' },
  { title: 'Re-attack', text: 'Same attack, fresh build.' },
  { title: 'Review', text: 'A second agent checks the proof.' },
  { title: 'Pull request', text: 'Draft PR and Preview. You merge.' },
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
        <h1 className="pitch">{NAME} attacks every deploy, fixes what got in, and proves it.</h1>
        <p className="muted small hero-hint">
          Try it on <a target="_blank" rel="noopener noreferrer" href={TARGET.url}>{TARGET.name}</a>, a demo shop with fake data. One scan per 5 minutes.
        </p>
        <section aria-labelledby="how-h" id="how" className="flow">
          <h2 id="how-h" className="flow-h">
            How it works <Link className="flow-tour" href="/tour">Walk through a run in 3D</Link>
          </h2>
          <ol className="flow-steps">
            {HOW.map((s, i) => (
              <li key={s.title} style={{ '--i': i } as React.CSSProperties}>
                <span className="flow-dot" aria-hidden="true">{i + 1}</span>
                <p className="flow-title">{s.title}</p>
                <p className="flow-text">{s.text}</p>
              </li>
            ))}
          </ol>
        </section>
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

      {anyActive ? <AutoRefresh everyMs={8000} /> : null}
    </main>
  );
}
