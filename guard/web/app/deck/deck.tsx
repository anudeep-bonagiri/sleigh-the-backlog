'use client';
// A 16:9 stage (1600 x 900) scaled to the window, in the Santa in the Chat look: cranberry, white and
// Vercel black. Each slide builds itself when it opens: class "a" rises in, staggered by --d (140 ms).
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';

const d = (n: number) => ({ '--d': n } as CSSProperties);

// Counts up from 0 when its slide opens, after the same delay as the element it sits in.
function N({ to, suffix = '', d: delay = 0, dp = 0 }: { to: number; suffix?: string; d?: number; dp?: number }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setV(to); return; }
    let raf = 0;
    const start = performance.now() + delay * 140 + 250;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / 1400));
      setV(to * (1 - Math.pow(1 - t, 3)));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, delay]);
  return <span className="cnt" aria-label={`${to}${suffix}`}>{v.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp })}{suffix}</span>;
}

const Tri = ({ size = 18 }: { size?: number }) => (
  <svg className="tri" width={size} height={size * 0.87} viewBox="0 0 76 65" aria-hidden="true"><path d="M37.5 0L75 65H0z" fill="currentColor" /></svg>
);

// Seeded, so the server and the browser draw the same flakes.
function Snow({ n = 70, seed = 11 }: { n?: number; seed?: number }) {
  const flakes = useMemo(() => {
    let s = seed;
    const r = () => (s = (s * 9301 + 49297) % 233280) / 233280;
    return Array.from({ length: n }, () => ({ x: r() * 1600, size: 2 + r() * 5, dur: 9 + r() * 11, delay: -r() * 20, drift: (r() - 0.5) * 90, o: 0.3 + r() * 0.55 }));
  }, [n, seed]);
  return (
    <div className="snow" aria-hidden="true">
      {flakes.map((f, i) => (
        <i key={i} style={{ left: f.x, width: f.size, height: f.size, opacity: f.o, animationDuration: `${f.dur}s`, animationDelay: `${f.delay}s`, '--drift': `${f.drift}px` } as CSSProperties} />
      ))}
    </div>
  );
}

const STARS: [number, number, number, number][] = [[250, 95, 9, 0], [470, 55, 6, 0.4], [640, 150, 7, 0.8], [1050, 70, 8, 1.2], [1240, 45, 6, 1.6], [1420, 110, 9, 2], [150, 250, 6, 0.6], [760, 48, 5, 1.4], [1520, 260, 5, 0.2]];
function Stars() {
  return (
    <svg className="stars" viewBox="0 0 1600 900" aria-hidden="true">
      {STARS.map(([x, y, r, dl], i) => (
        <path key={i} d={`M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r}Z`} fill="#fff" style={{ animationDelay: `${dl}s` }} />
      ))}
    </svg>
  );
}

// The sleigh and two reindeer from the Santa in the Chat cover, as one silhouette.
function Sleigh({ className = '' }: { className?: string }) {
  const deer = (
    <>
      <ellipse cx="56" cy="52" rx="38" ry="15" /><path d="M80 46 L100 20 L112 25 L94 58 Z" /><path d="M98 16 C104 9 116 10 122 17 L134 24 C136 28 132 31 127 30 L114 29 C105 29 98 24 98 16 Z" /><path d="M103 13 L96 6 L108 10 Z" />
      <path d="M106 11 L100 -4 L91 -10 M101 -1 L109 -9 M111 11 L116 -3 L125 -8 M115 0 L110 -8" stroke="currentColor" strokeWidth="4" strokeLinecap="round" fill="none" />
      <path d="M86 58 L104 70 L116 66 M80 62 L94 79 L105 83 M30 60 L13 72 L2 72 M36 62 L24 80 L13 86 M22 46 L8 39" stroke="currentColor" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </>
  );
  return (
    <svg className={`sleigh ${className}`} viewBox="-180 -20 720 200" aria-hidden="true">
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

function Moon() {
  return (
    <svg className="moon" viewBox="0 0 300 300" aria-hidden="true">
      <circle cx="150" cy="150" r="150" fill="#FFE3EA" /><circle cx="97" cy="120" r="24" fill="#F9CFDA" /><circle cx="195" cy="198" r="16" fill="#F9CFDA" /><circle cx="213" cy="93" r="10" fill="#F9CFDA" />
    </svg>
  );
}

const TERM: [number, string, ReactNode][] = [
  [0.8, 'cmd', <>vercel deploy <b>elf-orders</b></>],
  [1.5, 'ok', <>Build passed. Deployed to production.</>],
  [2.3, 'rp', <>booting a copy in a Vercel Sandbox</>],
  [3.0, 'rp', <>GET /api/orders/1001 <span className="dim">as bob</span></>],
  [3.6, 'bad', <><b>200</b> alice&apos;s name, email, home address</>],
  [4.5, 'rp', <>Factory Droid wrote a fix, attacking again</>],
  [5.2, 'good', <><b>404</b> blocked, 6/6 normal flows pass</>],
  [5.9, 'rp', <>draft PR #7 opened for you to merge</>],
];
function Cover() {
  return (
    <>
      <Stars />
      <Moon />
      <Sleigh className="fly-in" />
      <Snow />
      <div className="cover">
        <div className="cover-text">
          <div className="a brandline" style={d(0)}><Tri size={22} /> Vercel x Factory, Sleigh the Backlog</div>
          <h1 className="a" style={d(1)}>Riposte</h1>
          <p className="a cover-sub" style={d(3)}>Attacks every deploy. Fixes what got in. Proves it.</p>
          <p className="a cover-url" style={d(5)}>riposte-security.vercel.app</p>
        </div>
        <div className="a term" style={d(4)}>
          <div className="term-top"><i /><i /><i /><span><Tri size={12} /> deploy log</span></div>
          <div className="term-body">
            {TERM.map(([t, kind, body], i) => (
              <div key={i} className={`ln ${kind}`} style={{ '--t': t } as CSSProperties}>
                <span className="pfx">{kind === 'cmd' ? '$' : kind === 'ok' ? '✓' : kind === 'rp' ? 'riposte ›' : ''}</span>
                <span>{body}</span>
              </div>
            ))}
            <div className="ln caret-ln" style={{ '--t': 6.3 } as CSSProperties}><span className="pfx">$</span><span className="caret" /></div>
          </div>
        </div>
      </div>
    </>
  );
}

function Problem() {
  return (
    <div className="pad">
      <h2 className="a" style={d(0)}>Code ships faster than anyone can check it.</h2>
      <div className="stats3 mid">
        <div className="a stat" style={d(2)}>
          <div className="num"><N to={45} suffix="%" d={2} /></div>
          <h3>of AI-written code failed security tests</h3>
          <p className="src">Veracode, July 2025. 100+ models, 80 tasks.</p>
        </div>
        <div className="a stat" style={d(4)}>
          <div className="num cve">CVE<br />2025-48757</div>
          <h3>Lovable apps shipped with no row level security</h3>
          <p className="src">Anyone could read or write their tables.</p>
        </div>
        <div className="a stat" style={d(6)}>
          <div className="num"><N to={72} suffix="k" d={6} /></div>
          <h3>images leaked by the Tea app, 13,000 of them selfies and IDs</h3>
          <p className="src">July 2025.</p>
        </div>
      </div>
      <p className="a foot" style={d(9)}>The build passes. The deploy succeeds. <b>Nothing tells you the access check is missing.</b></p>
    </div>
  );
}

function Leak() {
  return (
    <>
      <div className="band" />
      <Snow n={30} seed={5} />
      <div className="two">
        <div className="lcol">
          <h2 className="a" style={d(0)}>Our demo shop built and deployed with zero errors.</h2>
          <ol className="beats">
            <li className="a" style={d(2)}><span>1</span>Sign in as <b>bob</b></li>
            <li className="a" style={d(3)}><span>2</span>Open <code>/orders/1001</code></li>
            <li className="a" style={d(4)}><span>3</span>Read <b>alice&apos;s home address</b></li>
          </ol>
          <div className="a tagrow" style={d(6)}>
            <span className="tag hot">3 of 3 attacks got in</span>
            <span className="tag">read anyone&apos;s order</span>
            <span className="tag">open admin export</span>
            <span className="tag">debug route leaks a key</span>
          </div>
        </div>
        <div className="a shot" style={d(2)}>
          <img src="/deck/leak.jpg" alt="The demo shop showing alice's order to bob" />
          <span className="hl" style={{ left: '27%', top: '34.4%', width: '46%', height: '18.8%', ...d(6) }} />
          <span className="hl-label" style={{ left: '27%', top: '55%', ...d(7) }}>bob should never see this</span>
        </div>
      </div>
    </>
  );
}

const ICONS: Record<string, ReactNode> = {
  copy: <><rect x="14" y="20" width="26" height="30" rx="4" /><path d="M24 20 V14 H50 V44 H40" /></>,
  attack: <><path d="M14 50 L44 20" /><path d="M36 14 H50 V28" /><path d="M14 40 L24 50" /></>,
  fix: <><path d="M44 14 a10 10 0 0 0 -12 14 L14 46 L20 52 L38 34 a10 10 0 0 0 14 -12 l-7 7 -6 -1 -1 -6 z" /></>,
  again: <><path d="M48 30 a16 16 0 1 1 -6 -12" /><path d="M44 10 V20 H34" /></>,
  review: <><path d="M8 32 C16 18 48 18 56 32 C48 46 16 46 8 32 Z" /><circle cx="32" cy="32" r="7" /></>,
  pr: <><circle cx="18" cy="16" r="5" /><circle cx="18" cy="48" r="5" /><circle cx="46" cy="48" r="5" /><path d="M18 21 V43 M46 43 V26 C46 20 42 18 36 18 H28" /><path d="M32 13 L27 18 L32 23" /></>,
};
const STEPS: [string, string, string][] = [
  ['copy', 'Boot a copy', 'The deploy, in a Vercel Sandbox'],
  ['attack', 'Attack', 'Plain code, real requests'],
  ['fix', 'Fix', 'A Factory Droid writes it'],
  ['again', 'Re-attack', 'Same attack, fresh build'],
  ['review', 'Review', 'A second Droid checks'],
  ['pr', 'Draft PR', 'You decide to merge'],
];
function Loop() {
  return (
    <div className="pad">
      <h2 className="a" style={d(0)}>Every deploy. Six steps. <span className="hot">No person until the merge.</span></h2>
      <div className="pipe mid">
        {STEPS.map(([ic, t, s], i) => (
          <div key={t} className="stn" style={{ '--i': i } as CSSProperties}>
            <div className="track">
              <div className="node"><svg className="ico" viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round">{ICONS[ic]}</svg></div>
              {i < STEPS.length - 1 ? <div className="link" /> : null}
            </div>
            <div className="sh">{t}</div>
            <div className="sd">{s}</div>
          </div>
        ))}
      </div>
      <p className="a foot" style={d(18)}>Plain code finds the hole and checks the fix. <b>The model only writes the patch.</b></p>
    </div>
  );
}

const FLOWS: { id: string; d: string; n: number; label: string; lx: number; ly: number }[] = [
  { id: 'f1', n: 1, d: 'M 140 170 L 140 300', label: 'deploy webhook, signed', lx: 152, ly: 240 },
  { id: 'f2', n: 2, d: 'M 330 360 C 520 360 560 250 700 250', label: 'scan task', lx: 470, ly: 290 },
  { id: 'f3', n: 3, d: 'M 900 250 C 1010 250 1040 330 1120 330', label: 'claim, 3 min lease', lx: 935, ly: 215 },
  { id: 'f4', n: 4, d: 'M 1320 300 L 1320 190', label: 'boot, then attack', lx: 1332, ly: 250 },
  { id: 'f5', n: 5, d: 'M 1430 360 L 1500 360', label: '', lx: 0, ly: 0 },
  { id: 'f6', n: 6, d: 'M 1320 430 L 1320 560', label: 'push branch, draft PR', lx: 1332, ly: 500 },
  { id: 'f7', n: 7, d: 'M 1120 400 C 1040 400 1010 560 900 560', label: 'run record, JSON', lx: 950, ly: 470 },
  { id: 'f8', n: 8, d: 'M 700 560 C 560 560 520 420 330 420', label: 'pages read it, every 5 s', lx: 400, ly: 530 },
];
function Arch() {
  return (
    <div className="pad">
      <h2 className="a" style={d(0)}>The site and the worker <span className="hot">never call each other.</span></h2>
      <svg className="arch" viewBox="0 0 1600 640" role="img" aria-label="Architecture: site, Board, Blob, worker, Sandbox, Droid, GitHub">
        <defs>
          <marker id="ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#C8173F" /></marker>
        </defs>
        <g className="a" style={d(1)}>
          <rect x="40" y="90" width="200" height="80" rx="14" className="bx vc" />
          <path d="M60 120 l9 -16 l9 16z" fill="#fff" /><text x="152" y="125" className="bt w">Deploy</text>
          <text x="152" y="150" className="bs w">elf-orders ships</text>
        </g>
        <g className="a" style={d(2)}>
          <rect x="30" y="300" width="300" height="200" rx="16" className="bx vc" />
          <text x="180" y="337" className="bt w">Front end</text>
          <text x="180" y="362" className="bs w">Next.js on Vercel</text>
          <text x="180" y="398" className="bm w">/api/intake/deploy</text>
          <text x="180" y="422" className="bm w">/api/try (scan button)</text>
          <text x="180" y="446" className="bm w">/ /runs/[id] /map</text>
          <text x="180" y="470" className="bm w">/tour</text>
        </g>
        <g className="a" style={d(3)}>
          <rect x="700" y="200" width="200" height="100" rx="16" className="bx vc" />
          <text x="800" y="242" className="bt w">▲ Board</text>
          <text x="800" y="268" className="bs w">tasks go in</text>
        </g>
        <g className="a" style={d(3)}>
          <rect x="700" y="510" width="200" height="100" rx="16" className="bx vc" />
          <text x="800" y="552" className="bt w">▲ Blob</text>
          <text x="800" y="578" className="bs w">results come out</text>
        </g>
        <g className="a" style={d(4)}>
          <rect x="1120" y="300" width="310" height="130" rx="16" className="bx be" />
          <text x="1275" y="337" className="bt">Back end: worker</text>
          <text x="1275" y="362" className="bs">Node, on our Mac mini</text>
          <text x="1275" y="392" className="bm">claims tasks, runs Droids,</text>
          <text x="1275" y="414" className="bm">re-attacks, opens PRs</text>
        </g>
        <g className="a" style={d(5)}>
          <rect x="1220" y="90" width="200" height="100" rx="14" className="bx vc" />
          <text x="1320" y="132" className="bt w">▲ Sandbox</text>
          <text x="1320" y="157" className="bs w">the copy we attack</text>
        </g>
        <g className="a" style={d(5)}>
          <rect x="1500" y="300" width="94" height="120" rx="14" className="bx droid" />
          <text x="1547" y="352" className="bt w sm">Droid</text>
          <text x="1547" y="376" className="bs w sm">Factory</text>
        </g>
        <g className="a" style={d(5)}>
          <rect x="1220" y="560" width="200" height="70" rx="14" className="bx gh" />
          <text x="1320" y="592" className="bt">GitHub</text>
          <text x="1320" y="615" className="bs">branch + draft PR</text>
        </g>
        {FLOWS.map((f, i) => (
          <g key={f.id} className="flow" style={d(7 + i * 2)}>
            <path id={f.id} d={f.d} className="fl" markerEnd="url(#ah)" pathLength={1} />
            {f.label ? <text x={f.lx} y={f.ly} className="fll"><tspan className="fn">{f.n}</tspan> {f.label}</text> : null}
            <circle r="7" className="pk">
              <animateMotion dur="2.2s" repeatCount="indefinite" begin={`${1.2 + i * 0.28}s`}><mpath href={`#${f.id}`} /></animateMotion>
            </circle>
          </g>
        ))}
      </svg>
      <p className="a foot" style={d(24)}>Tasks go in through <b>Board</b>. Results come out through <b>Blob</b>. Either side can restart without losing a run.</p>
    </div>
  );
}

const CHAIN: [string, string, string, string][] = [
  ['created', 'by', 'intake', 'the deploy webhook files a scan task'],
  ['scan', 'claimed by', 'scanner', '4 of 4 attacks got in; files fix, review and publish tasks for A4'],
  ['fix', 'claimed by', 'fixer', 'the patch Droid; held in round 1 at 9fd3021'],
  ['review', 'claimed by', 'reviewer', 'the review Droid: PASS'],
  ['publish', 'claimed by', 'publisher', 'draft PR #7 opened'],
  ['you', 'waits for', 'you', 'merge the PR, or reply on the task to steer the Droid'],
];
function Board() {
  return (
    <div className="pad">
      <div className="a brandline" style={d(0)}><Tri size={20} /> Vercel Board, channel factory-security</div>
      <h2 className="a" style={d(1)}>Every handoff is a task, <span className="hot">claimed by its own profile.</span></h2>
      <div className="chain mid">
        {CHAIN.map(([step, verb, who, res], i) => (
          <div key={step} className={`ccard${i === 0 ? ' first' : ''}${i === CHAIN.length - 1 ? ' last' : ''}`} style={d(3 + i * 2.5)}>
            <div className="cstep">{step}</div>
            <div className="cwho">{verb} <b>{who}</b></div>
            <div className="cres">{i < CHAIN.length - 1 ? <span className="ck">✓ </span> : null}{res}</div>
            {i < CHAIN.length - 1 ? <div className="needs" aria-hidden="true" /> : null}
          </div>
        ))}
      </div>
      <div className="facts">
        <div className="a fact" style={d(18)}><b>5 profiles</b><span>intake, scanner, fixer, reviewer, publisher</span></div>
        <div className="a fact" style={d(19)}><b>3 min leases</b><span>renewed every minute; a crashed worker frees its task</span></div>
        <div className="a fact" style={d(20)}><b>Owner steers</b><span>reply “yes” to approve; any other reply is a note to the Droid</span></div>
        <div className="a fact" style={d(21)}><b>One plan per hole</b><span>a hole with an open PR is never filed twice</span></div>
      </div>
    </div>
  );
}

function Github() {
  return (
    <div className="pad split">
      <div className="a shot tall" style={d(1)}>
        <img src="/deck/pr-body.jpg" alt="Draft pull request #7 with the before and after table" />
        <span className="hl g" style={{ left: '11%', top: '13%', width: '57%', height: '17%', ...d(5) }} />
        <span className="hl g" style={{ left: '11%', top: '36%', width: '57%', height: '31%', ...d(8) }} />
        <span className="hl g" style={{ left: '11%', top: '69%', width: '57%', height: '15%', ...d(11) }} />
      </div>
      <div className="col-text">
        <h2 className="a" style={d(0)}>The fix arrives as a <span className="hot">draft PR with its proof.</span></h2>
        <ul className="callouts">
          <li className="a" style={d(5)}><b>Before and after</b>the same attack: got in, then refused</li>
          <li className="a" style={d(8)}><b>Normal flows</b>every check still passes on the fixed build</li>
          <li className="a" style={d(11)}><b>Rounds and reviewer</b>who wrote it, who checked it</li>
          <li className="a" style={d(13)}><b>Vercel Preview</b>click through the fixed app yourself</li>
          <li className="a" style={d(15)}><b>You merge</b>Riposte never merges or deploys production</li>
        </ul>
      </div>
    </div>
  );
}

// A small network that fires, standing in for the model inside a Droid.
function Net() {
  const L = [[12, 40, 68], [20, 40, 60], [30, 50]];
  const xs = [12, 54, 96];
  const edges: [number, number, number, number][] = [];
  L.forEach((col, ci) => { if (ci < L.length - 1) col.forEach((y) => L[ci + 1].forEach((y2) => edges.push([xs[ci], y, xs[ci + 1], y2]))); });
  return (
    <svg className="net" viewBox="0 0 108 80" aria-hidden="true">
      {edges.map(([x1, y1, x2, y2], i) => <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className="edge" style={{ animationDelay: `${(i % 7) * 0.22}s` }} />)}
      {L.map((col, ci) => col.map((y, j) => <circle key={`${ci}-${j}`} cx={xs[ci]} cy={y} r="6" className="neuron" style={{ animationDelay: `${ci * 0.35 + j * 0.12}s` }} />))}
    </svg>
  );
}
function Agents() {
  return (
    <div className="pad">
      <h2 className="a" style={d(0)}>A model writes the patch. <span className="hot">Plain code decides if it ships.</span></h2>
      <div className="agents">
        <div className="a node-c" style={d(2)}>
          <div className="nh">Evidence</div>
          <code>the request, status and leaked fields</code>
          <code>plus every normal flow</code>
        </div>
        <div className="a node-c llm" style={d(4)}>
          <div className="nh"><Net /> Patch Droid</div>
          <code className="feat">Factory Droid SDK, createSession()</code>
          <code>runs in a git worktree of the app</code>
          <code>autonomy Low: may edit files there, every other permission refused</code>
          <code>round 1 claude-sonnet-5-5, then claude-opus-5-5</code>
          <code className="out">{'→ { diagnosis, change, files, confidence }'}</code>
        </div>
        <div className="a node-c det" style={d(6)}>
          <div className="nh"><span className="gear">⚙</span> Re-attack</div>
          <code>boot the commit in a fresh Sandbox</code>
          <code>same attack + every normal flow</code>
          <code className="out">→ blocked and all flows pass, or try again</code>
        </div>
        <div className="a node-c llm" style={d(8)}>
          <div className="nh"><Net /> Review Droid</div>
          <code className="feat">custom droid: evidence-check</code>
          <code>.factory/droids/evidence-check.md is its system prompt; read-only tools</code>
          <code className="out">→ PASS, FAIL or BLOCKED per check</code>
        </div>
        <svg className="agent-wires" viewBox="0 0 1408 470" aria-hidden="true">
          <defs>
            <marker id="ah2" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#C8173F" /></marker>
          </defs>
          <path id="w1" d="M 254 70 L 326 70" className="fl" pathLength={1} markerEnd="url(#ah2)" style={d(4)} />
          <path id="w2" d="M 640 70 L 712 70" className="fl" pathLength={1} markerEnd="url(#ah2)" style={d(6)} />
          <path id="w3" d="M 1026 70 L 1098 70" className="fl" pathLength={1} markerEnd="url(#ah2)" style={d(8)} />
          <path id="w4" d="M 869 330 C 869 440 483 440 483 360" className="fl loop" pathLength={1} markerEnd="url(#ah2)" style={d(11)} />
          {['w1', 'w2', 'w3', 'w4'].map((w, i) => (
            <circle key={w} r="7" className="pk">
              <animateMotion dur={w === 'w4' ? '3s' : '1.6s'} repeatCount="indefinite" begin={`${1.2 + i * 0.5}s`}><mpath href={`#${w}`} /></animateMotion>
            </circle>
          ))}
        </svg>
        <div className="a loop-label" style={d(11)}>still got in, or a flow broke: the evidence goes back, up to 3 rounds</div>
      </div>
    </div>
  );
}

function Gift({ kind }: { kind: 'g1' | 'g2' | 'no' }) {
  if (kind === 'no') {
    return (
      <svg viewBox="0 0 80 90" className="gift no"><rect x="8" y="30" width="64" height="54" rx="5" /><rect x="4" y="20" width="72" height="14" rx="4" /><text x="40" y="66" textAnchor="middle">?</text></svg>
    );
  }
  return (
    <svg viewBox="0 0 80 90" className={`gift ${kind}`}>
      <rect x="8" y="30" width="64" height="54" rx="5" className="box" />
      <rect x="4" y="20" width="72" height="14" rx="4" className="lid" />
      <rect x="35" y="20" width="10" height="64" className="rib" />
      <rect x="8" y="50" width="64" height="9" className="rib" />
      <path d="M40 20 C26 4 14 10 22 18 C26 22 34 21 40 20 C46 21 54 22 58 18 C66 10 54 4 40 20Z" className="bow" />
    </svg>
  );
}
function Quality() {
  const cells: ('g1' | 'g2' | 'no')[] = Array.from({ length: 14 }, (_, i) => (i < 12 ? 'g1' : i < 13 ? 'g2' : 'no'));
  return (
    <div className="pad">
      <h2 className="a" style={d(0)}>Did the fixes hold? <span className="hot">13 of 14 did.</span></h2>
      <div className="mid">
        <div className="gifts">
          {cells.map((c, i) => <div key={i} className="gw" style={d(2 + i * 0.7)}><Gift kind={c} /></div>)}
        </div>
        <div className="legend">
          <span className="a" style={d(13)}><i className="lg g1" /> held in round 1 (12)</span>
          <span className="a" style={d(14)}><i className="lg g2" /> held in round 2 (1)</span>
          <span className="a" style={d(15)}><i className="lg no" /> never held, so it never became a PR (1)</span>
        </div>
      </div>
      <p className="a foot" style={d(17)}>Over the five runs we measured. <b>No fix reached a pull request without holding.</b></p>
    </div>
  );
}

const TL: [string, string, string][] = [
  ['0:00', 'A bad change deploys', 'a teammate added a hole: checkout trusts the price the browser sends'],
  ['', 'Webhook files a scan task', 'nobody starts anything'],
  ['', '4 of 4 attacks got in', '3 already had open PRs, so only A4 gets a plan'],
  ['47 s', 'Fix held in round 1', 'Droid edits 2 files; a fresh Sandbox boots it in 13 s; re-attack blocked, 6/6 flows'],
  ['20 s', 'Reviewer Droid: PASS', 'read-only review of the diff against the evidence'],
  ['10.7 min', 'Draft PR #7', 'after the deploy, with no person acting'],
];
function Case() {
  return (
    <>
      <div className="band" />
      <Snow n={30} seed={23} />
      <div className="two">
        <div className="lcol">
          <h2 className="a" style={d(0)}>Case study: a bad push, fixed before anyone looked.</h2>
          <ol className="tl">
            {TL.map(([t, h, s], i) => (
              <li key={h} className="a" style={d(2 + i * 2)}>
                <span className="tlt">{t}</span>
                <span className="tlh">{h}</span>
                <span className="tls">{s}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="a shot dark" style={d(4)}>
          <img src="/deck/map.jpg" alt="The security map of that run: every hole from route to pull request" />
        </div>
      </div>
    </>
  );
}

function Results() {
  return (
    <>
      <Snow n={50} seed={41} />
      <div className="pad">
        <h2 className="a" style={d(0)}>Measured from the run records.</h2>
        <div className="res4">
          <div className="a rbox" style={d(2)}><div className="num">3/3 <span className="arrow">→</span> 0/3</div><p>attacks that got in, before and after one run</p></div>
          <div className="a rbox" style={d(4)}><div className="num"><N to={3.2} dp={1} d={4} /><span className="unit">min</span></div><p>from the scan starting to the first draft PR</p></div>
          <div className="a rbox" style={d(6)}><div className="num"><N to={16} d={6} /><span className="unit">s</span></div><p>median Sandbox boot, over five runs</p></div>
          <div className="a rbox" style={d(8)}><div className="num"><N to={13} d={8} /><span className="unit">of 14</span></div><p>fixes held on the re-attack; only those become PRs</p></div>
        </div>
      </div>
    </>
  );
}

function End() {
  return (
    <>
      <Stars />
      <Moon />
      <Sleigh className="fly-away" />
      <Snow />
      <div className="end">
        <h1 className="a" style={d(0)}>Riposte</h1>
        <p className="a cover-sub" style={d(2)}>Ship fast. We attack every deploy before anyone else does.</p>
        <p className="a cover-url big" style={d(4)}>riposte-security.vercel.app</p>
        <p className="a end-sm" style={d(5)}>github.com/anudeep-bonagiri/sleigh-the-backlog</p>
        <p className="a end-made" style={d(7)}><Tri size={16} /> Vercel Sandbox, Board and Blob, with Factory Droids. Built today.</p>
      </div>
    </>
  );
}

type Theme = 'red' | 'white' | 'black';
const SLIDES: { name: string; theme: Theme; el: () => ReactNode }[] = [
  { name: 'Riposte', theme: 'red', el: Cover },
  { name: 'The problem', theme: 'white', el: Problem },
  { name: 'What we found', theme: 'white', el: Leak },
  { name: 'Six steps', theme: 'black', el: Loop },
  { name: 'Front end and back end', theme: 'white', el: Arch },
  { name: 'Vercel Board', theme: 'black', el: Board },
  { name: 'GitHub', theme: 'white', el: Github },
  { name: 'Agent setup', theme: 'black', el: Agents },
  { name: 'Fix quality', theme: 'white', el: Quality },
  { name: 'Case study', theme: 'white', el: Case },
  { name: 'Results', theme: 'red', el: Results },
  { name: 'End', theme: 'red', el: End },
];

export function Deck() {
  const [i, setI] = useState(0);
  const [scale, setScale] = useState(1);
  const go = useCallback((n: number) => setI(Math.max(0, Math.min(SLIDES.length - 1, n))), []);
  useEffect(() => {
    const h = Number(location.hash.slice(1));
    if (h >= 1 && h <= SLIDES.length) setI(h - 1);
    const fit = () => setScale(Math.min(window.innerWidth / 1600, window.innerHeight / 900));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  useEffect(() => { window.history.replaceState(window.history.state, '', `#${i + 1}`); }, [i]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); go(i + 1); }
      else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); go(i - 1); }
      else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(SLIDES.length - 1);
      else if (e.key === 'f' || e.key === 'F') {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.documentElement.requestFullscreen();
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [i, go]);
  const S = SLIDES[i];
  return (
    <div className="deck" onClick={(e) => go(e.clientX > window.innerWidth / 3 ? i + 1 : i - 1)}>
      <div className={`stage st-${S.theme}`} style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
        <section key={i} className={`slide t-${S.theme}`} aria-label={S.name}>
          <S.el />
        </section>
        <div className="chrome">
          <span className="mark"><Tri size={13} /> Riposte</span>
          <span className="count">{i + 1} / {SLIDES.length}</span>
        </div>
        <div className="progress"><span style={{ width: `${((i + 1) / SLIDES.length) * 100}%` }} /></div>
      </div>
    </div>
  );
}
