// Winter pieces shared by the home page hero and the stage deck (/deck): snow, stars, the moon, the
// sleigh from Santa in the Chat, the deploy log that types itself out, and the six step icons.
// No hooks, so they render on the server too. Styles in festive.css; each page places them.
import type { CSSProperties, ReactNode } from 'react';
import './festive.css';

export const Tri = ({ size = 18 }: { size?: number }) => (
  <svg className="tri" width={size} height={size * 0.87} viewBox="0 0 76 65" aria-hidden="true"><path d="M37.5 0L75 65H0z" fill="currentColor" /></svg>
);

// Seeded, so the server and the browser draw the same flakes.
export function Snow({ n = 70, seed = 11 }: { n?: number; seed?: number }) {
  let s = seed;
  const r = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  const flakes = Array.from({ length: n }, () => ({ x: r() * 100, size: 2 + r() * 5, dur: 9 + r() * 11, delay: -r() * 20, drift: (r() - 0.5) * 90, o: 0.3 + r() * 0.55 }));
  return (
    <div className="fx-snow" aria-hidden="true">
      {flakes.map((f, i) => (
        <i key={i} style={{ left: `${f.x}%`, width: f.size, height: f.size, opacity: f.o, animationDuration: `${f.dur}s`, animationDelay: `${f.delay}s`, '--drift': `${f.drift}px` } as CSSProperties} />
      ))}
    </div>
  );
}

const STARS: [number, number, number, number][] = [[250, 95, 9, 0], [470, 55, 6, 0.4], [640, 150, 7, 0.8], [1050, 70, 8, 1.2], [1240, 45, 6, 1.6], [1420, 110, 9, 2], [150, 250, 6, 0.6], [760, 48, 5, 1.4], [1520, 260, 5, 0.2]];
export function Stars() {
  return (
    <svg className="fx-stars" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
      {STARS.map(([x, y, r, dl], i) => (
        <path key={i} d={`M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r}Z`} fill="#fff" style={{ animationDelay: `${dl}s` }} />
      ))}
    </svg>
  );
}

export function Moon({ className = '' }: { className?: string }) {
  return (
    <svg className={`fx-moon ${className}`} viewBox="0 0 300 300" aria-hidden="true">
      <circle cx="150" cy="150" r="150" fill="#FFE3EA" /><circle cx="97" cy="120" r="24" fill="#F9CFDA" /><circle cx="195" cy="198" r="16" fill="#F9CFDA" /><circle cx="213" cy="93" r="10" fill="#F9CFDA" />
    </svg>
  );
}

// The sleigh and two reindeer from the Santa in the Chat cover, as one silhouette.
export function Sleigh({ className = '' }: { className?: string }) {
  const deer = (
    <>
      <ellipse cx="56" cy="52" rx="38" ry="15" /><path d="M80 46 L100 20 L112 25 L94 58 Z" /><path d="M98 16 C104 9 116 10 122 17 L134 24 C136 28 132 31 127 30 L114 29 C105 29 98 24 98 16 Z" /><path d="M103 13 L96 6 L108 10 Z" />
      <path d="M106 11 L100 -4 L91 -10 M101 -1 L109 -9 M111 11 L116 -3 L125 -8 M115 0 L110 -8" stroke="currentColor" strokeWidth="4" strokeLinecap="round" fill="none" />
      <path d="M86 58 L104 70 L116 66 M80 62 L94 79 L105 83 M30 60 L13 72 L2 72 M36 62 L24 80 L13 86 M22 46 L8 39" stroke="currentColor" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </>
  );
  return (
    <svg className={`fx-sleigh ${className}`} viewBox="-180 -20 720 200" aria-hidden="true">
      <g fill="currentColor">
        {[[-24, 128, 5], [-58, 140, 4], [-92, 150, 3.5], [-126, 158, 3], [-160, 164, 2.5]].map(([cx, cy, r], i) => <circle key={i} className="trail" cx={cx} cy={cy} r={r} fill="#FFE3EA" style={{ animationDelay: `${i * 0.15}s` }} />)}
        <path d="M5 150 H200 C226 150 238 134 232 121 C227 111 213 114 216 123" stroke="currentColor" strokeWidth="7" strokeLinecap="round" fill="none" />
        <path d="M52 120 V150 M150 120 V150" stroke="currentColor" strokeWidth="7" strokeLinecap="round" />
        <path d="M46 80 C38 56 50 30 72 30 C78 20 93 22 88 34 C100 44 104 62 100 80 Z" />
        <path d="M30 122 C14 122 8 106 12 90 L22 54 C24 44 38 42 42 52 L48 80 L170 80 C186 80 196 72 204 60 C210 50 224 52 222 64 C216 98 196 122 166 122 Z" />
        <path d="M104 82 C100 58 112 40 132 40 C152 40 162 58 158 82 Z" /><circle cx="133" cy="31" r="13" />
        <path d="M120 27 L147 23 C141 10 122 4 104 9 C112 13 117 19 120 27 Z" /><circle cx="102" cy="10" r="6" />
        <path d="M150 54 L178 49" stroke="currentColor" strokeWidth="10" strokeLinecap="round" />
        <path d="M178 49 Q300 40 436 62 M222 72 L352 88 M408 80 L488 62" stroke="currentColor" strokeWidth="3" fill="none" strokeLinecap="round" />
        <g transform="translate(330 40)">{deer}</g>
        <g transform="translate(470 18)">{deer}</g>
      </g>
    </svg>
  );
}

// What one run of the demo shop looks like, as a deploy log. Run r20261213-2240: A1 got in on the
// deploy, the Droid's fix was blocked on the re-attack with 6/6 flows, and draft PR #7 opened.
const LOG: [number, string, ReactNode][] = [
  [0.8, 'cmd', <>vercel deploy <b>elf-orders</b></>],
  [1.5, 'ok', <>Build passed. Deployed to production.</>],
  [2.3, 'rp', <>booting a copy in a Vercel Sandbox</>],
  [3.0, 'rp', <>GET /api/orders/1001 <span className="dim">as bob</span></>],
  [3.6, 'bad', <><b>200</b> alice&apos;s name, email, home address</>],
  [4.5, 'rp', <>Factory Droid wrote a fix, attacking again</>],
  [5.2, 'good', <><b>404</b> blocked, 6/6 normal flows pass</>],
  [5.9, 'rp', <>draft PR #7 opened for you to merge</>],
];
export function DeployLog({ className = '' }: { className?: string }) {
  return (
    <div className={`fx-term ${className}`} role="img" aria-label="Deploy log: the build passes, Riposte reads alice's order as bob, a Factory Droid fixes it, the same request is blocked, and a draft pull request opens.">
      <div className="fx-term-top"><i /><i /><i /><span><Tri size={12} /> deploy log</span></div>
      <div className="fx-term-body">
        {LOG.map(([t, kind, body], i) => (
          <div key={i} className={`ln ${kind}`} style={{ '--t': t } as CSSProperties}>
            <span className="pfx">{kind === 'cmd' ? '$' : kind === 'ok' ? '✓' : kind === 'rp' ? 'riposte ›' : ''}</span>
            <span>{body}</span>
          </div>
        ))}
        <div className="ln" style={{ '--t': 6.3 } as CSSProperties}><span className="pfx">$</span><span className="caret" /></div>
      </div>
    </div>
  );
}

export const STEP_ICONS: Record<string, ReactNode> = {
  copy: <><rect x="14" y="20" width="26" height="30" rx="4" /><path d="M24 20 V14 H50 V44 H40" /></>,
  attack: <><path d="M14 50 L44 20" /><path d="M36 14 H50 V28" /><path d="M14 40 L24 50" /></>,
  fix: <><path d="M44 14 a10 10 0 0 0 -12 14 L14 46 L20 52 L38 34 a10 10 0 0 0 14 -12 l-7 7 -6 -1 -1 -6 z" /></>,
  again: <><path d="M48 30 a16 16 0 1 1 -6 -12" /><path d="M44 10 V20 H34" /></>,
  review: <><path d="M8 32 C16 18 48 18 56 32 C48 46 16 46 8 32 Z" /><circle cx="32" cy="32" r="7" /></>,
  pr: <><circle cx="18" cy="16" r="5" /><circle cx="18" cy="48" r="5" /><circle cx="46" cy="48" r="5" /><path d="M18 21 V43 M46 43 V26 C46 20 42 18 36 18 H28" /><path d="M32 13 L27 18 L32 23" /></>,
};
export const StepIcon = ({ name }: { name: string }) => (
  <svg className="fx-ico" viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{STEP_ICONS[name]}</svg>
);
