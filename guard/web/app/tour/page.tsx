// /tour: the latest run as a scroll-driven 3D cutaway workshop, one room per step.
// Everything it shows comes from the run record (app/workshop/data.ts).
import Link from 'next/link';
import { NAME } from '@/lib/brand';
import { listRuns } from '@/lib/runs';
import Workshop from '../workshop/workshop';
import { toWorkshop } from '../workshop/data';

export const dynamic = 'force-dynamic';

export default async function Tour() {
  const latest = (await listRuns())[0];
  if (!latest) {
    return (
      <main className="wrap">
        <h1>No run to walk through yet</h1>
        <p className="muted">
          <Link href="/">Back to the home page</Link> to run a scan on the demo shop.
        </p>
      </main>
    );
  }
  return (
    <Workshop data={toWorkshop(latest)} name={NAME}>
      <p className="small">
        <Link href="/">See the proof and every run</Link>
      </p>
    </Workshop>
  );
}
