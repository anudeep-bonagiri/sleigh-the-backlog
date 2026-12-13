// /runs/<id>/map: one run drawn as a security map, from the route that leaked to the pull request that
// closes it. Built only from the run's records, the same Trace the run page uses.
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NAME } from '@/lib/brand';
import { mapRows } from '@/lib/map';
import { AutoRefresh } from '../../../auto-refresh';
import { loadRun, runIdTime } from '../../../run-data';
import { SourceNotes } from '../../../run-view';
import { TARGET } from '../../../site';
import { StatusDot } from '../../../status';
import { runStatus } from '../../../trace';
import { Graph, Legend, List, Tasks } from './graph';
import './map.css';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return { title: `Security map, run ${id} | ${NAME}` };
}

function Crumbs({ id }: { id: string }) {
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      <Link href="/">{TARGET.name}</Link>
      <span aria-hidden="true">/</span>
      <Link href="/#runs">Runs</Link>
      <span aria-hidden="true">/</span>
      <Link href={`/runs/${id}`} className="mono-id">{id}</Link>
      <span aria-hidden="true">/</span>
      <span aria-current="page">Map</span>
    </nav>
  );
}

function Head({ id, children }: { id: string; children?: React.ReactNode }) {
  return (
    <header className="smap-head">
      <Crumbs id={id} />
      <h1>Security map</h1>
      <p className="lede smap-lede">Built from this run&apos;s records. Each line is one hole, from the route that leaked to the pull request that closes it.</p>
      {children}
    </header>
  );
}

export default async function MapPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = await loadRun(id);
  if (!t) {
    const idTime = runIdTime(id);
    if (idTime === null || Math.abs(Date.now() - idTime) >= 20 * 60_000) notFound();
    return (
      <main className="wrap page smap-page">
        <Head id={id}>
          <p className="meta"><StatusDot s={{ tone: 'grey', word: 'Queued', detail: 'waiting for the scanner to claim the task' }} /></p>
        </Head>
        <p className="empty">No records for this run yet, so there is nothing to draw. This page refreshes on its own.</p>
        <AutoRefresh />
      </main>
    );
  }
  const rows = mapRows(t);
  const live = !t.sample && !t.dryRun;
  return (
    <main className="wrap page smap-page">
      <Head id={t.id}>
        <p className="meta">
          <StatusDot s={runStatus(t)} />
          {t.sample ? <span className="chip">Sample</span> : t.dryRun ? <span className="chip">Dry run</span> : null}
          <Link href={`/runs/${t.id}`}>Back to the run</Link>
        </p>
        {t.active ? <p className="meta small">Live. This page refreshes every 5 seconds.</p> : null}
        <SourceNotes trace={t} />
      </Head>

      {rows.length ? (
        <section className="smap" aria-label="Security map">
          <Graph rows={rows} live={live} />
          <List rows={rows} live={live} />
          <Legend rows={rows} />
        </section>
      ) : (
        <p className="empty">
          {t.stalled ? 'The run stalled before the scan finished, so there is nothing to draw.' : 'The scan has not finished yet, so there is nothing to draw.'}
        </p>
      )}
      <Tasks rows={rows} t={t} />
      {t.active ? <AutoRefresh /> : null}
    </main>
  );
}
