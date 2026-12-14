'use client';
// A 16:9 stage (1600 x 900) scaled to the window. Each slide builds itself in order when it opens:
// elements with class "a" rise in, staggered by --d (one step = 140 ms). Keys: arrows, space, F.
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';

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

function Title() {
  return (
    <div className="s-title">
      <div className="a kicker" style={d(0)}>Sleigh the Backlog, Dec 13 2026</div>
      <h1 className="a big" style={d(1)}>Riposte</h1>
      <p className="a lead" style={d(3)}>
        Attacks every deploy, fixes what got in, and <span className="g">proves the fix</span>.
      </p>
      <div className="a reqline" style={d(6)}>
        <code>GET /api/orders/1001</code>
        <span className="flip">
          <span className="r">200 got in</span>
          <span className="gr">404 blocked</span>
        </span>
      </div>
    </div>
  );
}

function Problem() {
  return (
    <div className="pad">
      <div className="a kicker" style={d(0)}>The problem</div>
      <h2 className="a" style={d(1)}>Code ships faster than anyone can check it.</h2>
      <div className="stats3 mid">
        <div className="a stat" style={d(3)}>
          <div className="num r"><N to={45} suffix="%" d={3} /></div>
          <p>of AI-generated code samples failed security tests</p>
          <small>Veracode GenAI Code Security Report, July 2025. 100+ models, 80 tasks.</small>
        </div>
        <div className="a stat" style={d(5)}>
          <div className="num r mono-num">CVE-2025-48757</div>
          <p>Apps built on Lovable shipped without row level security. Anyone could read or write their tables.</p>
          <small>Published 2025.</small>
        </div>
        <div className="a stat" style={d(7)}>
          <div className="num r"><N to={72000} d={7} /></div>
          <p>images exposed in the Tea app breach, about 13,000 of them selfies and ID photos</p>
          <small>July 2025.</small>
        </div>
      </div>
      <p className="a foot" style={d(10)}>The build passes. The deploy succeeds. Nothing tells you the access check is missing.</p>
    </div>
  );
}

function Leak() {
  return (
    <div className="pad split">
      <div className="col-text">
        <div className="a kicker" style={d(0)}>What we found</div>
        <h2 className="a" style={d(1)}>Our demo shop built and deployed with zero errors.</h2>
        <ol className="a steps-list" style={d(3)}>
          <li>Sign in as <b>bob</b></li>
          <li>Open <code>/orders/1001</code></li>
          <li>Get <b>alice&apos;s</b> name, email and <span className="r">home address</span></li>
        </ol>
        <div className="a pill-row" style={d(6)}>
          <span className="tag r">3 of 3 attacks got in</span>
          <span className="tag">order IDOR</span>
          <span className="tag">open admin export</span>
          <span className="tag">debug route leaks the payments key</span>
        </div>
      </div>
      <div className="a shot" style={d(2)}>
        <img src="/deck/leak.jpg" alt="The demo shop showing alice's order to bob" />
        <span className="hl" style={{ left: '27%', top: '34.4%', width: '46%', height: '18.8%', ...d(5) }} />
        <span className="hl-label" style={{ left: '27%', top: '55%', ...d(6) }}>bob should never see this</span>
      </div>
    </div>
  );
}

const STEPS = [
  ['Boot copy', 'The deploy, copied into a Vercel Sandbox'],
  ['Attack', 'Plain code sends real requests'],
  ['Fix', 'A Factory Droid writes the patch'],
  ['Re-attack', 'Same attack, fresh build'],
  ['Review', 'A second Droid checks the proof'],
  ['Draft PR', 'You decide to merge'],
];
function Loop() {
  return (
    <div className="pad">
      <div className="a kicker" style={d(0)}>Riposte</div>
      <h2 className="a" style={d(1)}>On every deploy, six steps. No person until the merge.</h2>
      <div className="track">
        <div className="track-line" />
        <div className="track-fill" />
        {STEPS.map(([t, s], i) => (
          <div key={t} className="tstep" style={d(3 + i * 2)}>
            <div className="tdot">{i + 1}</div>
            <div className="tt">{t}</div>
            <div className="ts">{s}</div>
          </div>
        ))}
      </div>
      <div className="a shot wide" style={d(16)}>
        <img src="/deck/home.jpg" alt="The Riposte home page: the same request before and after the fix" />
      </div>
    </div>
  );
}

// Architecture: boxes and numbered flows on one SVG, drawn in order.
const FLOWS: { id: string; d: string; n: number; label: string; lx: number; ly: number }[] = [
  { id: 'f1', n: 1, d: 'M 140 170 L 140 300', label: 'deploy webhook, signed', lx: 150, ly: 240 },
  { id: 'f2', n: 2, d: 'M 330 360 C 520 360 560 250 700 250', label: 'scan task', lx: 470, ly: 290 },
  { id: 'f3', n: 3, d: 'M 900 250 C 1010 250 1040 330 1120 330', label: 'claim, 3 min lease', lx: 960, ly: 270 },
  { id: 'f4', n: 4, d: 'M 1320 300 L 1320 190', label: 'boot, then attack', lx: 1330, ly: 250 },
  { id: 'f5', n: 5, d: 'M 1430 360 L 1500 360', label: '', lx: 0, ly: 0 },
  { id: 'f6', n: 6, d: 'M 1320 430 L 1320 560', label: 'push branch, draft PR', lx: 1330, ly: 500 },
  { id: 'f7', n: 7, d: 'M 1120 400 C 1040 400 1010 560 900 560', label: 'run record, JSON', lx: 950, ly: 470 },
  { id: 'f8', n: 8, d: 'M 700 560 C 560 560 520 420 330 420', label: 'pages read, refresh 5 s', lx: 420, ly: 520 },
];
function Arch() {
  return (
    <div className="pad">
      <div className="a kicker" style={d(0)}>Front end and back end</div>
      <h2 className="a" style={d(1)}>The site and the worker never call each other.</h2>
      <svg className="arch" viewBox="0 0 1600 640" role="img" aria-label="Architecture: site, Board, Blob, worker, Sandbox, Droid, GitHub">
        <defs>
          <marker id="ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#4ade80" /></marker>
        </defs>
        <g className="a" style={d(2)}>
          <rect x="40" y="90" width="200" height="80" rx="12" className="bx ext" />
          <text x="140" y="125" className="bt">Vercel deploy</text>
          <text x="140" y="150" className="bs">elf-orders ships</text>
        </g>
        <g className="a" style={d(3)}>
          <rect x="30" y="300" width="300" height="200" rx="14" className="bx fe" />
          <text x="180" y="335" className="bt">Front end</text>
          <text x="180" y="360" className="bs">Next.js on Vercel</text>
          <text x="180" y="395" className="bm">/api/intake/deploy</text>
          <text x="180" y="420" className="bm">/api/try  (scan button)</text>
          <text x="180" y="445" className="bm">/  /runs/[id]  /map</text>
          <text x="180" y="470" className="bm">/tour</text>
        </g>
        <g className="a" style={d(4)}>
          <rect x="700" y="200" width="200" height="100" rx="14" className="bx bus" />
          <text x="800" y="240" className="bt">Vercel Board</text>
          <text x="800" y="265" className="bs">tasks go in</text>
        </g>
        <g className="a" style={d(4)}>
          <rect x="700" y="510" width="200" height="100" rx="14" className="bx bus" />
          <text x="800" y="550" className="bt">Vercel Blob</text>
          <text x="800" y="575" className="bs">results come out</text>
        </g>
        <g className="a" style={d(5)}>
          <rect x="1120" y="300" width="310" height="130" rx="14" className="bx be" />
          <text x="1275" y="335" className="bt">Back end: worker</text>
          <text x="1275" y="360" className="bs">Node on our Mac mini</text>
          <text x="1275" y="392" className="bm">claims tasks, runs Droids,</text>
          <text x="1275" y="414" className="bm">re-attacks, opens PRs</text>
        </g>
        <g className="a" style={d(6)}>
          <rect x="1220" y="90" width="200" height="100" rx="12" className="bx ext" />
          <text x="1320" y="130" className="bt">Vercel Sandbox</text>
          <text x="1320" y="155" className="bs">copy we attack</text>
        </g>
        <g className="a" style={d(6)}>
          <rect x="1500" y="310" width="90" height="100" rx="12" className="bx droid" />
          <text x="1545" y="355" className="bt sm">Droid</text>
          <text x="1545" y="378" className="bs sm">Factory</text>
        </g>
        <g className="a" style={d(6)}>
          <rect x="1220" y="560" width="200" height="70" rx="12" className="bx ext" />
          <text x="1320" y="592" className="bt">GitHub</text>
          <text x="1320" y="614" className="bs">branch + draft PR</text>
        </g>
        {FLOWS.map((f, i) => (
          <g key={f.id} className="flow" style={d(8 + i * 2)}>
            <path id={f.id} d={f.d} className="fl" markerEnd="url(#ah)" pathLength={1} />
            {f.label ? <text x={f.lx} y={f.ly} className="fll">{f.n}  {f.label}</text> : null}
            <circle r="6" className="pk">
              <animateMotion dur="2.4s" repeatCount="indefinite" begin={`${1.2 + i * 0.28}s`} rotate="auto">
                <mpath href={`#${f.id}`} />
              </animateMotion>
            </circle>
          </g>
        ))}
      </svg>
      <p className="a foot" style={d(26)}>Tasks go in through <b>Board</b>. Results come out through <b>Blob</b>. Either side can restart without losing a run.</p>
    </div>
  );
}

const CHAIN = [
  ['scan', 'scanner', '4 of 4 attacks got in. Plans A4.'],
  ['fix', 'fixer', 'held in round 1 at 9fd3021'],
  ['review', 'reviewer', 'PASS, label verdict=pass'],
  ['publish', 'publisher', 'draft PR #7 opened'],
];
function Board() {
  return (
    <div className="pad">
      <div className="a kicker" style={d(0)}>Vercel Board</div>
      <h2 className="a" style={d(1)}>Every handoff is a task, claimed by its own profile.</h2>
      <div className="chain mid">
        {CHAIN.map(([step, who, res], i) => (
          <div key={step} className="ccard" style={d(3 + i * 3)}>
            <div className="cstep">{step}</div>
            <div className="cwho">claimed by <b>{who}</b></div>
            <div className="cres"><span className="ck">✓</span> {res}</div>
            {i < CHAIN.length - 1 ? <div className="needs" aria-hidden="true" /> : null}
          </div>
        ))}
      </div>
      <div className="facts">
        <div className="a fact" style={d(16)}><b>5 profiles</b><span>intake, scanner, fixer, reviewer, publisher</span></div>
        <div className="a fact" style={d(17)}><b>3 min leases</b><span>renewed each minute; a crashed worker frees its task</span></div>
        <div className="a fact" style={d(18)}><b>Owner steers</b><span>reply “yes” to approve; any other reply is a note to the Droid</span></div>
        <div className="a fact" style={d(19)}><b>One plan per hole</b><span>a hole with an open PR is never filed twice</span></div>
      </div>
    </div>
  );
}

function Github() {
  return (
    <div className="pad split rev">
      <div className="a shot tall" style={d(2)}>
        <img src="/deck/pr-body.jpg" alt="Draft pull request #7 with the before and after table" />
        <span className="hl" style={{ left: '11%', top: '13%', width: '57%', height: '17%', ...d(5) }} />
        <span className="hl" style={{ left: '11%', top: '36%', width: '57%', height: '31%', ...d(8) }} />
        <span className="hl" style={{ left: '11%', top: '69%', width: '57%', height: '15%', ...d(11) }} />
      </div>
      <div className="col-text">
        <div className="a kicker" style={d(0)}>GitHub</div>
        <h2 className="a" style={d(1)}>The fix arrives as a draft PR with its proof.</h2>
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

function Agents() {
  return (
    <div className="pad">
      <div className="a kicker" style={d(0)}>The agent setup</div>
      <h2 className="a" style={d(1)}>A writer, a deterministic judge, and a second model as reviewer.</h2>
      <div className="agents">
        <div className="a node in" style={d(3)}>
          <div className="nh">Evidence</div>
          <code>request, status, leaked fields, 5 normal flows</code>
        </div>
        <div className="a node llm" style={d(5)}>
          <div className="nh">Fixer Droid <span className="chip-s">LLM</span></div>
          <code>Droid SDK createSession, cwd = git worktree</code>
          <code>autonomy Low: may edit files in its worktree, every other permission is refused</code>
          <code>round 1 claude-sonnet-5-5, then claude-opus-5-5</code>
          <code className="g">{'{ diagnosis, change, files, confidence }'}</code>
        </div>
        <div className="a node det" style={d(7)}>
          <div className="nh">Re-attack <span className="chip-s g">plain code</span></div>
          <code>boot the commit in a fresh Sandbox</code>
          <code>same attack + every normal flow</code>
          <code className="g">blocked and 6/6 flows, or try again</code>
        </div>
        <div className="a node llm" style={d(9)}>
          <div className="nh">Reviewer Droid <span className="chip-s">LLM</span></div>
          <code>read-only tools</code>
          <code>prompt: the evidence-check droid file</code>
          <code className="g">PASS, FAIL or BLOCKED per check</code>
        </div>
        <svg className="agent-wires" viewBox="0 0 1408 430" aria-hidden="true">
          <path id="w1" d="M 254 60 L 326 60" className="fl on" pathLength={1} markerEnd="url(#ah2)" style={d(5)} />
          <path id="w2" d="M 640 60 L 712 60" className="fl on" pathLength={1} markerEnd="url(#ah2)" style={d(7)} />
          <path id="w3" d="M 1026 60 L 1098 60" className="fl on" pathLength={1} markerEnd="url(#ah2)" style={d(9)} />
          <path id="w4" d="M 869 300 C 869 400 483 400 483 300" className="fl on loop" pathLength={1} markerEnd="url(#ah3)" style={d(12)} />
          <defs>
            <marker id="ah2" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#4ade80" /></marker>
            <marker id="ah3" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#fbbf24" /></marker>
          </defs>
          {['w1', 'w2', 'w3', 'w4'].map((w, i) => (
            <circle key={w} r="6" className={`pk${w === 'w4' ? ' amber' : ''}`}>
              <animateMotion dur={w === 'w4' ? '3s' : '1.6s'} repeatCount="indefinite" begin={`${1 + i * 0.5}s`}><mpath href={`#${w}`} /></animateMotion>
            </circle>
          ))}
        </svg>
        <div className="a loop-label" style={d(12)}>still got in, or a flow broke: the evidence goes back, up to 3 rounds</div>
      </div>
      <p className="a foot" style={d(15)}>The model writes the patch. Plain code decides whether it ships.</p>
    </div>
  );
}

function Quality() {
  const cells = Array.from({ length: 14 }, (_, i) => (i < 12 ? 'g1' : i < 13 ? 'g2' : 'no'));
  return (
    <div className="pad">
      <div className="a kicker" style={d(0)}>Did the fixes hold?</div>
      <h2 className="a" style={d(1)}>13 of 14 fixes held on the re-attack.</h2>
      <div className="mid"><div className="cells">
        {cells.map((c, i) => <span key={i} className={`cell ${c}`} style={d(3 + i * 0.6)} />)}
      </div>
      <div className="legend">
        <span className="a" style={d(13)}><i className="cell g1" /> held in round 1 (12)</span>
        <span className="a" style={d(14)}><i className="cell g2" /> held in round 2 (1)</span>
        <span className="a" style={d(15)}><i className="cell no" /> never held, so it never became a PR (1)</span>
      </div></div>
      <p className="a foot" style={d(17)}>Over the five runs we measured. No fix reached a pull request without holding.</p>
    </div>
  );
}

const TL: [string, string, string][] = [
  ['0:00', 'deploy of bad-change', 'a teammate pushed a new hole: checkout trusts the price the browser sends'],
  ['', 'webhook files a scan task', 'nobody starts anything'],
  ['', '4 of 4 attacks got in', '3 already had open PRs, so only A4 gets a plan'],
  ['47 s', 'fix held in round 1', 'Droid edits 2 files; a fresh Sandbox boots the fix in 13 s; re-attack blocked, 6/6 flows'],
  ['20 s', 'reviewer Droid: PASS', 'read-only review of the diff against the evidence'],
  ['10.7 min', 'draft PR #7', 'after the deploy, with no person acting'],
];
function Case() {
  return (
    <div className="pad split">
      <div className="col-text">
        <div className="a kicker" style={d(0)}>Case study</div>
        <h2 className="a" style={d(1)}>A bad push, fixed before anyone looked.</h2>
        <ol className="tl">
          {TL.map(([t, h, s], i) => (
            <li key={h} className="a" style={d(3 + i * 2)}>
              <span className="tlt">{t}</span>
              <span className="tlh">{h}</span>
              <span className="tls">{s}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="a shot" style={d(4)}>
        <img src="/deck/map.jpg" alt="The security map of that run: every hole from route to pull request" />
      </div>
    </div>
  );
}

function Results() {
  return (
    <div className="pad">
      <div className="a kicker" style={d(0)}>Measured from the run records</div>
      <h2 className="a" style={d(1)}>What changed</h2>
      <div className="res4">
        <div className="a rbox" style={d(3)}><div className="num"><span className="r">3/3</span><span className="arrow">→</span><span className="g">0/3</span></div><p>attacks that got in, before and after one run</p></div>
        <div className="a rbox" style={d(5)}><div className="num g"><N to={3.2} dp={1} d={5} /><span className="unit">min</span></div><p>from the scan starting to the first draft PR</p></div>
        <div className="a rbox" style={d(7)}><div className="num g"><N to={16} suffix=" s" d={7} /></div><p>median Sandbox boot, over five runs</p></div>
        <div className="a rbox" style={d(9)}><div className="num g"><N to={13} d={9} /><span className="unit">of 14</span></div><p>fixes held on the re-attack; only those become PRs</p></div>
      </div>
    </div>
  );
}

function End() {
  return (
    <div className="s-title">
      <h1 className="a big" style={d(0)}>Riposte</h1>
      <p className="a lead" style={d(2)}>Ship fast. Every deploy gets attacked by us before anyone else.</p>
      <div className="a links" style={d(4)}>
        <span className="url">riposte-security.vercel.app</span>
        <span className="url m">github.com/anudeep-bonagiri/sleigh-the-backlog</span>
      </div>
      <p className="a thanks" style={d(6)}>Built today with Vercel Sandbox, Vercel Board, Vercel Blob and Factory Droids.</p>
    </div>
  );
}

const SLIDES: { name: string; el: () => ReactNode }[] = [
  { name: 'Riposte', el: Title },
  { name: 'The problem', el: Problem },
  { name: 'What we found', el: Leak },
  { name: 'Six steps', el: Loop },
  { name: 'Front end and back end', el: Arch },
  { name: 'Vercel Board', el: Board },
  { name: 'GitHub', el: Github },
  { name: 'Agent setup', el: Agents },
  { name: 'Fix quality', el: Quality },
  { name: 'Case study', el: Case },
  { name: 'Results', el: Results },
  { name: 'End', el: End },
];

export function Deck() {
  const [i, setI] = useState(0);
  const [scale, setScale] = useState(1);
  const go = useCallback((n: number) => setI(Math.max(0, Math.min(SLIDES.length - 1, n))), []);
  useEffect(() => { window.history.replaceState(window.history.state, '', `#${i + 1}`); }, [i]);
  useEffect(() => {
    const h = Number(location.hash.slice(1));
    if (h >= 1 && h <= SLIDES.length) setI(h - 1);
    const fit = () => setScale(Math.min(window.innerWidth / 1600, window.innerHeight / 900));
    fit();
    window.addEventListener('resize', fit);
    document.documentElement.classList.add('deck-mode');
    return () => { window.removeEventListener('resize', fit); document.documentElement.classList.remove('deck-mode'); };
  }, []);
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
      <div className="stage" style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
        <section key={i} className="slide on" aria-label={S.name}>
          <S.el />
        </section>
        <div className="progress"><span style={{ width: `${((i + 1) / SLIDES.length) * 100}%` }} /></div>
        <div className="count">{i + 1} / {SLIDES.length}</div>
      </div>
    </div>
  );
}
