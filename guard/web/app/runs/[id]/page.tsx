import type { Metadata } from 'next';
import { cache } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NAME } from '@/lib/brand';
import { AutoRefresh } from '../../auto-refresh';
import { LocalTime } from '../../local-time';
import { CHECKS, type Severity } from '@/lib/checks';
import { loadRun, runIdTime } from '../../run-data';
import { SourceNotes } from '../../run-view';
import { TARGET } from '../../site';
import { StatusDot } from '../../status';
import { duration, headline, runStatus, shortRef, startedBy, type Trace } from '../../trace';
import { Activity, activityCount } from './activity';
import { ChecksTable, FindingCard, FlowsTab, flowNames } from './findings';

export const dynamic = 'force-dynamic';

// One Blob read per request, shared by the metadata and the page.
const load = cache((id: string, upto?: number) => loadRun(id, { upto }));

// A run link pasted in Slack or an issue unfurls as the run's own sentence.
export async function generateMetadata({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ upto?: string | string[] }> }): Promise<Metadata> {
  const { id } = await params;
  const { upto } = await searchParams;
  const n = typeof upto === 'string' && /^\d+$/.test(upto) ? Number(upto) : undefined;
  const t = await load(id, n).catch(() => null);
  if (!t) return { title: `Run ${id} | ${NAME}` };
  const title = headline(t);
  const description = `${TARGET.name}, ${startedBy(t.source)}. Run ${id}.`;
  return { title: `${title} | ${NAME}`, description, openGraph: { title, description, siteName: NAME, type: 'article' }, twitter: { card: 'summary', title, description } };
}

// Worst first: a scanner lists Critical before High.
const RANK: Record<Severity, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 };
const rankOf = (id: string) => (CHECKS[id] ? RANK[CHECKS[id].severity] : 9);

function Crumbs({ id }: { id: string }) {
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      <Link href="/">{TARGET.name}</Link>
      <span aria-hidden="true">/</span>
      <Link href="/#runs">Runs</Link>
      <span aria-hidden="true">/</span>
      <span className="mono-id" aria-current="page">{id}</span>
    </nav>
  );
}

// ---------- the stage stepper, derived from the records ----------
const STAGES = ['Boot copy', 'Attack', 'Fix', 'Re-attack', 'Review', 'Pull request'] as const;
type StageState = 'done' | 'current' | 'stalled' | 'todo';

// Each stage shows the time of its last record: the Fix stage its last round, the Pull request stage the
// last pull request opened.
function stagesOf(t: Trace): { name: string; state: StageState; ms: number | null }[] {
  const last = (kind: string) => t.events.filter((e) => e.kind === kind && !(kind === 'review' && e.data.actor === 'owner')).at(-1) ?? null;
  const recs = [t.scanStart ?? t.scanDone ?? null, t.scanDone ?? null, last('fix_round'), last('reattack'), last('review'), last('pr')];
  // Booting is recorded inside the scan result: it is done once the scan result exists.
  const reached = [Boolean(t.scanDone), Boolean(t.scanDone), ...recs.slice(2).map(Boolean)];
  const next = reached.indexOf(false);
  return STAGES.map((name, i) => {
    let state: StageState = reached[i] ? 'done' : 'todo';
    if (i === next && !t.finished) state = t.stalled ? 'stalled' : t.live ? 'current' : 'todo';
    return { name, state, ms: recs[i]?.ms ?? null };
  });
}

function Stepper({ t }: { t: Trace }) {
  const stages = stagesOf(t);
  return (
    <ol className="stepper" aria-label="Stages of this run">
      {stages.map((s, i) => (
        <li key={s.name} className={`stage st-${s.state}`} aria-current={s.state === 'current' ? 'step' : undefined}>
          <span className="stage-mark" aria-hidden="true">{s.state === 'done' ? <svg viewBox="0 0 12 12" width="10" height="10"><path d="M2.5 6.2l2.3 2.3 4.7-4.9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg> : i + 1}</span>
          <span className="stage-name">{s.name}</span>
          <span className="stage-when">
            {s.state === 'current' ? 'now' : s.state === 'stalled' ? 'stalled' : s.state === 'done' && s.ms !== null ? <LocalTime ms={s.ms} mode="clock" /> : t.phase === 'clean' && i > 1 ? 'not needed' : ' '}
          </span>
        </li>
      ))}
    </ol>
  );
}

// ---------- tabs, server-rendered as links ----------
type Tab = 'findings' | 'activity' | 'flows';
function Tabs({ t, tab, upto }: { t: Trace; tab: Tab; upto?: number }) {
  const href = (k: Tab) => {
    const q = new URLSearchParams();
    if (k !== 'findings') q.set('tab', k);
    if (upto !== undefined) q.set('upto', String(upto));
    const s = q.toString();
    return `/runs/${t.id}${s ? `?${s}` : ''}`;
  };
  const tabs: [Tab, string, number][] = [
    ['findings', 'Findings', t.findings.length],
    ['activity', 'Activity', activityCount(t)],
    ['flows', 'Normal flows', flowNames(t).length],
  ];
  return (
    <nav className="tabs" aria-label="Run sections">
      {tabs.map(([k, label, n]) => (
        <Link key={k} href={href(k)} scroll={false} className={`tab${k === tab ? ' on' : ''}`} aria-current={k === tab ? 'page' : undefined}>
          {label} <span className="count">{n}</span>
        </Link>
      ))}
      {t.findings.length ? (
        <Link href={`/runs/${t.id}/map`} className="tab">
          Map
        </Link>
      ) : null}
    </nav>
  );
}

// ---------- a run with no records yet ----------
function Pending({ id }: { id: string }) {
  return (
    <main className="wrap page">
      <Crumbs id={id} />
      <h1>No records for this run yet.</h1>
      <p className="meta">
        <StatusDot s={{ tone: 'grey', word: 'Queued', detail: 'waiting for the scanner to claim the task' }} />
      </p>
      <p className="lede">If you just queued it, the first record shows up when the scanner claims the task from the Board. This page refreshes on its own.</p>
      <AutoRefresh />
    </main>
  );
}

export default async function RunPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ upto?: string | string[]; tab?: string | string[] }>;
}) {
  const { id } = await params;
  const { upto, tab: rawTab } = await searchParams;
  const n = typeof upto === 'string' && /^\d{1,4}$/.test(upto) ? Number(upto) : undefined;
  const tab: Tab = rawTab === 'activity' || rawTab === 'flows' ? rawTab : 'findings';
  const t = await load(id, n);
  if (!t) {
    const idTime = runIdTime(id);
    if (idTime !== null && Math.abs(Date.now() - idTime) < 20 * 60_000) return <Pending id={id} />;
    notFound();
  }
  const took = t.t0 !== null && t.lastMs !== null && t.lastMs > t.t0 && !t.live ? duration(t.lastMs - t.t0) : null;
  const ref = t.ref ? shortRef(t.ref) : undefined;
  const isSha = Boolean(t.ref && /^[0-9a-f]{7,40}$/i.test(t.ref));
  return (
    <main className="wrap page">
      <Crumbs id={t.id} />
      <header className="run-head">
        <h1>{headline(t)}</h1>
        <p className="meta">
          <StatusDot s={runStatus(t)} />
          {t.sample ? <span className="chip">Sample</span> : t.dryRun ? <span className="chip">Dry run</span> : null}
          {ref ? <span>{isSha ? <>commit <code>{ref}</code></> : <>branch <code>{ref}</code></>}</span> : null}
          <span>{startedBy(t.source)}</span>
          {t.startMs !== null ? <span><LocalTime ms={t.startMs} /></span> : null}
          {took ? <span>took {took}</span> : null}
          {t.source === 'deploy' ? <span>deploy not held up, a copy was attacked</span> : null}
        </p>
        {t.active ? <p className="meta small">Live. This page refreshes every 5 seconds.</p> : null}
        <SourceNotes trace={t} />
      </header>

      <Stepper t={t} />
      <Tabs t={t} tab={tab} upto={n} />

      {tab === 'findings' ? (
        <section aria-label="Findings">
          {t.findings.length ? (
            <>
              <p className="tab-lede muted small">Each finding is a request that got in on a copy of this deploy, worst first. Checks that did not get in are listed at the end, not raised.</p>
              {[...t.findings]
                .sort((a, b) => rankOf(a.id) - rankOf(b.id) || a.id.localeCompare(b.id))
                .map((f, i) => <FindingCard key={f.id} f={f} t={t} first={i === 0} />)}
            </>
          ) : (
            <p className="empty">
              {t.phase === 'clean' ? 'No attack got in, so there is nothing to fix.' : t.stalled ? 'The run stalled before the scan finished.' : 'The scan has not finished yet.'}
            </p>
          )}
          <ChecksTable t={t} />
        </section>
      ) : tab === 'activity' ? (
        <section aria-label="Activity">
          <Activity t={t} />
        </section>
      ) : (
        <section aria-label="Normal flows">
          <FlowsTab t={t} />
        </section>
      )}
      {t.active ? <AutoRefresh /> : null}
    </main>
  );
}
