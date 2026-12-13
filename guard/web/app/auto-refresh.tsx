'use client';

// Re-reads the page's records while a run is still moving. Stops when the tab is hidden and after a while.
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export function AutoRefresh({ everyMs = 5000, forMinutes = 40 }: { everyMs?: number; forMinutes?: number }) {
  const router = useRouter();
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > forMinutes * 60_000) {
        clearInterval(timer);
        return;
      }
      if (document.visibilityState === 'visible') router.refresh();
    }, everyMs);
    return () => clearInterval(timer);
  }, [router, everyMs, forMinutes]);
  return null;
}
