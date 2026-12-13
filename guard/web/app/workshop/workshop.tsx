'use client';
// Scroll-driven tour of the cutaway workshop. The page scrolls normally; a tall section pins the
// 3D canvas and turns scroll position into a camera "stop" (overview, five rooms, overview after).
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { WorkshopData } from './data';
import './workshop.css';

const Scene = dynamic(() => import('./scene'), { ssr: false, loading: () => null });

// Room names follow the home page's How it works (re-attack and review share the inspection room).
const STEPS = ['Boot copy', 'Attack', 'Fix', 'Re-attack and review', 'Pull request'];

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const m = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(m.matches);
    const on = () => setReduced(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return reduced;
}

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

const elapsed = (min: number) => (min < 1 ? `${Math.round(min * 60)} s` : `${min} min`);

function captions(d: WorkshopData, name: string): { title: string; body: ReactNode }[] {
  const gotIn = d.attacks.filter((a) => a.before);
  const fixes = d.attacks.filter((a) => a.fix);
  const reviewed = d.attacks.filter((a) => a.verdict);
  return [
    {
      title: `${name} attacks every deploy, so you don't find out from a leak`,
      body: <p>Scroll through the latest run, room by room. Each room is one step, showing what that run recorded.</p>,
    },
    {
      title: 'A deploy arrives',
      body: (
        <p>
          The sample shop elf-orders deployed{d.ref ? <> at <code>{d.ref.slice(0, 12)}</code></> : null}. A scan task lands on a
          private Vercel Board channel, and every hole found later gets its own card.
        </p>
      ),
    },
    {
      title: `${d.gotInBefore} of ${d.applicable} attacks got in`,
      body: (
        <>
          <p>The scanner boots that exact commit in a Vercel Sandbox and runs fixed attacks in plain code, with no model judging.</p>
          <ul className="ev">
            {gotIn.map((a) => (
              <li key={a.id}>
                <b>{a.id}</b> {a.title}
                {a.request ? <code>{a.request}{a.status ? ` → ${a.status}` : ''}</code> : null}
              </li>
            ))}
          </ul>
        </>
      ),
    },
    {
      title: 'A Factory Droid writes the smallest fix',
      body: fixes.length ? (
        <ul className="ev">
          {fixes.map((a) => (
            <li key={a.id}>
              <b>{a.id}</b> {a.fix}
              <span className="dim"> ({a.rounds} round{a.rounds === 1 ? '' : 's'})</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>Each hole becomes a fix task. A Droid with edit-only tools works on its own branch and never merges.</p>
      ),
    },
    {
      title: d.gotInAfter === 0 ? 'Attacked again: nothing gets in' : `Attacked again: ${d.gotInAfter} still get in`,
      body: (
        <>
          <p>
            The same attacks hit the fixed build{d.smokeAfter ? `, and ${d.smokeAfter.ok} of ${d.smokeAfter.total} normal flows still pass` : ''}.
            A second Droid, read-only, checks the diff against the evidence.
          </p>
          {reviewed.length ? (
            <ul className="ev">
              {reviewed.map((a) => (
                <li key={a.id}><b>{a.id}</b> reviewer: {a.verdict === 'skipped' ? 'skipped, the re-attack decided' : a.verdict}</li>
              ))}
            </ul>
          ) : null}
        </>
      ),
    },
    {
      title: `${d.prs} draft pull request${d.prs === 1 ? '' : 's'}${d.minutesToFirstPr !== null ? `, the first ${elapsed(d.minutesToFirstPr)} after the deploy` : ''}`,
      body: (
        <>
          <p>Each fix that holds ships as a branch, a Vercel Preview and a draft PR with the before and after. A person merges.</p>
          <ul className="ev">
            {d.attacks.filter((a) => a.pr).map((a) => (
              <li key={a.id}><b>{a.id}</b> <a href={a.pr}>Draft PR</a>{a.preview ? <> and <a href={a.preview}>Preview</a></> : null}</li>
            ))}
          </ul>
        </>
      ),
    },
    {
      title: `Before ${d.gotInBefore} of ${d.applicable}. After ${d.gotInAfter} of ${d.applicable}.`,
      body: (
        <p>
          {d.gotInAfter === 0
            ? 'The beams turned green: every hole was attacked again and blocked.'
            : `${d.gotInAfter} still get in, so their tasks wait for the owner.`}{' '}
          The full timeline is below.
        </p>
      ),
    },
  ];
}

export default function Workshop({ data, name, children }: { data: WorkshopData; name: string; children?: ReactNode }) {
  const section = useRef<HTMLElement>(null);
  const progress = useRef(0);
  const [stop, setStop] = useState(0);
  const [gl, setGl] = useState<boolean | null>(null);
  const reduced = useReducedMotion();
  const caps = captions(data, name);
  const stops = caps.length;

  // Stop rendering the 3D scene while the tour section is off screen.
  const [onScreen, setOnScreen] = useState(true);
  useEffect(() => setGl(hasWebGL()), []);
  useEffect(() => {
    const el = section.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting), { rootMargin: '200px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    const onScroll = () => {
      const el = section.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const span = el.offsetHeight - window.innerHeight;
      const p = Math.min(Math.max(-r.top / Math.max(span, 1), 0), 1) * (stops - 1);
      progress.current = p;
      setStop(Math.round(p));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [stops]);

  const jump = (i: number) => {
    const el = section.current;
    if (!el) return;
    const span = el.offsetHeight - window.innerHeight;
    window.scrollTo({ top: el.offsetTop + (span * i) / (stops - 1), behavior: reduced ? 'auto' : 'smooth' });
  };

  return (
    <section ref={section} className="tour" style={{ height: `${stops * 100}vh` }} aria-label="How a run works, room by room">
      <div className="tour-pin">
        <div className="tour-canvas">{gl ? <Scene data={data} progress={progress} reduced={reduced} active={onScreen} /> : null}</div>
        {gl === false ? <p className="tour-nogl">Your browser has 3D turned off, so the workshop is hidden. The steps below still tell the whole run.</p> : null}

        <div className="tour-card" key={stop} aria-live="polite">
          {stop === 0 ? <h1>{caps[0].title}</h1> : <h2>{caps[stop].title}</h2>}
          {caps[stop].body}
          {stop === 0 ? children : null}
          {stop === 0 && data.sampleNote ? <p className="dim small">{data.sampleNote}</p> : null}
        </div>

        <nav className="tour-rail" aria-label="Steps of a run">
          <ol>
            {STEPS.map((s, i) => (
              <li key={s} aria-current={stop === i + 1 ? 'step' : undefined} className={stop > i + 1 ? 'past' : ''}>
                <button type="button" onClick={() => jump(i + 1)}>
                  <span className="n">{i + 1}</span>
                  <span className="t">{s}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
        {stop === 0 ? <p className="tour-hint">Scroll to walk through the workshop</p> : null}
      </div>
    </section>
  );
}
