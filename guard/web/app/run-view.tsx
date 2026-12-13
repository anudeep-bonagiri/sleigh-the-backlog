// Shared pieces of the run pages: verdict badges, the before and after table, flows, diffs, links that
// may be stand-ins, reviewer text and the notes about where records came from.
import type { ReactNode } from 'react';
import { splitRequest } from '@/lib/proof';
import { CopyButton } from './copy-button';
import { boardThreadUrl } from './site';
import { alignProbes, flowCount, notTested, probeResult, probesOf, type Flow, type Obs, type Probe, type Trace } from './trace';

// ---------- verdicts: the only filled badges ----------
export function Verdict({ gotIn, again = false }: { gotIn: boolean | null | undefined; again?: boolean }) {
  if (gotIn === true) return <span className="badge got-in">{again ? 'Still got in' : 'Got in'}</span>;
  if (gotIn === false) return <span className="badge blocked">Blocked</span>;
  return <span className="muted small">No result</span>;
}

export function ObsVerdict({ obs, again = false }: { obs: Obs; again?: boolean }) {
  if (!obs.applicable) return <span className="muted small">{notTested(obs.id)}</span>;
  return <Verdict gotIn={obs.gotIn} again={again} />;
}

// ---------- evidence: every request an attack sent ----------
function Result({ attackId, p, missing }: { attackId?: string; p?: Probe; missing: string }) {
  if (!p) return <span className="muted">{missing}</span>;
  const r = probeResult(attackId, p);
  const [status, ...rest] = r.text.split(', ');
  const numeric = /^\d{3}$/.test(status);
  return (
    <span className={r.gotIn === true ? 'res in' : 'res'}>
      {numeric ? <code className="res-code">{status}</code> : null}
      <span>{numeric ? rest.join(', ') : r.text}</span>
    </span>
  );
}

// The request cell: method and path in mono, the plain-English part ("signed in as bob; order belongs to
// alice") in the text face under it.
function ReqCell({ request }: { request: string }) {
  const r = splitRequest(request);
  return (
    <td className="req">
      <code className="req-code">{r.code}</code>
      {r.note ? <span className="req-note">{r.note}</span> : null}
    </td>
  );
}

// Response bodies stay folded: they are raw JSON or HTML and make the page long on a phone.
export function Bodies({ rows }: { rows: { label: string; p?: Probe }[] }) {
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
            <tr key={i}>
              <ReqCell request={p.request ?? 'request not recorded'} />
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
export function ProbeTable({
  attackId,
  before,
  after,
  afterLabel,
  bodies = true,
  missingAfter,
}: {
  attackId?: string;
  before: Obs | null;
  after: Obs | null;
  afterLabel: string;
  bodies?: boolean;
  missingAfter?: string; // what an After cell says when this run never re-attacked
}) {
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
            <tr key={i}>
              <ReqCell request={r.request} />
              <td data-label="Before"><Result attackId={attackId} p={r.before} missing={b.partial ? 'not recorded' : 'not sent'} /></td>
              <td data-label="After"><Result attackId={attackId} p={r.after} missing={!after && missingAfter ? missingAfter : a.partial ? 'not recorded' : after ? 'not sent' : 'not re-attacked yet'} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {bodies ? (
        <Bodies
          rows={rows.flatMap((r) => [
            { label: `Before: ${r.request}`, p: r.before },
            { label: `After: ${r.request}`, p: r.after },
          ])}
        />
      ) : null}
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
      <summary>
        {label}: <strong>{count.ok} of {count.total} pass</strong>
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

// ---------- diff: unified, a header per file, tinted rows ----------
const DIFF_MAX_LINES = 400;
interface DiffLine {
  cls?: 'd-hunk' | 'd-add' | 'd-del';
  text: string;
}
interface DiffFile {
  path: string;
  lines: DiffLine[];
}
// One header per file instead of git's four lines, then the hunks as they are.
function diffFiles(text: string): DiffFile[] {
  const raw = text.replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n');
  const files: DiffFile[] = [];
  let cur: DiffFile | null = null;
  let header = false; // between a file's "diff --git" line and its first hunk
  const open = (path: string) => files.push((cur = { path, lines: [] }));
  for (let i = 0; i < raw.length; i++) {
    const line = raw[i];
    const git = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
    if (git) {
      header = true;
      open(git[2]);
    } else if (line.startsWith('@@')) {
      header = false;
      if (!cur) open('changes');
      cur!.lines.push({ cls: 'd-hunk', text: line });
    } else if (header) {
      if (/^(new file|deleted file|rename |Binary )/.test(line)) cur!.lines.push({ cls: 'd-hunk', text: line });
    } else if (line.startsWith('--- ') && raw[i + 1]?.startsWith('+++ ')) {
      open(raw[i + 1].slice(4).replace(/^b\//, ''));
      i++;
    } else {
      if (!cur) open('changes');
      cur!.lines.push({ cls: line.startsWith('+') ? 'd-add' : line.startsWith('-') ? 'd-del' : undefined, text: line });
    }
  }
  return files;
}
export function Diff({ text }: { text: string }) {
  const files = diffFiles(text);
  let budget = DIFF_MAX_LINES;
  const total = files.reduce((n, f) => n + f.lines.length, 0);
  return (
    <div className="diff">
      {files.map((f, i) => {
        const shown = f.lines.slice(0, Math.max(0, budget));
        budget -= shown.length;
        const added = f.lines.filter((l) => l.cls === 'd-add').length;
        const removed = f.lines.filter((l) => l.cls === 'd-del').length;
        return (
          <div key={i} className="diff-file">
            <p className="diff-path">
              <code>{f.path}</code>
              <span className="diff-count"><span className="plus">+{added}</span> <span className="minus">-{removed}</span></span>
            </p>
            {shown.length ? (
              <pre className="diff-body">
                <code>
                  {shown.map((line, j) => (
                    <span key={j} className={line.cls}>
                      {line.text || ' '}
                    </span>
                  ))}
                </code>
              </pre>
            ) : null}
          </div>
        );
      })}
      {total > DIFF_MAX_LINES ? <p className="muted small diff-more">Showing the first {DIFF_MAX_LINES} of {total} lines.</p> : null}
    </div>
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

// A Board task, once: "Board task <short id>" with one copy button for the whole id. The Board is private
// to the team, so the helper line says how the owner opens it. The id links only when BOARD_THREAD_URL is
// set. A dry-run id was never posted, so it is printed as a stand-in.
export const shortTask = (id: string) => (/^msg_[0-9a-f]{8}/i.test(id) ? id.slice(4, 12) : id);
export function BoardTask({ id, standIn = false, sample = false, help = true }: { id: string; standIn?: boolean; sample?: boolean; help?: boolean }) {
  const short = shortTask(id);
  if (standIn) {
    return (
      <span className="board-task">
        <span className="task-id">Board task <code className="id">{short}</code> <span className="muted">(stand-in, never posted)</span></span>
      </span>
    );
  }
  const href = sample ? undefined : boardThreadUrl(id);
  return (
    <span className="board-task">
      <span className="task-id">
        Board task {href ? <a className="id" target="_blank" rel="noopener noreferrer" href={href}>{short}</a> : <code className="id">{short}</code>}
        <CopyButton text={id} label="Copy" />
      </span>
      {help ? <span className="task-help muted">Private to the team. The owner opens it with <code>vercel board read {id}</code>.</span> : null}
    </span>
  );
}

// A label and value list for the small facts of a record.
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

// ---------- reviewer text ----------
// Text in backticks becomes code.
export function Inline({ text }: { text: string }) {
  const parts = text.split(/`([^`]+)`/);
  return <>{parts.map((p, i) => (i % 2 ? <code key={i}>{p}</code> : <span key={i}>{p}</span>))}</>;
}

// "1. Attack no longer gets in: GET ...: expected X; observed Y ("evidence")" in labelled lines.
function splitCheck(text: string): { head: string; expected?: string; observed?: string; quote?: string } {
  const m = /^(.*?):\s*expected\s+([\s\S]*?);\s*observed\s+([\s\S]*)$/i.exec(text);
  if (!m) return { head: text };
  let observed = m[3].trim();
  let quote: string | undefined;
  const q = /\s*\((["“][\s\S]*)\)\s*$/.exec(observed);
  if (q && q.index > 0) {
    quote = q[1].replace(/^["“]|["”]$/g, '');
    observed = observed.slice(0, q.index).trim();
  }
  return { head: m[1].trim(), expected: m[2].trim().replace(/\.$/, '') + '.', observed, quote };
}

const MARK: Record<string, string> = { PASS: 'passed', FAIL: 'failed', BLOCKED: 'needs you' };
export function ReviewLines({ lines }: { lines: { kind: string; result?: string; text: string }[] }) {
  if (!lines.length) return null;
  return (
    <ul className="review">
      {lines.map((l, i) => {
        if (l.kind === 'label') return <li key={i} className="plain"><strong>{l.text}</strong></li>;
        if (l.kind !== 'check') return <li key={i} className="plain"><Inline text={l.text} /></li>;
        const c = splitCheck(l.text);
        return (
          <li key={i}>
            <p className="review-head">
              <span className={`mark${l.result === 'PASS' ? '' : ' fail'}`}>{MARK[l.result ?? ''] ?? l.result?.toLowerCase()}</span> <Inline text={c.head} />
            </p>
            {c.expected ? (
              <dl className="review-eo">
                <div><dt>Expected</dt><dd><Inline text={c.expected} /></dd></div>
                <div><dt>Observed</dt><dd><Inline text={c.observed ?? ''} /></dd></div>
                {c.quote ? <div><dt>Evidence</dt><dd className="mono">{c.quote}</dd></div> : null}
              </dl>
            ) : null}
          </li>
        );
      })}
    </ul>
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
        <strong>Stand-in fixer.</strong> A test script made these changes, not the fixer agent.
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
