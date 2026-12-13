'use client';

// A time in the reader's own time zone. The server and the first client render print UTC, so the
// markup matches; the local time replaces it once the page is live.
import { useEffect, useState } from 'react';

type Mode = 'datetime' | 'time' | 'clock' | 'day';

function format(ms: number, mode: Mode, timeZone?: string): string {
  const opts: Intl.DateTimeFormatOptions =
    mode === 'datetime'
      ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }
      : mode === 'clock'
        ? { hour: 'numeric', minute: '2-digit' }
        : mode === 'day'
          ? { month: 'short', day: 'numeric' }
        : { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' };
  try {
    return new Intl.DateTimeFormat('en-US', { ...opts, timeZone }).format(ms);
  } catch {
    return new Date(ms).toISOString();
  }
}

export function LocalTime({ ms, mode = 'datetime' }: { ms: number | null; mode?: Mode }) {
  const [text, setText] = useState(() => (ms === null ? '' : format(ms, mode, 'UTC')));
  useEffect(() => {
    if (ms !== null) setText(format(ms, mode));
  }, [ms, mode]);
  if (ms === null) return null;
  return (
    <time dateTime={new Date(ms).toISOString()} suppressHydrationWarning>
      {text}
    </time>
  );
}
