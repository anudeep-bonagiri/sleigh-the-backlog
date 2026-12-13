import Link from 'next/link';
import { NAME } from '@/lib/brand';
import { listRuns } from '@/lib/runs';
import { RunHeader, SourceNote } from './run-view';

export const dynamic = 'force-dynamic';

function scanMessage(q?: string) {
  if (!q) return null;
  if (q === 'dry-run') return 'Dry run: the scan task was logged, not posted.';
  if (q.startsWith('wait-')) return `One scan per 5 minutes. Try again in ${q.slice(5)} seconds.`;
  if (q.startsWith('queued-')) return `Scan queued as run ${q.slice(7)}. It shows up below when the worker picks it up.`;
  return null;
}

export default async function Home({ searchParams }: { searchParams: Promise<{ scan?: string }> }) {
  const { scan } = await searchParams;
  const runs = await listRuns();
  const latest = runs[0];
  return (
    <main>
      <h1>{NAME}</h1>
      <p className="lede">
        Every time your Vercel app deploys, {NAME} attacks a copy of it. What gets in goes to a Factory Droid that writes the
        fix; the same attack runs again, and you get a draft pull request to merge.
      </p>
      <form method="post" action="/api/try" className="row">
        <button type="submit">Scan now</button>
        <span className="muted" style={{ fontSize: 14 }}>Scans the sample app elf-orders (fake data). One scan per 5 minutes.</span>
      </form>
      {scanMessage(scan) ? <p className="note">{scanMessage(scan)}</p> : null}

      {latest ? (
        <>
          <h2>
            Latest run: <Link href={`/runs/${latest.id}`}>{latest.id}</Link>{' '}
            <span className="muted" style={{ fontWeight: 400, fontSize: 15 }}>{new Date(latest.startedAt).toUTCString()}</span>
          </h2>
          <SourceNote run={latest} />
          <RunHeader run={latest} />
          <p><Link href={`/runs/${latest.id}`}>Full timeline of this run</Link></p>
        </>
      ) : (
        <p className="note">No runs yet.</p>
      )}

      <h2>How a run works</h2>
      <ol className="steps">
        <li>A deploy finishes. A scan task lands on a private Vercel Board channel.</li>
        <li>The scanner boots that commit in a Vercel Sandbox and runs fixed attacks and the app&apos;s normal flows.</li>
        <li>Each attack that got in becomes a fix task. A Factory Droid with edit-only tools writes the smallest fix.</li>
        <li>Plain code attacks the fixed build again. A second, read-only Droid checks the diff against the evidence.</li>
        <li>Still getting in: another round, up to 3, then it asks the owner. Fixed: branch, Preview, draft PR. A person merges.</li>
      </ol>

      {runs.length > 1 ? (
        <>
          <h2>Earlier runs</h2>
          <table>
            <thead><tr><th>Run</th><th>Got in before</th><th>After</th><th>Deploy to first PR</th></tr></thead>
            <tbody>
              {runs.slice(1, 20).map((r) => (
                <tr key={r.id}>
                  <td><Link href={`/runs/${r.id}`} className="mono">{r.id}</Link></td>
                  <td>{r.gotInBefore} of {r.applicable}</td>
                  <td>{r.gotInAfter} of {r.applicable}</td>
                  <td>{r.minutesToFirstPr === null ? '-' : `${r.minutesToFirstPr} min`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
      <footer>Fake data only. Built for Sleigh the Backlog (Vercel x Factory), Dec 13 2026.</footer>
    </main>
  );
}
