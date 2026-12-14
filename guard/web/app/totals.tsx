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

// Whole numbers count up from 0 on load (CSS only, see .count in globals.css); the real value is in the text for screen readers.
function Tile({ label, tone, value, n }: { label: string; tone?: 'green' | 'amber'; value: string; n?: number }) {
  return (
    <div className="tile">
      <dt className={`tile-label${tone ? ` s-${tone}` : ''}`}>
        {tone ? <span className="dot" aria-hidden="true" /> : null}
        {label}
      </dt>
      <dd className="tile-num">
        {n === undefined ? value : (
          <>
            <span className="countup" style={{ '--to': n } as React.CSSProperties} aria-hidden="true" />
            <span className="sr-only">{value}</span>
          </>
        )}
      </dd>
    </div>
  );
}

export function TotalsStrip({ live }: { live: Trace[] }) {
  if (!live.length) return null;
  const t = totalsOf(live);
  return (
    <dl className="tiles" aria-label={`Totals across ${runs(t.runs)}`}>
      <Tile label="Holes found" value={String(t.distinct)} n={t.distinct} />
      <Tile label="Fixed" tone="green" value={String(t.fixed)} n={t.fixed} />
      <Tile label="Draft PRs" value={String(t.prs)} n={t.prs} />
      <Tile label="Needs you" tone="amber" value={String(t.asked)} n={t.asked} />
      <Tile label="Deploy to first PR" value={t.firstPr === null ? 'None yet' : `${t.firstPr.toFixed(1)} min`} />
    </dl>
  );
}
