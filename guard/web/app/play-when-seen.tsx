'use client';
// Plays a section's build-in once, when a third of it is on screen. Without JavaScript nothing is
// hidden: the section only hides its parts after this marks it "armed".
import { useEffect, useRef, useState, type ReactNode } from 'react';

export function PlayWhenSeen({ id, className, label, children }: { id?: string; className: string; label?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [state, setState] = useState('');
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setState('armed');
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) { setState('armed play'); io.disconnect(); }
    }, { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <section ref={ref} id={id} aria-label={label} className={`${className} ${state}`.trim()}>{children}</section>;
}
