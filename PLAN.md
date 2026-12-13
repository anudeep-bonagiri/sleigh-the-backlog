# Build plan: deploy-time security factory (Sleigh the Backlog, Dec 13 2026)

Submit by **5:45 PM PT** on https://community.vercel.com/hackathons/sleigh-the-backlog/rules
Guide: https://sleigh-backlog-deck.vercel.app/guide. Setup state: `SETUP.md` (owned by the setup session).
Product name: **Riposte** until picked. Code names: `elf-orders` (sample app), `guard` (the factory).

## 1. What we are building, in one paragraph

Every time a Vercel app deploys, Riposte boots a copy of it in a Vercel Sandbox and runs a fixed set of
real attacks against the copy. Each attack that gets in becomes a task on a private Vercel Board channel.
A Factory Droid (Droid SDK, edit-only tools) claims the task and writes the smallest fix. A second,
read-only Droid reviews the diff against the attack evidence. Then plain code, not a model, attacks the
fixed copy again and re-runs the app's normal flows. If the attack still gets in, Droid gets the new
evidence and tries again (up to 3 rounds), otherwise it asks the owner. A fix that survives becomes a
branch, a Vercel Preview and a draft pull request, and the Board task is completed with the before and
after. A person merges. A weekly sweep keeps it running after today.

Inspired by Antibody (HackHarvard 2026, Factory Droid SDK prize). Built fresh today. Differences: runs on
every deploy, Board is the spine, attacks and checks run in Vercel Sandbox, a second Droid reviews, and
we measure before/after.

## 2. Judging map (30 points: usefulness, creativity, impact, 1 to 10 each, ties go to usefulness)

| Criterion | What judges must see | Where |
|---|---|---|
| Usefulness: "Can the owner use and check the result? Show one real task." | A real hole in a running app, the fix, the proof, a PR the owner can merge | Video 0:00 to 1:30, run page |
| Creativity: "Which creative choice made the result better? Show it in action." | The attacker checks the fixer: a first fix that passed review but failed the re-attack, fixed in round 2 | Video 1:00 to 1:30 |
| Impact: "Compare time, quality or what's now possible." | Measured: attacks that got in before vs after, minutes from deploy to PR, flows still passing | Video 2:15 to 2:45, run page header |
| Best use of Vercel Board | One task traced from intake, through claim and handoff (scanner, fixer, reviewer), to the verified result | Video 0:15 to 2:15, timestamp in description |
| Best use of Factory Primitives | Droid producing a patch, a custom read-only reviewer droid, and how the fix was validated | Video 1:00 to 1:30, timestamp in description |

Submission must include: roster, what we built today, who it helps, what Factory and Vercel each did,
a working deployment, one sample input with steps and the expected result, a Public or Unlisted YouTube
video of 3 minutes or less, challenge names with timestamps. Test video and links signed out.

## 3. Architecture

```
elf-orders (Next.js on Vercel, Git-connected, fake data, 3 seeded holes)
   | deployment.succeeded webhook (Vercel)
   v
guard-web (Next.js on Vercel)
   /api/intake/deploy  -> verifies signature, creates Board task  [step=scan]  in factory-security (private)
   /api/try            -> "Scan now" button for judges, same task, rate limited
   /api/cron/sweep     -> weekly Vercel Cron, one scan task per connected project
   /  and /runs/[id]   -> public read-only run pages (run records from Vercel Blob)
   |
   v  Board tasks (claim with leases, labels, needs)
guard-worker (Node, runs on the MacBook during the event; one process, four Board profiles)
   scanner  : claim step=scan -> Sandbox.create(elf-orders@sha) -> build + start -> attacks + smoke
              -> per attack that got in, one plan in one write: fix, review (needs fix), publish (needs review)
                 [step=fix|review|publish, attack, run, ref, try, scan=<scan task>]; scan thread found=<n>
   fixer    : claim step=fix -> git worktree on branch guard/<run>-<attack>
              -> Droid SDK session (edit-only tools, Gateway model) -> commit
              -> checker: push branch -> Sandbox from branch -> same attacks + smoke (plain code)
              -> still open: next round with new evidence (max 3) | held: complete "held in round N at <sha> on <branch>"
              -> not held after 3 rounds: block, ask the owner
   reviewer : claim step=review -> read-only Droid (~/.factory/droids/evidence-check.md) on the fixer's result
              and run records -> PASS: complete, verdict=pass on the fix thread, check mark on the handover
              | BLOCKED: block for the owner | FAIL: next try with the reviewer's gaps as a note
   publisher: claim step=publish -> gh pr create --draft, complete with the PR link at once,
              Preview from the Vercel API (newest READY deployment of the branch) in a reply; scan thread fixed=<n>
   owner    : replies on a blocked task. "yes" on a review approves it (publish becomes ready); any other
              text cancels the try and files the next plan with the reply as a quoted note for the fixer
   every step writes a run record to Vercel Blob for the public page
```

Why the worker is local: the Droid SDK starts a `droid` process, which a Vercel Function cannot host.
Stretch: run Droid inside the Sandbox instead (section 9).

## 4. Components and acceptance checks

### 4.1 `elf-orders/` sample app (no sign-in needed to build)
Next.js App Router, TypeScript, in-memory fixtures only, all data fake. Users `alice`, `bob`, `admin`.
Login: `POST /api/login {user}` sets an HMAC-signed `session` cookie (secret from env, fake default).

Seeded holes, each with one deterministic attack:
- **A1 order IDOR.** `GET /api/orders/[id]` returns any order with no owner check. The page `/orders/[id]`
  uses a shared `getOrderForUser()`; the API route has its own lookup. A fix to the page alone leaves the
  API open, which is what the re-attack catches. Attack: log in as bob, fetch alice's order 1001.
- **A2 open admin export.** `GET /api/admin/export` returns every customer with no auth. Attack: no cookie.
- **A3 debug leak.** `GET /api/debug` returns config including `ELF_PAYMENTS_KEY=demo-not-a-real-key`.
  Attack: plain GET, look for the key. Never use a real-looking provider prefix (push protection).
- **A4 price tamper (second input, not on main).** Branch `bad-change` adds `POST /api/checkout` that
  trusts a client-sent price. Attack: buy item 1 with price 0. Returns "not applicable" when the route is absent.

Normal flows for the smoke check (must keep passing after any fix): home 200, alice sees her own order,
admin with session can export, bob's order list shows only bob's orders, checkout at the real price works
(when present).

Done when: `npm run build` passes, the 3 attacks succeed against `npm start`, smoke passes, deployed on
Vercel from a GitHub repo so every branch gets a Preview.

### 4.2 `guard/attacks/` attack and smoke suite (plain code)
`runAttacks(baseUrl) -> [{ id, title, succeeded, applicable, evidence: { request, status, snippet } }]`
and `runSmoke(baseUrl) -> [{ name, ok, detail }]`. Host allowlist: only the Sandbox domain,
`elf-orders*.vercel.app` and localhost. Anything else throws. Done when: 3 of 3 succeed on the vulnerable
app, 0 of 3 on a hand-fixed copy, smoke passes on both.

### 4.3 `guard/worker/` the factory loop
Modules: `board.ts` (wraps `vercel board ... --json` with `--as <role>`), `sandbox.ts` (boot a ref, return
URL, stop), `droid.ts` (fixer and reviewer sessions), `git.ts` (worktree, branch, push, PR), `runs.ts`
(run record to Blob), `main.ts` (claims tasks in a loop).

Board usage (CLI, user's `vercel login`, profiles `intake`, `scanner`, `fixer`, `reviewer`, `publisher`):
```
vercel board channels create factory-security --private
vercel board tasks claim --ready factory-security --label step=scan --wait 10m --json --as scanner
vercel board reply "<id>" --file evidence.md --as scanner
vercel board tasks create factory-security --file plan.json --idempotency-key <run>-<attack> --json --as scanner
vercel board label "<scan id>" found=3 fixed=0 --as scanner
vercel board tasks claim --ready factory-security --label step=fix --wait 10m --json --as fixer
vercel board tasks renew "<id>" --as fixer          # during long Droid rounds
vercel board tasks complete "<id>" "held in round 2 at <sha> on guard/<run>-a1: ..." --as fixer
vercel board tasks claim --ready factory-security --label step=review --json --as reviewer
vercel board label "<fix id>" verdict=pass --as reviewer
vercel board react "<fixer handover reply>" white_check_mark --as reviewer
vercel board tasks block "<id>" "<question for the owner>" --kind needs_input --as reviewer
vercel board tasks claim --ready factory-security --label step=publish --json --as publisher
vercel board tasks complete "<id>" "Draft PR <url>" --as publisher
vercel board tasks factory-security --state blocked --json      # owner steering, every pass
vercel board tasks unblock "<id>" --as reviewer                  # after an owner's "yes"
vercel board tasks cancel "<id>" "Owner asked for another try" --as fixer
```
plan.json is `[{ key: "fix", text, labels }, { key: "review", needs: [{ key: "fix" }] }, { key: "publish", needs: [{ key: "review" }] }]`.
Long text goes in `--file` or `--attach`. Never put `$` or backticks inline.

Sandbox (`@vercel/sandbox`, auth from `vercel link` + `vercel env pull` in `guard/`):
create from the git repo at a ref (GitHub token from `gh auth token` for a private repo), `npm ci`,
`npm run build`, `npm start` detached on port 3000, poll until 200, `sandbox.domain(3000)`, run suites,
`sandbox.stop()`. Fallback if Sandbox is slow or blocked: attack the branch's Vercel Preview with the
protection-bypass header.

Droid fixer (`@factory/droid-sdk@0.12.0`, `FACTORY_API_KEY` in `guard/.env.local`):
```ts
const session = await createSession({
  cwd: worktree,
  modelId,                                  // a "custom:" Gateway id from listModels(), never hand-built
  autonomyLevel: AutonomyLevel.Low,         // file edits and read-only commands
  restrictToolIds: [/* Read, Grep, Glob, LS, Edit, Create: confirm ids with session.listTools() */],
  systemPrompt: { type: 'preset', preset: 'droid', append: FIXER_RULES },
});
// prompt: attack evidence (request, status, snippet), smoke flows that must keep working,
// "smallest root-cause change, do not touch tests or the attack suite"
// outputFormat JSON schema: { diagnosis, change, files[], confidence, summary, lesson }
```
Keep the session open across rounds so Droid remembers what it tried. Model ladder: round 1 a fast model,
rounds 2 and 3 a stronger one (ids from `listModels()`).

Droid reviewer: second session, `restrictToolIds` read-only, system prompt = contents of
`~/.factory/droids/evidence-check.md`, input = issue, attack evidence, diff, smoke results.
Output PASS, FAIL or BLOCKED with one next action per gap. BLOCKED or low confidence -> `tasks block` and
ask the owner in the thread. The re-attack still runs either way; the reviewer never replaces it.

Checker: push branch, boot it in a Sandbox, run attacks + smoke. Pass = the attack no longer gets in AND
every smoke flow still passes. Otherwise next round with the new evidence. After round 3: `tasks block`.

Shipper: `gh pr create --draft` with diagnosis, before/after table, smoke table, rounds, Preview link,
and "Merging is your call." Then reply in the Board thread and complete the task. Never merge. Per the Board
docs, a Board message is not proof a person approved, so approval is the GitHub review and merge.

Owner steering (built): each loop pass lists blocked tasks in factory-security and reads the replies a
person (not one of our profiles) posted after the worker's "Blocked:" reply. "yes" or "approve" on a
blocked review: the review is unblocked with approved=owner, the reviewer claims it and completes it as
"owner approved", and publish becomes ready. Any other text on a blocked fix or review: the try's open
tasks are canceled and a new fix, review, publish plan is filed with the reply as a quoted note for the
fixer. The note is data; it never changes the fixer's tools or limits. Merging stays on GitHub.

Done when: one deploy of elf-orders produces, with no hands: a scan task, 3 fix tasks, 3 draft PRs with
Previews, and 3 completed tasks with before/after, in under 15 minutes.

### 4.4 `guard/web/` public site + intake (Vercel)
- `/` what it is in 2 lines, latest run header (attacks before/after, minutes deploy to PR), "Scan now".
- `/runs/[id]` timeline: intake, scan, each fix round, review verdict, re-attack result, PR, Preview.
- `/api/intake/deploy` Vercel webhook (`deployment.succeeded` for elf-orders), verify `x-vercel-signature`
  (HMAC-SHA1 of the raw body with the webhook secret), then create the scan task. Fallback if Board writes
  from the Function are blocked: the worker polls the Vercel deployments API every 20 s instead.
- `/api/try` same task, one per 5 minutes.
- `/api/cron/sweep` weekly Vercel Cron.
- Run records: worker writes `runs/<id>/<seq>.json` to Vercel Blob; the page uses `list()` and reads the
  newest, so CDN caching never serves a stale record.

Done when: the site works signed out and shows a real run.

## 5. Your setup checklist (in this order)

1. Finish SETUP.md steps 1 to 5 (credits, voucher form, join the hackathon, Factory BYOK to Gateway, Droid CLI login and model).
2. Factory API key for the SDK: app.factory.ai/settings/api-keys. Put it in `~/dev/hackathons/sleigh-the-backlog/guard/.env.local` as `FACTORY_API_KEY=...`. Never paste it in chat or on the Board.
3. Board: `vercel board channels create factory-security --private` (unfixed holes stay private, as Vercel's Board docs advise). Keep `backlog` for anything public-facing.
4. Run `gh auth status` (repos, PRs, Sandbox clone).
5. Say "go repos" when you're OK with two new GitHub repos under anudeep-bonagiri (`elf-orders`, `guard`), private for now, public at submission so judges can open the PRs.
6. Pick the name.

## 6. Timeline (guide targets in bold)

| Time | Milestone |
|---|---|
| 11:50 to 12:30 | elf-orders built and deployed, attack + smoke suite passing, Board private channel, sign-ins done |
| 12:30 to 1:00 | Worker: claim scan task, Sandbox boot, attacks, findings posted to Board |
| **1:00** | **One working example**: one finding fixed by Droid by hand-run script, re-attacked, PR opened |
| 1:00 to 2:30 | Full loop automated: webhook intake, fixer + reviewer + checker rounds, shipper, run records |
| 2:30 to 3:00 | Public site with run pages |
| **3:00** | **Second input**: push `bad-change`, caught with no hands. Owner-steering and ask-the-owner cases |
| 3:00 to 4:00 | Measure numbers on 3 clean runs, weekly cron, polish copy |
| **4:30** | **Another team tests the link** signed out |
| **5:00** | **Record and upload video**, write the description |
| **5:35** | **Submit**, save confirmation |

## 7. Cut order if behind
1. Owner steering by Board reply (keep the ask-the-owner block).
2. Webhook intake (post the scan task by hand with the CLI; say so honestly).
3. Public run pages beyond one run (the Board thread and PRs carry the demo).
4. Reviewer droid (keep the plain-code re-attack, never cut that).
5. Sandbox (attack Previews with the bypass header instead).

## 8. Demo video (3:00 max)
| Time | Show |
|---|---|
| 0:00 to 0:15 | elf-orders: log in as Bob, open Alice's order 1001. "Any user can read any order." |
| 0:15 to 1:00 | Deploy. Board task appears. Sandbox log: 3 of 3 attacks get in. Fix tasks queued. |
| 1:00 to 1:30 | Droid fix, re-attack still gets in through the other path (page or API), round 2, re-attack blocked, smoke still green, reviewer PASS on the evidence. |
| 1:30 to 2:15 | Board thread: diff, before/after, Preview. Draft PR. The owner merges on GitHub. |
| 2:15 to 2:45 | `bad-change` deploy caught with no hands. Measured numbers. |
| 2:45 to 3:00 | "Riposte attacks every deploy, so you don't find out from a leak." |

Only claim what the run records show. If round 1 never misses in practice, say "the re-attack is what
decides", not that it caught a miss.

## 9. Stretch (only after the 3:00 milestone)
- Droid inside the Sandbox (droid CLI installed in the Sandbox, `FACTORY_API_KEY` via env) so the whole loop runs on Vercel.
- Factory Workstream fixing all findings of a run in parallel (`droid.unstable.workstreams.start()`).
- Factory Automation for the weekly sweep, alongside or instead of the Vercel Cron.
- Sign in with Vercel so other owners can connect their own projects (ownership proof, as Antibody did).

## 10. Safety rules (non-negotiable)
- Attacks only hit hosts on the allowlist (our Sandbox copies, elf-orders deployments, localhost).
- Fake data only. No real keys anywhere, including the planted one.
- Droid edits files only, in a worktree, on a branch. It never merges, never deploys production.
- Unfixed findings live in the private channel.
- Secrets live in `.env.local` files that are gitignored. Never on the Board, in the video or in chat.

## 11. Facts for the pitch (checked Dec 13)
- Veracode, July 2025: 100+ models, 80 coding tasks, code failed security tests in 45% of cases.
- CVE-2025-48757 (Lovable, 2025): generated apps without database access rules; anyone could read or write tables. Critical.
- Tea, July 2025: misconfigured storage, about 72,000 images exposed, about 13,000 selfies and IDs.
- Do not use the "170 of 1,645 Lovable apps" figure (no primary source).
