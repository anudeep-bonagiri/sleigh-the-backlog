import Link from 'next/link';
import { NAME } from '@/lib/brand';
import { AutoRefresh } from './auto-refresh';
import { LocalTime } from './local-time';
import { loadRuns, SAMPLES } from './run-data';
import { TARGET } from './site';
import { duration, phaseLabel, shortRef, sourceLabel, type Trace } from './trace';
import { TryIt } from './try-it';

export const dynamic = 'force-dynamic';

const SHOWN = 12;

const HOW: { title: string; who: string; text: string }[] = [
  { title: 'Deploy', who: 'intake', text: 'Your app deploys. A scan task lands on a private Vercel Board channel.' },
  { title: 'Attack', who: 'scanner', text: 'A throwaway copy boots in a Vercel Sandbox. Plain code attacks the copy, never your live app.' },
  { title: 'Fix', who: 'fixer', text: 'Each attack that got in becomes a Board task. A Factory Droid with edit-only tools writes the smallest fix.' },
  { title: 'Check', who: 'checker and reviewer', text: 'The same attack runs against the fixed copy, with your normal flows. A read-only Droid reviews the evidence. Up to 3 rounds.' },
  { title: 'Hand over', who: 'owner', text: 'A fix that holds becomes a branch, a Vercel Preview and a draft pull request. You merge. If no fix holds, it asks you.' },
];

function RunRow({ t, now }: { t: Trace; now: number }) {
  const scanned = Boolean(t.scanDone) || t.findings.length > 0;
  const open = t.asked + (t.active ? 0 : t.inProgress);
  return (
    <li>
      <Link href={`/runs/${t.id}`} className="run-row">
        <span className="run-when">
          <span>{t.startMs !== null ? <LocalTime ms={t.startMs} /> : 'Time not recorded'}</span>
          {!t.sample && t.startMs !== null ? <span className="muted small">{duration(now - t.startMs)} ago</span> : null}
        </span>
        <span className="run-what">
          <span>
            {TARGET.name}
            {t.ref ? ` at ${shortRef(t.ref)}` : ''} {t.sample ? <span className="tag">Sample</span> : t.dryRun ? <span className="tag">Dry run</span> : null}
          </span>
          <span className="muted small">from {sourceLabel(t.source)}</span>
        </span>
        {scanned ? (
          <span className="run-counts">
            <span><strong>{t.gotIn}</strong> {t.gotIn === 1 ? 'hole found' : 'holes found'}</span>
            <span><strong>{t.fixed}</strong> fixed</span>
            <span className={t.asked ? 'hot' : undefined}><strong>{t.asked}</strong> asked the owner</span>
          </span>
        ) : (
          <span className="run-counts muted">No scan result yet</span>
        )}
        <span className="run-state">
          <span className={`tag${open ? ' hot' : ''}`}>{phaseLabel(t)}</span>
        </span>
      </Link>
    </li>
  );
}

export default async function Home({ searchParams }: { searchParams: Promise<{ scan?: string | string[] }> }) {
  const { scan } = await searchParams;
  const { live, samples, failed } = await loadRuns();
  const now = Date.now();
  // A queued scan that nobody claimed has nothing to show. It is counted below, not listed.
  const listed = live.filter((t) => t.phase !== 'waiting' || t.active);
  const unclaimed = live.length - listed.length;
  const runs = listed.length ? listed.slice(0, SHOWN) : samples;
  const anyActive = live.some((t) => t.active);
  return (
    <main className="wrap">
      <h1 className="pitch">
        <span className="for">For owners of small web apps who ship fast, often with AI-written code:</span>{' '}
        {NAME} attacks a copy of your app on every deploy, fixes what got in, and hands you a draft pull request with the proof.
      </h1>

      <section className="try-sec" aria-label="Try it">
        <TryIt initial={typeof scan === 'string' ? scan : undefined} />
        <p className="muted small try-hint">
          Runs the whole loop on our demo shop, <a href={TARGET.url}>{TARGET.name}</a>, which has fake data and holes left in on purpose. One scan per 5 minutes.
        </p>
      </section>

      <section aria-labelledby="runs-h">
        <h2 id="runs-h">Recent runs</h2>
        {failed ? <p className="note">The live run records could not be read just now. The sample runs below still open.</p> : null}
        {!listed.length && !failed ? (
          <p className="muted">No live run is recorded yet. These are sample runs. Open one to see the full trace.</p>
        ) : null}
        <ol className="runs">
          {runs.map((t) => (
            <RunRow key={t.id} t={t} now={now} />
          ))}
        </ol>
        {listed.length || unclaimed ? (
          <p className="muted small">
            {listed.length > SHOWN ? `Showing the latest ${SHOWN} of ${listed.length}. ` : ''}
            {unclaimed ? `${unclaimed} queued ${unclaimed === 1 ? 'scan was' : 'scans were'} never claimed and ${unclaimed === 1 ? 'is' : 'are'} not listed. ` : ''}
            {listed.length ? (
              <>
                Sample runs:{' '}
                {SAMPLES.map((s, i) => (
                  <span key={s.id}>
                    {i ? ', ' : ''}
                    <Link href={`/runs/${s.id}`}>{s.label}</Link>
                  </span>
                ))}
                .
              </>
            ) : null}
          </p>
        ) : null}
      </section>

      <section aria-labelledby="how-h">
        <h2 id="how-h">How it works</h2>
        <ol className="how">
          {HOW.map((s, i) => (
            <li key={s.title}>
              <p className="how-title">
                <span className="how-n">{i + 1}</span> {s.title}
              </p>
              <p className="how-text">{s.text}</p>
              <p className="how-who">{s.who}</p>
            </li>
          ))}
        </ol>
      </section>
      {anyActive ? <AutoRefresh everyMs={8000} /> : null}
    </main>
  );
}
