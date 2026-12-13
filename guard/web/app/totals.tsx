// The totals strip on the home page: one row of counts across every live run. Samples are never counted
// and hidden runs are already left out by loadRuns. Every number is summed from the run records.
import type { Trace } from './trace';

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const runs = (n: number) => `${n} ${n === 1 ? 'run' : 'runs'}`;

export interface Totals {
  runs: number;
  found: number;
  fixed: number;
  prs: number;
  asked: number;
  firstPr: number | null; // minutes, median over runs that opened one
  firstPrRuns: number;
  distinct: number; // distinct holes: one per check that got in, however many scans found it
}

export function totalsOf(live: Trace[]): Totals {
  const prUrls = new Set<string>();
  for (const t of live) for (const f of t.findings) if (f.ship?.real && f.ship.pr) prUrls.add(f.ship.pr.replace(/\/+$/, ''));
  const firstPrs = live.map((t) => t.minutesToFirstPr).filter((m): m is number => m !== null);
  return {
    runs: live.length,
    found: live.reduce((n, t) => n + t.gotIn, 0),
    distinct: new Set(live.flatMap((t) => t.findings.map((f) => f.id))).size,
    fixed: live.reduce((n, t) => n + t.fixed, 0),
    prs: prUrls.size,
    asked: live.reduce((n, t) => n + t.asked, 0),
    firstPr: median(firstPrs),
    firstPrRuns: firstPrs.length,
  };
}

function Tile({ label, tone, value, sub }: { label: string; tone?: 'green' | 'amber'; value: string; sub: string }) {
  return (
    <div className="tile">
      <dt className={`tile-label${tone ? ` s-${tone}` : ''}`}>
        {tone ? <span className="dot" aria-hidden="true" /> : null}
        {label}
      </dt>
      <dd className="tile-num">{value}</dd>
      <dd className="tile-sub">{sub}</dd>
    </div>
  );
}

export function TotalsStrip({ live }: { live: Trace[] }) {
  if (!live.length) return null;
  const t = totalsOf(live);
  const across = `across ${runs(t.runs)}`;
  return (
    <dl className="tiles" aria-label={`Totals across ${runs(t.runs)}`}>
      <Tile label="Holes found" value={String(t.distinct)} sub={t.found > t.distinct ? `got in ${t.found} times ${across}` : across} />
      <Tile label="Fixes that held" tone="green" value={String(t.fixed)} sub="re-attacked and reviewed" />
      <Tile label="Draft pull requests" value={String(t.prs)} sub="opened by the loop" />
      <Tile label="Needs you" tone="amber" value={String(t.asked)} sub={t.asked ? 'waiting for an answer' : 'nothing waiting'} />
      <Tile
        label="Median first PR"
        value={t.firstPr === null ? 'None yet' : `${t.firstPr.toFixed(1)} min`}
        sub={t.firstPrRuns ? `deploy to pull request, ${runs(t.firstPrRuns)}` : 'no pull request yet'}
      />
    </dl>
  );
}
