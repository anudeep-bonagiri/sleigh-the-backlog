// The Activity tab: one line per record on a thin rail, who acted, what happened, when. The evidence, raw
// JSON and the Board task id of each record are folded behind one "Details" disclosure.
import type { ReactNode } from 'react';
import { LocalTime } from '../../local-time';
import { Diff, Facts, Flows, Inline, MaybeLink, ObsVerdict, ProbeList, ProbeTable, ReviewLines, Sha, BoardTask } from '../../run-view';
import { TARGET } from '../../site';
import { StatusDot } from '../../status';
import { dropId } from './findings';
import {
  actorOf,
  boardReal,
  branchUrl,
  checkOf,
  commitUrl,
  fixOf,
  gitReal,
  offset,
  reviewOf,
  reviewWord,
  shortRef,
  startedBy,
  str,
  taskOf,
  type Ev,
  type Finding,
  type Trace,
} from '../../trace';

// Who acted, by type. Agents: the fixer and reviewer steps and the scanner and publisher Board claims.
// Plain code run by the worker (the attack, the re-attack and the normal flows) is "code", never an agent.
type ActorType = 'agent' | 'code' | 'you' | 'none';
const AGENTS = new Set(['scanner', 'fixer', 'reviewer', 'publisher']);
const typeOf = (who: string): ActorType => (who === 'owner' ? 'you' : who === 'code' ? 'code' : AGENTS.has(who) ? 'agent' : 'none');
export const WHO: Record<string, string> = {
  intake: 'Turns a deploy into a scan task on the Board. Not an agent.',
  scanner: 'Agent on the Board. Claims the scan task and boots a throwaway copy of the deploy.',
  fixer: 'The fixer agent, with edit-only tools.',
  code: 'Plain code run by the worker, no model. Sends the attack requests and runs the normal flows.',
  reviewer: 'The reviewer agent, read-only.',
  publisher: 'Pushes the branch and opens the draft pull request. It cannot merge.',
  owner: 'You, the person who owns the app.',
};

function whereText(target?: string): string {
  switch (target) {
    case 'sandbox': return 'a fresh Vercel Sandbox';
    case 'local-boot': return 'a copy booted on the worker machine';
    case 'local-target': return 'a local server';
    case 'dry': return 'no real target (dry run)';
    case undefined: return 'a copy';
    default: return target;
  }
}

function bootText(boot: unknown): string | undefined {
  if (!boot || typeof boot !== 'object') return undefined;
  const b = boot as Record<string, unknown>;
  const sec = (k: string) => (typeof b[k] === 'number' ? `${b[k]} s` : undefined);
  const parts = [
    sec('create') && `create ${sec('create')}`,
    sec('install') && `npm ci ${sec('install')}`,
    sec('build') && `build ${sec('build')}`,
    sec('start') && `start ${sec('start')}`,
  ].filter(Boolean);
  if (!sec('total') && !parts.length) return undefined;
  return `${sec('total') ?? 'time not recorded'}${parts.length ? ` (${parts.join(', ')})` : ''}`;
}

function CommitRef({ e, t, sha, branch }: { e: Ev; t: Trace; sha?: string; branch?: string }) {
  const real = gitReal(e, t.sample);
  if (!sha && !branch) return null;
  return (
    <>
      {sha ? <Sha sha={sha} href={real ? commitUrl(sha) : undefined} /> : null}
      {sha && branch ? ' on ' : null}
      {branch ? real ? <a target="_blank" rel="noopener noreferrer" href={branchUrl(branch)}>{branch}</a> : branch : null}
    </>
  );
}

function RawRecord({ e }: { e: Ev }) {
  const body = JSON.stringify(e.data, null, 1);
  if (!body || body === '{}') return null;
  return (
    <details className="fold">
      <summary>Raw record</summary>
      <p className="mono raw">{body.length > 4000 ? `${body.slice(0, 4000)}...` : body}</p>
    </details>
  );
}

interface Line {
  e: Ev;
  actor: string;
  what: ReactNode;
  details?: ReactNode;
  task?: string;
}

const pre = (e: Ev) => (e.attack ? `${e.attack}${e.round ? ` round ${e.round}` : ''}: ` : '');

function lineOf(e: Ev, t: Trace, f: Finding | undefined): Line {
  const task = taskOf(e, f?.task ?? t.scanTask);
  const base = { e, task };
  switch (e.kind) {
    case 'intake': {
      return {
        ...base,
        actor: actorOf(e, 'intake'),
        what: `Created the scan task, ${startedBy(str(e.data.source))}`,
        details: (
          <Facts
            rows={[
              ['App', TARGET.name],
              ['Branch or commit', str(e.data.ref)],
              ['Deployment', t.deploymentUrl ? <MaybeLink key="d" href={t.deploymentUrl} real={!t.sample && e.data.dryRun !== true} /> : null],
            ]}
          />
        ),
      };
    }
    case 'scan': {
      if (e !== t.scanDone) {
        return {
          ...base,
          actor: actorOf(e, 'scanner'),
          what: `Claimed the scan task and booted a throwaway copy of ${shortRef(str(e.data.ref)) ?? 'the deploy'}`,
          details: <p>It attacks the copy, never the live app.</p>,
        };
      }
      const target = str(e.data.target);
      return {
        ...base,
        actor: 'code',
        what: `Attacked the copy: ${t.gotIn} of ${t.applicable} ${t.applicable === 1 ? 'attack' : 'attacks'} got in`,
        details: (
          <>
            <Facts
              rows={[
                ['Where', `${whereText(target)}${str(e.data.sandbox) ? ` (${str(e.data.sandbox)})` : ''}`],
                ['Boot time', bootText(e.data.boot)],
                ['Attacks', 'Plain code. No model decides whether an attack got in.'],
              ]}
            />
            <ul className="attacks">
              {t.attacks.map((a, i) => (
                <li key={a.id ?? i}>
                  <div className="attack-head">
                    <p><span className="aid">{a.id ?? '?'}</span> {a.title ?? 'Attack'}</p>
                    <ObsVerdict obs={a} />
                  </div>
                  <ProbeList attackId={a.id} obs={a} />
                </li>
              ))}
            </ul>
            <Flows flows={t.scanFlows} label="Normal flows on the deployed copy" />
          </>
        ),
      };
    }
    case 'fix_queued':
      return {
        ...base,
        actor: actorOf(e, 'scanner'),
        what: `${pre(e)}created the fix task with the attack evidence`,
        details: <ProbeList attackId={e.attack ?? undefined} obs={f?.before ?? null} />,
      };
    case 'fix_round': {
      const fix = fixOf(e);
      const href = fix.sha && gitReal(e, t.sample) ? commitUrl(fix.sha) : undefined;
      return {
        ...base,
        actor: actorOf(e, 'fixer'),
        what: <>{pre(e)}{fix.changed ? 'wrote a fix' : 'changed no files'}{fix.summary ? <>: <Inline text={dropId(e.attack, fix.summary)} /></> : null}</>,
        details: (
          <>
            <Facts
              rows={[
                ['Diagnosis', fix.diagnosis ? <Inline text={fix.diagnosis} /> : null],
                ['Change', fix.change ? <Inline text={fix.change} /> : null],
                ['Files', fix.files.length ? <code>{fix.files.join(', ')}</code> : null],
                ['Confidence', fix.confidence],
                ['Commit', fix.sha || fix.branch ? <CommitRef key="c" e={e} t={t} sha={fix.sha} branch={fix.branch} /> : null],
                ['Model', fix.model],
                ['Note for the next round', fix.lesson ? <Inline text={fix.lesson} /> : null],
              ]}
            />
            {fix.diff ? <Diff text={fix.diff} /> : href ? (
              <p className="small"><a target="_blank" rel="noopener noreferrer" href={href}>The diff on GitHub</a></p>
            ) : null}
          </>
        ),
      };
    }
    case 'reattack': {
      const c = checkOf(e);
      const gotIn = c.obs?.gotIn;
      const result =
        gotIn === true ? 'the attack still got in'
        : gotIn === false ? (c.brokeFlow ? 'blocked, but a normal flow broke' : 'blocked, and every normal flow passes')
        : 'no result recorded';
      return {
        ...base,
        actor: 'code',
        what: `${pre(e)}re-attacked a fresh build of the fix: ${result}`,
        details: (
          <>
            <p>
              Plain code sent the same requests to {c.sha ? <>commit <CommitRef e={e} t={t} sha={c.sha} /></> : 'the fix'} in {whereText(c.target)}. No model takes part.
            </p>
            <ProbeTable attackId={e.attack ?? undefined} before={f?.before ?? null} after={c.obs} afterLabel={`After round ${e.round ?? '?'}`} />
            <Flows flows={c.flows} label="Normal flows" />
          </>
        ),
      };
    }
    case 'review': {
      const r = reviewOf(e);
      const actor = actorOf(e, 'reviewer');
      if (actor === 'owner') {
        return { ...base, actor, what: `${pre(e)}approved in the Board thread`, details: <ReviewLines lines={r.lines} /> };
      }
      if (r.skipped) {
        return { ...base, actor, what: `${pre(e)}review skipped: the re-attack had already failed`, details: <p>The plain-code result decides, so there was nothing to review.</p> };
      }
      return {
        ...base,
        actor,
        what: `${pre(e)}reviewed the diff and the evidence: ${reviewWord(r.verdict)}`,
        details: <ReviewLines lines={r.lines} />,
      };
    }
    case 'pr': {
      const real = Boolean(f?.ship?.real);
      const num = /\/pull\/(\d+)/.exec(str(e.data.pr) ?? '')?.[1];
      return {
        ...base,
        actor: actorOf(e, 'publisher'),
        what: real ? `${pre(e)}opened draft pull request${num ? ` #${num}` : ''}` : `${pre(e)}draft pull request (stand-in, nothing was opened)`,
        details: (
          <Facts
            rows={[
              ['Draft pull request', f?.ship?.pr ? <MaybeLink key="pr" href={f.ship.pr} real={real} /> : 'not recorded'],
              ['Preview', f?.ship?.preview ? <MaybeLink key="pv" href={f.ship.preview} real={real} /> : null],
              ['Branch and commit', f?.ship?.branch || str(e.data.sha) ? <CommitRef key="br" e={e} t={t} sha={str(e.data.sha)} branch={f?.ship?.branch} /> : null],
            ]}
          />
        ),
      };
    }
    case 'done':
      return { ...base, actor: actorOf(e, 'fixer'), what: `${pre(e)}completed the Board task`, details: undefined };
    case 'blocked': {
      const said = str(e.data.reason) ?? str(e.data.question);
      if (e.data.skipped === true) {
        // The scanner found a hole that an open draft pull request already fixes: no question, no new task.
        return { ...base, actor: actorOf(e, 'scanner'), what: `${pre(e)}fix already open, no second fix task`, details: said ? <p className="small muted"><Inline text={said} /></p> : undefined };
      }
      return {
        ...base,
        actor: actorOf(e, 'fixer'),
        what: <>{pre(e)}asked you a question <StatusDot s={{ tone: 'amber', word: 'Needs you' }} /></>,
        details: <p className="quote"><Inline text={said ?? 'The question was not recorded.'} /></p>,
      };
    }
    default: {
      const said = str(e.data.text) ?? str(e.data.reply) ?? str(e.data.message) ?? str(e.data.reason);
      return {
        ...base,
        actor: actorOf(e, /owner/i.test(e.kind) ? 'owner' : 'factory'),
        what: `${pre(e)}${e.kind.replace(/_/g, ' ')}`,
        details: said ? <p className="quote"><Inline text={said} /></p> : undefined,
      };
    }
  }
}

// The chip says the actor's type, and only when the type changes from the row above. A "code" row needs
// no chip: its name is its type.
function Actor({ who, chip }: { who: string; chip: boolean }) {
  const type = typeOf(who);
  const tag = chip && (type === 'agent' || type === 'you') ? type : null;
  return (
    <span className="actor" title={WHO[who]}>
      <span className="actor-name">{who}</span>
      {tag ? <span className={`actor-tag${tag === 'you' ? ' you' : ''}`}>{tag}</span> : null}
    </span>
  );
}

// The legend explains only what shows on the page.
function Legend({ types }: { types: Set<ActorType> }) {
  const parts: ReactNode[] = [];
  if (types.has('agent')) {
    parts.push(
      <span key="a">
        <strong>agent</strong> marks an agent: the scanner and the publisher claim Board tasks, the fixer agent and the reviewer agent are Factory Droids (the fixer with edit-only tools, the reviewer read-only). The publisher opens draft pull requests and cannot merge.
      </span>,
    );
  }
  if (types.has('code')) parts.push(<span key="c"><strong>code</strong> is plain code run by the worker, with no model: the attacks, the re-attacks and the normal flows.</span>);
  if (types.has('you')) parts.push(<span key="y"><strong>you</strong> is the owner, who merges.</span>);
  if (!parts.length) return null;
  return <p className="muted small act-legend">{parts.map((p, i) => <span key={i}>{i ? ' ' : ''}{p}</span>)}</p>;
}

export function activityCount(t: Trace): number {
  return t.events.length;
}

export function Activity({ t }: { t: Trace }) {
  const byId = new Map(t.findings.map((f) => [f.id, f]));
  const lines = t.events.map((e) => lineOf(e, t, e.attack ? byId.get(e.attack) : undefined));
  if (!lines.length) return <p className="muted">No records yet.</p>;
  const chipped = new Set<ActorType>();
  const chips = lines.map((l, i) => {
    const show = i === 0 || typeOf(lines[i - 1].actor) !== typeOf(l.actor);
    if (show) chipped.add(typeOf(l.actor));
    return show;
  });
  if (lines.some((l) => l.actor === 'code')) chipped.add('code');
  return (
    <>
      <ol className="activity">
        {lines.map((l, i) => {
          const off = offset(l.e.ms, t.t0);
          const standIn = !boardReal(l.e);
          return (
            <li key={l.e.key} className="act">
              <div className="act-line">
                <Actor who={l.actor} chip={chips[i]} />
                <span className="act-what">{l.what}</span>
                <span className="act-when">
                  {l.e.ms !== null ? <LocalTime ms={l.e.ms} mode="clock" /> : 'no time'}
                  {off ? <span className="act-off">{off}</span> : null}
                </span>
              </div>
              <details className="act-details">
                <summary>Details</summary>
                <div className="act-body">
                  {l.task ? (
                    <p className="small">
                      <BoardTask id={l.task} standIn={standIn || t.dryRun} sample={t.sample} />
                    </p>
                  ) : null}
                  {l.details}
                  <RawRecord e={l.e} />
                </div>
              </details>
            </li>
          );
        })}
      </ol>
      <Legend types={chipped} />
    </>
  );
}
