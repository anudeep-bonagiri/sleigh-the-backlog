// Loads runs for the pages: live records through lib/runs.ts, plus the sample runs bundled in fixtures/.
// A sample is always reachable by its id and is always labeled as a sample.
import { getRun, hiddenRuns, listRuns } from '@/lib/runs';
import fixedSample from '@/fixtures/sample-run.json';
import askedSample from '@/fixtures/sample-blocked-run.json';
import stalledSample from '@/fixtures/sample-stalled-run.json';
import { buildTrace, type Trace } from './trace';

interface Sample {
  id: string;
  label: string;
  note: string;
  events: unknown[];
  listed: boolean; // linked from the home page
}

const runIdOf = (events: unknown[], fallback: string): string => {
  const first = events.find((e) => typeof (e as any)?.run === 'string') as { run: string } | undefined;
  return first?.run ?? fallback;
};

export const SAMPLES: Sample[] = [
  {
    id: runIdOf(askedSample, 'sample-asked'),
    label: 'one fix did not hold after 3 rounds',
    note: 'Written by hand in the shape of a live run, to show what happens when a fix does not hold. The fixer agent did not write these fixes and none of its links exist.',
    events: askedSample,
    listed: true,
  },
  {
    id: runIdOf(fixedSample, 'sample-fixed'),
    label: 'every fix held',
    note: 'Recorded from a dry run of the loop on a developer machine.',
    events: fixedSample,
    listed: true,
  },
  {
    id: runIdOf(stalledSample, 'sample-stalled'),
    label: 'a run that stalled',
    note: 'Written by hand in the shape of a live run whose worker stopped. It shows how a stalled run reads. None of its links exist.',
    events: stalledSample,
    listed: false,
  },
];
export const LISTED_SAMPLES = SAMPLES.filter((s) => s.listed);

const sampleTrace = (s: Sample, opts: { now?: number; upto?: number } = {}): Trace =>
  buildTrace(s.id, s.events, { sample: true, sampleNote: s.note, ...opts });

// upto: show only the first n records, as the run looked then.
export async function loadRun(id: string, opts: { upto?: number } = {}): Promise<Trace | null> {
  let run = null;
  try {
    run = await getRun(id);
  } catch (e) {
    console.error(`run ${id}: could not load records: ${(e as Error).message}`);
  }
  const sample = SAMPLES.find((s) => s.id === id);
  if (run && run.source !== 'sample') return buildTrace(run.id, run.events, opts);
  if (sample) return sampleTrace(sample, opts);
  return run ? buildTrace(run.id, run.events, { sample: true, ...opts }) : null;
}

export interface RunList {
  live: Trace[];
  samples: Trace[]; // the listed samples
  failed: boolean; // the live records could not be read
}

export async function loadRuns(): Promise<RunList> {
  let live: Trace[] = [];
  let failed = false;
  try {
    const hidden = hiddenRuns();
    const runs = await listRuns();
    live = runs.filter((r) => r.source !== 'sample' && !hidden.has(r.id)).map((r) => buildTrace(r.id, r.events));
  } catch (e) {
    failed = true;
    console.error(`runs: could not load records: ${(e as Error).message}`);
  }
  live.sort((a, b) => (b.startMs ?? 0) - (a.startMs ?? 0));
  return { live, samples: LISTED_SAMPLES.map((s) => sampleTrace(s)), failed };
}

// A run id carries its start time (rYYYYMMDD-HHMM-xxxx, UTC). Used to tell "just queued, no record yet"
// from "no such run".
export function runIdTime(id: string): number | null {
  const m = /^r(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})-[a-z0-9]+$/.exec(id);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return Number.isFinite(t) ? t : null;
}
