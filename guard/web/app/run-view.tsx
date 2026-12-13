// Shared pieces of the run pages: verdict pills, evidence panels, flow lists, diffs and timeline steps.
import type { ReactNode } from 'react';
import { CopyButton } from './copy-button';
import { LocalTime } from './local-time';
import { boardThreadUrl } from './site';
import { alignProbes, flowCount, offset, probeResult, probesOf, type Flow, type Obs, type Probe, type Trace } from './trace';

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

// ---------- evidence: every request an attack sent ----------
function Result({ attackId, p, missing }: { attackId?: string; p?: Probe; missing: string }) {
  if (!p) return <span className="muted">{missing}</span>;
  const r = probeResult(attackId, p);
  return (
    <span className={r.gotIn === true ? 'res in' : r.gotIn === false ? 'res out' : 'res'}>
      {r.text}
      {p.contentType ? <span className="ctype">{p.contentType.split(';')[0]}</span> : null}
    </span>
  );
}

// Response bodies stay folded: they are raw JSON or HTML and make the page long on a phone.
function Bodies({ rows }: { rows: { label: string; p?: Probe }[] }) {
  const shown = rows.filter((r) => r.p?.snippet);
  if (!shown.length) return null;
  return (
    <details className="fold">
      <summary>Response bodies ({shown.length})</summary>
      <dl className="bodies">
        {shown.map((r, i) => (
          <div key={i}>
            <dt>{r.label}</dt>
            <dd className="mono">{r.p!.snippet}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

// One attack result: each request it sent and what came back.
export function ProbeList({ attackId, obs }: { attackId?: string; obs: Obs | null }) {
  const { probes } = probesOf(obs);
  if (!probes.length) return <p className="muted small">No evidence was recorded.</p>;
  return (
    <>
      <table className="probes one">
        <thead>
          <tr>
            <th scope="col">Request</th>
            <th scope="col">Result</th>
          </tr>
        </thead>
        <tbody>
          {probes.map((p, i) => (
            <tr key={i} className={p.gotIn === true ? 'in' : undefined}>
              <td className="mono req">{p.request ?? 'request not recorded'}</td>
              <td><Result attackId={attackId} p={p} missing="not recorded" /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <Bodies rows={probes.map((p) => ({ label: p.request ?? 'request', p }))} />
    </>
  );
}

// Before and after, lined up by request. A request one side did not send reads "not sent"; when a side
// comes from an older record that kept only one request, it reads "not recorded".
export function ProbeTable({ attackId, before, after, afterLabel }: { attackId?: string; before: Obs | null; after: Obs | null; afterLabel: string }) {
  const b = probesOf(before);
  const a = probesOf(after);
  const rows = alignProbes(b.probes, a.probes);
  if (!rows.length) return <p className="muted small">No evidence was recorded.</p>;
  return (
    <>
      <table className="probes">
        <thead>
          <tr>
            <th scope="col">Request</th>
            <th scope="col">Before the fix</th>
            <th scope="col">{afterLabel}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={r.after?.gotIn === true ? 'in' : undefined}>
              <td className="mono req">{r.request}</td>
              <td data-label="Before"><Result attackId={attackId} p={r.before} missing={b.partial ? 'not recorded' : 'not sent'} /></td>
              <td data-label="After"><Result attackId={attackId} p={r.after} missing={a.partial ? 'not recorded' : 'not sent'} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <Bodies
        rows={rows.flatMap((r) => [
          { label: `Before: ${r.request}`, p: r.before },
          { label: `After: ${r.request}`, p: r.after },
        ])}
      />
    </>
  );
}

// ---------- normal flows (smoke checks) ----------
export function Flows({ flows, label }: { flows: Flow[] | null; label: string }) {
  const count = flowCount(flows);
  if (!flows || !count) return <p className="muted small">{label}: not recorded.</p>;
  if (!count.total) return <p className="muted small">{label}: none ran.</p>;
  const failed = count.total - count.ok;
  return (
    <details className="flows fold" open={failed > 0}>
      <summary className="flows-head">
        {label}: <strong className={failed ? 'hot' : undefined}>{count.ok} of {count.total} pass</strong>
      </summary>
      <ul>
        {flows.map((f, i) => (
          <li key={`${i}-${f.name}`} className={f.ok ? undefined : 'bad'}>
            <span className="flow-ok">{f.ok ? 'ok' : 'failed'}</span>
            <span className="flow-name">{f.name}</span>
            {f.detail ? <span className="mono flow-detail">{f.detail}</span> : null}
          </li>
        ))}
      </ul>
    </details>
  );
}

// ---------- diff ----------
const DIFF_MAX_LINES = 400;
const DIFF_OPEN_LINES = 40; // a diff this short shows open, a longer one starts folded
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
export function Diff({ text, title = 'Diff' }: { text: string; title?: string }) {
  const lines = diffLines(text);
  const shown = lines.slice(0, DIFF_MAX_LINES);
  const added = lines.filter((l) => l.cls === 'd-add').length;
  const removed = lines.filter((l) => l.cls === 'd-del').length;
  return (
    <details className="fold diff-fold" open={lines.length <= DIFF_OPEN_LINES}>
      <summary>
        {title}: {added} {added === 1 ? 'line' : 'lines'} added, {removed} removed
      </summary>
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
    </details>
  );
}

// ---------- links that may be stand-ins ----------
// A value from a dry run or a sample is printed, never linked: it points at nothing.
export function MaybeLink({ href, real, children }: { href?: string; real: boolean; children?: ReactNode }) {
  if (!href) return null;
  if (!real) return <span className="standin">{children ?? href}</span>;
  return <a target="_blank" rel="noopener noreferrer" href={href}>{children ?? href}</a>;
}

// A commit sha, linked when the commit was pushed.
export function Sha({ sha, href }: { sha: string; href?: string }) {
  const short = sha.slice(0, 7);
  return href ? <a target="_blank" rel="noopener noreferrer" href={href} className="mono-id">{short}</a> : <span className="mono-id">{short}</span>;
}

// ---------- timeline ----------
export const WHO: Record<string, string> = {
  intake: 'Turns a deploy into a scan task on the Board.',
  scanner: 'Board profile. Attacks a copy of the deploy.',
  fixer: 'Board profile. A Factory Droid with edit-only tools.',
  checker: 'Plain code, no model. Runs under the claim the fixer holds.',
  reviewer: 'Board profile. A read-only Factory Droid.',
  publisher: 'Pushes the branch and opens the draft pull request. It cannot merge.',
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

// A Board task id the owner can look up: copy it, or run the command. A dry-run id was never posted,
// so it is printed as a stand-in. A sample's ids are never linked.
export function TaskRef({ id, standIn = false, sample = false }: { id: string; standIn?: boolean; sample?: boolean }) {
  if (standIn) {
    return (
      <p className="task-id">
        Board task <span className="id">{id}</span> <span className="muted">(stand-in, never posted to the Board)</span>
      </p>
    );
  }
  const href = sample ? undefined : boardThreadUrl(id);
  return (
    <div className="task-id">
      <span>
        Board task {href ? <a className="id" target="_blank" rel="noopener noreferrer" href={href}>{id}</a> : <span className="id">{id}</span>} <CopyButton text={id} label="Copy id" />
      </span>
      <code className="cmd">vercel board read {id}</code>
    </div>
  );
}

export function Step({
  who,
  ms,
  trace,
  title,
  task,
  taskStandIn,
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
  taskStandIn?: boolean;
  tone?: 'hot';
  ghost?: boolean; // not a recorded event: a missing record, or the owner's next step
  note?: ReactNode;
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
        {task ? <TaskRef id={task} standIn={taskStandIn ?? trace.dryRun} sample={trace.sample} /> : null}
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
  if (trace.replay) {
    notes.push(
      <>
        <strong>Replay.</strong> Showing the first {trace.replay.shown} of {trace.replay.total} records, as the run looked then.{' '}
        <a href={`/runs/${trace.id}`}>Show the whole run</a>.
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
