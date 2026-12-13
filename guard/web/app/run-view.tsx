// Shared pieces of the run pages: verdict pills, evidence panels, flow lists, diffs and timeline steps.
import type { ReactNode } from 'react';
import { LocalTime } from './local-time';
import { flowCount, offset, type Evidence, type Flow, type Obs, type Trace } from './trace';

// ---------- verdicts ----------
export function Verdict({ gotIn, again = false, big = false }: { gotIn: boolean | null | undefined; again?: boolean; big?: boolean }) {
  const size = big ? ' big' : '';
  if (gotIn === true) return <span className={`pill in${size}`}>{again ? 'Still got in' : 'Got in'}</span>;
  if (gotIn === false) return <span className={`pill out${size}`}>Blocked</span>;
  return <span className={`pill wait${size}`}>No result</span>;
}

export function ObsVerdict({ obs, again = false }: { obs: Obs; again?: boolean }) {
  if (!obs.applicable) return <span className="pill na">Not applicable</span>;
  return <Verdict gotIn={obs.gotIn} again={again} />;
}

// ---------- evidence ----------
export function EvidenceLines({ evidence }: { evidence: Evidence }) {
  const { request, status, snippet } = evidence;
  if (!request && !status && !snippet) return <p className="muted small">No evidence was recorded.</p>;
  return (
    <dl className="ev">
      <dt>Request</dt>
      <dd className="mono">{request ?? 'not recorded'}</dd>
      <dt>Status</dt>
      <dd className="mono">{status ?? 'not recorded'}</dd>
      <dt>Response</dt>
      <dd className="mono">{snippet ?? 'not recorded'}</dd>
    </dl>
  );
}

// One half of a before and after pair.
export function Side({ label, obs, again = false, empty }: { label: string; obs: Obs | null; again?: boolean; empty?: string }) {
  return (
    <div className={`side${obs?.gotIn === true ? ' in' : ''}`}>
      <div className="side-head">
        <span className="label">{label}</span>
        {obs ? <Verdict gotIn={obs.gotIn} again={again} /> : <span className="pill wait">Not yet</span>}
      </div>
      {obs ? <EvidenceLines evidence={obs.evidence} /> : <p className="muted small">{empty ?? 'Not recorded.'}</p>}
    </div>
  );
}

// ---------- normal flows (smoke checks) ----------
export function Flows({ flows, label }: { flows: Flow[] | null; label: string }) {
  const count = flowCount(flows);
  if (!flows || !count) return <p className="muted small">{label}: not recorded.</p>;
  if (!count.total) return <p className="muted small">{label}: none ran.</p>;
  const failed = count.total - count.ok;
  return (
    <div className="flows">
      <p className="flows-head">
        {label}: <strong className={failed ? 'hot' : undefined}>{count.ok} of {count.total} pass</strong>
      </p>
      <ul>
        {flows.map((f, i) => (
          <li key={`${i}-${f.name}`} className={f.ok ? undefined : 'bad'}>
            <span className="flow-ok">{f.ok ? 'ok' : 'failed'}</span>
            <span className="flow-name">{f.name}</span>
            {f.detail ? <span className="mono flow-detail">{f.detail}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- diff ----------
const DIFF_MAX_LINES = 400;
interface DiffLine {
  cls?: 'd-file' | 'd-hunk' | 'd-add' | 'd-del';
  text: string;
}
// One header line per file instead of git's four, then the hunks as they are.
function diffLines(text: string): DiffLine[] {
  const raw = text.replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n');
  const out: DiffLine[] = [];
  let header = false; // between a file's "diff --git" line and its first hunk
  for (let i = 0; i < raw.length; i++) {
    const line = raw[i];
    const git = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
    if (git) {
      header = true;
      out.push({ cls: 'd-file', text: git[2] });
    } else if (line.startsWith('@@')) {
      header = false;
      out.push({ cls: 'd-hunk', text: line });
    } else if (header) {
      if (/^(new file|deleted file|rename |Binary )/.test(line)) out.push({ cls: 'd-hunk', text: line });
    } else if (line.startsWith('--- ') && raw[i + 1]?.startsWith('+++ ')) {
      out.push({ cls: 'd-file', text: raw[i + 1].slice(4).replace(/^b\//, '') });
      i++;
    } else {
      out.push({ cls: line.startsWith('+') ? 'd-add' : line.startsWith('-') ? 'd-del' : undefined, text: line });
    }
  }
  return out;
}
export function Diff({ text }: { text: string }) {
  const lines = diffLines(text);
  const shown = lines.slice(0, DIFF_MAX_LINES);
  return (
    <>
      <pre className="diff">
        <code>
          {shown.map((line, i) => (
            <span key={i} className={line.cls}>
              {line.text || ' '}
            </span>
          ))}
        </code>
      </pre>
      {lines.length > shown.length ? (
        <p className="muted small">Showing the first {shown.length} of {lines.length} lines.</p>
      ) : null}
    </>
  );
}

// ---------- links that may be stand-ins ----------
// A value from a dry run or a sample is printed, never linked: it points at nothing.
export function MaybeLink({ href, real, children }: { href?: string; real: boolean; children?: ReactNode }) {
  if (!href) return null;
  if (!real) return <span className="standin">{children ?? href}</span>;
  return <a href={href}>{children ?? href}</a>;
}

// ---------- timeline ----------
export const WHO: Record<string, string> = {
  intake: 'Board profile. Turns a deploy into a scan task.',
  scanner: 'Board profile. Attacks a copy of the deploy.',
  fixer: 'Board profile. A Factory Droid with edit-only tools.',
  checker: 'Plain code, no model. Runs under the claim the fixer holds.',
  reviewer: 'Board profile. A read-only Factory Droid.',
  owner: 'The person who owns the app.',
};

export function When({ ms, t0 }: { ms: number | null; t0: number | null }) {
  const off = offset(ms, t0);
  if (ms === null) return null;
  return (
    <span className="when">
      {off ? <span className="off">{off}</span> : null}
      <LocalTime ms={ms} mode="time" />
    </span>
  );
}

export function Step({
  who,
  ms,
  trace,
  title,
  task,
  tone,
  ghost = false,
  note,
  children,
}: {
  who: string;
  ms?: number | null;
  trace: Trace;
  title: ReactNode;
  task?: string;
  tone?: 'hot';
  ghost?: boolean; // not a recorded event: a missing record, or the owner's next step
  note?: string;
  children?: ReactNode;
}) {
  return (
    <li className={`step${ghost ? ' ghost' : ''}`}>
      <div className="step-meta">
        <span className="who" title={WHO[who]}>{who}</span>
        {note ? <span className="when">{note}</span> : <When ms={ms ?? null} t0={trace.t0} />}
      </div>
      <div className="step-body">
        <h4 className={tone === 'hot' ? 'hot' : undefined}>{title}</h4>
        {task ? (
          <p className="task-id">
            Board task <span className="id">{task}</span>
          </p>
        ) : null}
        {children}
      </div>
    </li>
  );
}

// A label and value list for the small facts of a step.
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  const shown = rows.filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== false);
  if (!shown.length) return null;
  return (
    <dl className="facts">
      {shown.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

// ---------- notes about where the records came from ----------
export function SourceNotes({ trace }: { trace: Trace }) {
  const notes: ReactNode[] = [];
  if (trace.sample) {
    notes.push(
      <>
        <strong>Sample run, not a live one.</strong> {trace.sampleNote ?? 'Example records bundled with the site.'} Links in a sample are printed, not clickable.
      </>,
    );
  }
  if (trace.dryRun) {
    notes.push(
      <>
        <strong>Dry run.</strong> Nothing was written to the Board, pushed, or opened as a pull request. Task ids and links are stand-ins.
      </>,
    );
  }
  if (trace.fakeDroid) {
    notes.push(
      <>
        <strong>Stand-in fixer.</strong> A test script made these changes, not a Droid.
      </>,
    );
  }
  if (!notes.length) return null;
  return (
    <div className="note">
      {notes.map((n, i) => (
        <p key={i}>{n}</p>
      ))}
    </div>
  );
}
