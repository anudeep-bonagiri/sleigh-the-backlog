// The status system: a small dot and a word, one meaning per colour (see Tone in trace.ts), and the
// outlined chips for a check's severity and CWE. Filled badges are only for the two attack verdicts.
import type { ReactNode } from 'react';
import { checkMeta } from '@/lib/checks';
import { LocalTime } from './local-time';
import type { Status } from './trace';

export function StatusDot({ s, plain = false }: { s: Status; plain?: boolean }) {
  return (
    <span className={`status s-${s.tone}`}>
      <span className="dot" aria-hidden="true" />
      <span className="status-word">{s.word}</span>
      {!plain && (s.detail || s.at) ? (
        <span className="status-detail">
          {s.detail ? `, ${s.detail}` : ''}
          {s.at ? <> at <LocalTime ms={s.at} mode="clock" /></> : null}
        </span>
      ) : null}
    </span>
  );
}

export function Chip({ children, mono = false, title }: { children: ReactNode; mono?: boolean; title?: string }) {
  return <span className={`chip${mono ? ' chip-mono' : ''}`} title={title}>{children}</span>;
}

// Severity and CWE of one check, from lib/checks.ts.
export function CheckChips({ id }: { id?: string }) {
  const c = checkMeta(id);
  if (!c) return null;
  return (
    <>
      <Chip title={`Severity of check ${c.id}`}>{c.severity}</Chip>
      <Chip mono title={c.cweName}>{c.cwe}</Chip>
    </>
  );
}
