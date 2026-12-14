import { Schibsted_Grotesk } from 'next/font/google';
import Link from 'next/link';
import { NAME, VIDEO_URL } from '@/lib/brand';
import { AutoRefresh } from './auto-refresh';
import { DeployLog, Moon, Sleigh, Snow, Stars, StepIcon, Tri } from './festive';
import { PlayWhenSeen } from './play-when-seen';
import { LocalTime } from './local-time';
import { Proof } from './proof';
import { loadRuns } from './run-data';
import { TotalsStrip } from './totals';
import { StatusDot } from './status';
import { duration, runStatus, shortRef, startedBy, type Trace } from './trace';
import './landing.css';

// Headings on the home page use the Santa in the Chat display face, at 800 and 900.
const display = Schibsted_Grotesk({ subsets: ['latin'], weight: ['800', '900'], variable: '--font-display' });

export const dynamic = 'force-dynamic';

const SHOWN = 5;

// The same six stages as the stepper on a run page.
const HOW: [icon: string, title: string, line: string][] = [
  ['copy', 'Boot a copy', 'The deploy, cloned into a Vercel Sandbox and started.'],
  ['attack', 'Attack', 'Plain code sends the requests a bad user would.'],
  ['fix', 'Fix', 'A Factory Droid patches the code in a git worktree.'],
  ['again', 'Re-attack', 'The same attack runs on a fresh build of the fix.'],
  ['review', 'Review', 'A read-only Droid checks the diff against the evidence.'],
  ['pr', 'Draft PR', 'Before and after, in a draft PR. You merge.'],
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
              <Num n={t.alreadyOpen} label="PR already open" />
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
  const runs = live.length ? live.slice(0, SHOWN) : samples;
  const anyActive = live.some((t) => t.active);
  return (
    <main className={`lp ${display.variable}`}>
      <section className="lp-hero" aria-label={NAME}>
        <Stars />
        <Moon className="lp-moon" />
        <Sleigh className="lp-sleigh fly-in" />
        <Snow n={60} />
        <div className="wrap lp-hero-in">
          <div className="lp-copy">
            <p className="lp-kicker"><Tri size={15} /> Vercel x Factory, Sleigh the Backlog</p>
            <h1 className="lp-title">{NAME}</h1>
            <p className="lp-sub">Attacks every deploy. Fixes what got in. Proves it.</p>
            <div className="lp-ctas">
              <a className="lp-btn" href={VIDEO_URL} target="_blank" rel="noopener noreferrer">Watch the 1:36 demo</a>
              <a className="lp-more" href="#proof">See the latest proof</a>
            </div>
          </div>
          <DeployLog className="lp-term" />
        </div>
      </section>

      <div className="wrap">
        <section id="proof" className="lp-sec" aria-labelledby="proof-h">
          <h2 id="proof-h" className="lp-h2">Same request, before and after the fix.</h2>
          <Proof live={live} samples={samples} />
          <TotalsStrip live={live} />
        </section>
      </div>

      <PlayWhenSeen id="how" className="lp-how" label="How it works">
        <div className="wrap">
          <h2 className="lp-h2">Every deploy. Six steps. <span className="hot">No person until the merge.</span></h2>
          <ol className="lp-pipe">
            {HOW.map(([icon, title, line], i) => (
              <li key={title} className="lp-step" style={{ '--i': i } as React.CSSProperties}>
                <span className="lp-node"><StepIcon name={icon} /></span>
                <span className="lp-step-t">{title}</span>
                <span className="lp-step-d">{line}</span>
              </li>
            ))}
          </ol>
          <div className="lp-built">
            <div className="lp-col">
              <p className="lp-col-h"><Tri size={16} /> Vercel</p>
              <ul>
                <li><b>Sandbox</b> boots every copy we attack</li>
                <li><b>Board</b> carries every handoff as a task</li>
                <li><b>Blob</b> keeps each run&apos;s record</li>
                <li><b>Deploy webhooks</b> start a run</li>
              </ul>
            </div>
            <div className="lp-col">
              <p className="lp-col-h">Factory</p>
              <ul>
                <li><b>Droid SDK</b> runs the patch Droid, which may only edit inside its worktree</li>
                <li><b>Custom droid</b> evidence-check runs the review, read-only</li>
                <li><b>Models</b> claude-sonnet-5-5 first, claude-opus-5-5 if a fix fails</li>
              </ul>
            </div>
          </div>
        </div>
      </PlayWhenSeen>

      <div className="wrap">
        <section aria-labelledby="runs-h" id="runs" className="lp-sec">
          <h2 id="runs-h" className="lp-h2">Recent runs</h2>
          {failed ? <p className="note">The live run records could not be read just now. The sample runs below still open.</p> : null}
          {!live.length && !failed ? <p className="muted small">No live run is recorded yet. These two are sample runs.</p> : null}
          <ol className="runs">
            {runs.map((t) => (
              <RunRow key={t.id} t={t} now={now} />
            ))}
          </ol>
          {live.length > SHOWN ? <p className="muted small">The latest {SHOWN} of {live.length} runs.</p> : null}
        </section>
      </div>

      {anyActive ? <AutoRefresh everyMs={8000} /> : null}
    </main>
  );
}
