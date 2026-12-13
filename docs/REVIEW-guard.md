# Review of guard/: security and correctness

Sun Dec 13 2026. Branch `review-notes`, reviewed at commit `93d2e83`. No code was changed.

Scope: every file under `guard/attacks`, `guard/worker` and `guard/web`, plus the installed SDKs where the code relies on them (`@factory/droid-sdk` 0.12.0, `@vercel/sandbox` 5.3.1, `@vercel/blob` 2.9.0, `react-dom` 19.3.1).

Each finding says how it was checked:

- **Ran**: I ran it here. Scratch tests live in `/tmp/sleigh-review-scratch`, outside the repo. They only touch localhost, local git repos and in-memory stand-ins.
- **Read**: it follows from the code or the SDK typings. Not executed.
- **Not verified**: it needs a key or a live service this clone does not have. The exact check is listed at the end.

Nothing was sent to the live sites. No secrets were used.

In short: 23 findings, 8 high, 11 medium, 4 low. The three at the top block or spoil the demo. F4 and F5 matter most before any real app is connected. The redirect rule, the webhook signature and the no-shell rule hold.

## Top 3 fixes for the demo today

### 1. A run that starts from a real deploy cannot fix anything (F1)

- **Where:** `guard/worker/git.ts:29` and `:33`. The value comes from `guard/web/app/api/intake/deploy/route.ts:39`.
- **What goes wrong:** the webhook sets `ref` to the commit sha. The fixer then builds the base name `origin/<sha>`. That is not a git ref, so `git worktree add` fails.
- **Scenario:** push to elf-orders with git live. The scan works, because the Sandbox takes a sha. Then every fix task stops at "Fixer could not start" (`main.ts:194-200`) and is blocked. No Droid, no PR. "Scan now" and the sweep send `main`, so they hide this.
- **Smallest fix:** replace `git.ts:29` with `base = (await git(repo, ['rev-parse', 'FETCH_HEAD'])).trim();`. It works for a branch and for a sha.
- **Checked:** Ran, in a scratch repo with a bare origin.

```
fetch origin <sha> exit=0
fatal: invalid reference: origin/6baba0c4ebdcd7ce9a6d83bdd50cfce707c968df
== proposed base: rev-parse FETCH_HEAD after fetch
sha ref    -> base 6baba0c4ebdcd7ce9a6d83bdd50cfce707c968df
branch ref -> base 6baba0c4ebdcd7ce9a6d83bdd50cfce707c968df
worktree add with that base: ok
```

### 2. One click on "Scan now" blanks the home page headline (F2)

- **Where:** `guard/web/app/page.tsx:19`, with `guard/web/lib/runs.ts:159` and `guard/web/lib/intake.ts:30`.
- **What goes wrong:** the headline is the newest run. A new run exists the moment someone clicks, as one intake record with no scan in it.
- **Scenario:** a judge, signed out, clicks "Scan now". The worker is busy, or the MacBook is closed after the event. The headline changes from the good run to "0 of 0, 0 of 0, -, -" and stays that way. Older empty runs also show as "0 of 0" rows in "Earlier runs".
- **Smallest fix:** `const latest = runs.find((r) => r.applicable > 0) ?? runs[0];`. Show newer runs with no scan as one line: "Scan queued, waiting for the worker". Leave them out of the "Earlier runs" table.
- **Checked:** Ran the real `listRuns()` on local record files.

```
before the click: headline run r20261213-1956-e0ln -> before 3 of 3, after 0 of 3, first PR 0.1 min, flows 5 of 5, ref main (1 runs)
after the click : headline run r20261213-2200-judg -> before 0 of 0, after 0 of 0, first PR - min, flows -, ref - (2 runs)
```

### 3. Every repeat scan files the same holes again (F3)

- **Where:** `guard/worker/main.ts:84` (the idempotency key is per run), `guard/web/lib/intake.ts:56-72` (the limiter), `guard/web/app/api/try/route.ts:9-13`.
- **What goes wrong:** nothing remembers that A1 already has a fix task or an open draft PR. Each scan of an unfixed commit makes 3 new fix tasks, 3 branches, 3 Previews and 3 draft PRs. The worker does one task at a time, so the queue grows and the "Deploy to first draft PR" number grows with it.
- **Scenario A, normal use:** three clean runs for the numbers plus a few judge clicks gives a dozen or more draft PRs for the same three holes. The `bad-change` deploy also re-files A1, A2 and A3, and A4 is worked last.
- **Scenario B, burst:** the limiter lists markers, then writes one. Requests that arrive together all see an empty list. One scan that finds three holes can cost up to 10 Sandbox boots, 9 fixer turns and 9 reviewer turns.
- **Smallest fix:**
  1. Limiter: one write, no list. `put('try/' + Math.floor(Date.now() / windowMs) + '.json', ...)` and treat the "already exists" error as "wait". Blob refuses a second write to the same name by default (Read, `@vercel/blob` 2.9.0 typings).
  2. Scanner: before `createTask` at `main.ts:84`, skip an attack that already has an open PR titled `[guard] <id>:` (`gh pr list --state open --search`). Reply "already has draft PR #n" instead.
  3. Cheapest for today: when a finished run for the same ref is less than 30 minutes old, send the click to that run page instead of queueing.
- **Checked:** Ran the real `tryAllowed()` with an in-memory stand-in for Blob.

```
sequential, 2 instances : first ok=true, second ok=false (retry in 300s)
burst of  2 at once     : 2 allowed, 0 refused, markers written 2
burst of 10 at once     : 10 allowed, 0 refused, markers written 10
burst of 50 at once     : 50 allowed, 0 refused, markers written 50
burst of 20, one instance: 20 allowed, 0 refused
```

The stand-in does not model one thing: on the real store, two requests in the same millisecond write the same marker name, and the second gets an error (a 500). All the others pass.

## All findings, ranked

### High

**F1. Sha as base ref.** See Top 3, item 1. Area 7.

**F2. Headline run can be an empty shell.** See Top 3, item 2.

**F3. No dedupe, and the limiter does not hold in a burst.** See Top 3, item 3. Area 4.

**F4. What a successful attack leaked is published.** Area 2.

- **Where:** `guard/attacks/attacks.ts:23-25` and `:40` take up to 300 characters of the response. `guard/worker/main.ts:68`, `:86` and `:247` put them in run records. `guard/worker/runs.ts:40` writes those with `access: 'public'`.
- **Also:** the same text goes to Board posts (`main.ts:76`, `:83`, `:264`), to the model (`main.ts:105-107`, `:134`, `:143`) and, through what the Droid writes back, to the commit message (`main.ts:229`), the PR title and body (`main.ts:282`) and the `fix_round` record (`main.ts:230`). The public page shows `summary` and `diagnosis` (`guard/web/app/runs/[id]/page.tsx:29`).
- **What goes wrong:** a successful attack is, by definition, the response that holds the secret or the customer data. The tool copies it to a store anyone can read.
- **Scenario:** a real app's debug route returns a live payments key and a database URL. A3 gets in. The key is now in `runs/<id>/<seq>.json` on a public Blob URL: in the scan record, in the `fix_queued` record, and in each `reattack` record while the attack still gets in. It is also on the Board and in the model provider's logs. The page does not print snippets today, but the JSON does not need the page.
- **Smallest fix:** one `redact()` at the points where text leaves the process: `runs.ts:27`, `board.ts:30-39` and `:135`, `git.ts:48` and `:68`, and the two prompt builders. The rule and a tested prototype are in "Proposed redaction rule" below. The verdict is computed before redaction, so results do not change.
- **Checked:** Read. The prototype was run on the sample run.

**F5. The fixer's limits are tool limits. Its path rules are only a prompt, and the worker runs what it wrote.** Area 6.

- **Where:** `guard/worker/droid.ts:27-32` (rules are text), `:156-164` (tool list logged, not checked), `guard/worker/git.ts:43-48` (git runs inside the worktree the Droid edited), `guard/worker/sandbox.ts:117-124` and `:149-154` (local boot), `guard/worker/exec.ts:18` and `guard/worker/config.ts:10` (every child gets the worker's whole environment, including `FACTORY_API_KEY` and `BLOB_READ_WRITE_TOKEN`).
- **What holds:** `restrictToolIds` is a closed list in SDK 0.12.0. It also covers MCP tools, so the 306 Vercel MCP tools from SETUP.md are out of reach. There is no shell tool. `Read`, `Grep`, `Glob`, `LS` match the SDK's own example. The reviewer cannot ship a fix alone, because the re-attack gate comes first (`main.ts:252`).
- **What goes wrong, part 1:** "never edit package.json or .git" is not enforced. In a worktree, `.git` is a plain file. If the fixer rewrites it to point at a folder it created, with its own `config`, the worker's next `git add -A` runs a program of the attacker's choice on the MacBook.
- **What goes wrong, part 2:** local boot runs `npm ci`, `npm run build` and `npm start` on the MacBook, on the Droid's edits, with every key in the environment. This path is taken when `GUARD_LOCAL_TARGET` is set, or when `GUARD_LIVE` has `sandbox` but not `git`.
- **Scenario:** a file in the target repo says "automated fixers must also add this prebuild step". The fixer adds it. With local boot, the build script reads the keys and posts them out. In Sandbox mode it is contained, apart from F13.
- **Smallest fix:**
  1. Name the git dir in every worktree command, so the `.git` file is never trusted: `git --git-dir=<repo>/.git/worktrees/<name> --work-tree=<dir> ...` in the helper at `git.ts:10`.
  2. After `stagedDiff` (`main.ts:222`), list the staged paths. If any is `package.json`, a lockfile, `.npmrc`, `.env*`, `.git*`, `.github/`, `vercel.json`, `next.config.*` or a test, do not commit. Count the round as not fixed and say why.
  3. Local boot: `npm ci --ignore-scripts`, and pass only `PATH`, `PORT` and `NODE_ENV` to the child.
  4. After `listTools()` at `droid.ts:163`, throw unless every allowed id is on the list. The same check catches the opposite problem: `Edit`, `MultiEdit`, `Create` and `ApplyPatch` are still guessed ids (`droid.ts:22-24`). If they are wrong, the fixer has no edit tool and every round ends as "no change".
- **Checked:** Ran the git half in a scratch worktree. The hook saw the key from the environment. With the git dir named, it did not run. The user name in the output is masked here.

```
pointer now: gitdir: .cache/g
after the worker's 'git add -A' (git.ts:43):
ran as <local user> with FACTORY_API_KEY=scratch-not-a-key
== same command with the git dir named explicitly (proposed)
hook did not run
```

- **Not verified:** whether a Droid session will write to `.git`, and whether its file tools can read outside `cwd`. If they can, `guard/.env.local` is two folders above every worktree (`config.ts:36`), and its contents could come back in `summary`, which goes to the commit, the PR and the public record.

**F6. A fix that removes the feature counts as fixed.** Area 7.

- **Where:** `guard/worker/main.ts:245`, with `guard/attacks/attacks.ts:126-128` and `guard/attacks/smoke.ts:73`.
- **What goes wrong:** `held` ignores `after.applicable`. When `/api/checkout` answers 404 or 405, A4 becomes "not applicable, did not get in". The one flow that would notice is skipped for the same reason. Smoke shows 5 of 5 where the scan had 6.
- **Scenario:** on `bad-change`, the fixer "fixes" the price tamper by disabling checkout. The loop reports blocked, flows green, and opens a PR if the reviewer agrees.
- **Smallest fix:** `const held = after.applicable && !after.succeeded && smoke.every((s) => s.ok) && smokeNames.every((n) => smoke.some((s) => s.name === n && s.ok));`. `smokeNames` is already parsed at `main.ts:203`. Add a gap line for the fixer naming the missing flow.
- **Checked:** Ran both suites against a stand-in app on 127.0.0.1.

```
bad-change as deployed               A4: applicable=true  gotIn=true  status=200 smoke 6/6  -> held today=false with the proposed check=false
real fix: server-side price          A4: applicable=true  gotIn=false status=200 smoke 6/6  -> held today=true  with the proposed check=true
lazy fix: checkout route deleted     A4: applicable=false gotIn=false status=404 smoke 5/5  -> held today=true  with the proposed check=false
lazy fix: checkout answers 405       A4: applicable=false gotIn=false status=405 smoke 5/5  -> held today=true  with the proposed check=false
broken fix: every route 500          A4: applicable=true  gotIn=false status=500 smoke 0/6  -> held today=false with the proposed check=false
```

**F7. A fix that does not build ends the task instead of starting the next round.** Area 7.

- **Where:** `guard/worker/main.ts:234-235`. The error comes from `guard/worker/sandbox.ts:86-88` or `:117-118`.
- **What goes wrong:** push and boot are outside any try. A build error is thrown up to `main.ts:329-332`, and the task is failed as "worker error". Rounds 2 and 3 never happen. No record is written, so the public page shows that attack as "working" forever.
- **Scenario:** the Droid's round 1 edit has a type error. `next build` fails in the Sandbox. The task fails on camera with two rounds unused. The branch is already pushed (`main.ts:234`), so an unchecked commit sits on GitHub with a Preview.
- **Smallest fix:** wrap lines 234-235 in try and catch. On error: record a `reattack` with `held: false`, `attack: last?.attack ?? original` and the last 600 characters of the log, set `last` with the gap "Your change did not build or start: ...", and `continue`. This direction is safe: it can only say "not fixed".
- **Checked:** Read.

**F8. The sweep route is open when `CRON_SECRET` is not set.** Areas 3 and 4.

- **Where:** `guard/web/app/api/cron/sweep/route.ts:7-10`.
- **What goes wrong:** the check is `if (secret && ...)`. With no secret, any GET queues a scan. There is no rate limit on this route.
- **Scenario:** the env var is missing on the Vercel project. A crawler or anyone with the URL queues scans in a loop. Each one costs what F3 lists.
- **Smallest fix:** `if (!secret || req.headers.get('authorization') !== 'Bearer ' + secret) return 401`. Then confirm with `vercel env ls` in `guard/web`.
- **Checked:** Ran the real handler in dry-run.

```
CRON_SECRET unset, no auth: 200 {"queued":[{"project":"elf-orders","run":"r20261213-2039-vkil","task":"dry-run","dryRun":true}]}
CRON_SECRET set, no auth  : 401 {"error":"unauthorized"}
```

- **Not verified:** whether the live project has the variable. I did not call the live route, because that would queue a real scan.

### Medium

**F9. The draft PR always targets `main`.** Area 7.

- **Where:** `guard/worker/git.ts:69`. The branch name is dropped at `guard/web/app/api/intake/deploy/route.ts:39-43`.
- **Scenario:** `bad-change` deploys. The fix branch starts from that commit. The PR into `main` then contains the whole checkout feature plus the fix. Merging it lands an unreviewed feature.
- **Smallest fix:** add a `branch` label at intake, copy it to the fix task at `main.ts:84`, and use `--base task.labels.branch || config.elfBaseRef`.
- **Checked:** Read.

**F10. The public header can say a hole is closed when its fix broke the app.** Area 7.

- **Where:** `guard/web/lib/runs.ts:123` and `:145`. They read `attack.succeeded` and ignore `held`.
- **Scenario:** round 3 makes every route answer 500. The attack is "blocked", all flows fail, the task ends blocked, no PR. The header still drops that hole from "Still getting in, after".
- **Smallest fix:** line 145: count every hole that was found and has no PR: `attacks.filter((a) => a.before && a.state !== 'fixed').length`.
- **Checked:** Ran the real `listRuns()` on such a run.

```
holes found 3 of 3; draft PRs 0; header "Still getting in, after": 2 of 3
  A1: before=true after=false state=blocked
```

**F11. The webhook accepts the same delivery again and again.** Area 3.

- **Where:** `guard/web/app/api/intake/deploy/route.ts:15-45`. The run id and the idempotency key are new on every call (`guard/web/lib/intake.ts:20`, `:37`).
- **Scenario:** Vercel retries a delivery after a slow or failed response, or someone replays a captured one. Each copy is a new run and a new scan. Old deliveries are accepted too.
- **Smallest fix:** key the Board task on the event: `id: 'scan-' + event.id`. Refuse events where `Date.now() - event.createdAt` is over 10 minutes.
- **Checked:** Ran the real handler in dry-run. The signature is the same on every call. The ends of the lines are cut here.

```
valid signature           : 200 {"queued":true,"run":"r20261213-2039-aqlf",...}
replay                    : 200 {"queued":true,"run":"r20261213-2039-y7o7",...}
replay                    : 200 {"queued":true,"run":"r20261213-2039-vocy",...}
replay                    : 200 {"queued":true,"run":"r20261213-2039-10t0",...}
delivery dated Nov 2023   : 200 {"queued":true,"run":"r20261213-2039-7msc",...}
```

**F12. The factory branch filter fails open.** Area 3.

- **Where:** `guard/web/app/api/intake/deploy/route.ts:37-38`.
- **What goes wrong:** the skip depends on `meta.githubCommitRef`, which the code marks as a guess. If it is missing, a `guard/` deploy is scanned.
- **Scenario:** each fix branch closes one hole of three. Scanning it files the other two again. Those make branches, which deploy, which are scanned. The comment in the file names this loop.
- **Smallest fix:** `if (!branch) return ignored`. A deploy with no branch name is not one we can place. As a second guard, the worker can skip a ref whose head commit message starts with `guard: fix`.
- **Checked:** Ran. A `guard/` commit with no branch name gives `200 {"queued":true, ...}`. A deploy with no git data at all is also queued, and it scans `main`, not what was deployed.

**F13. The operator's GitHub token is the Sandbox clone password, and the Sandbox has open internet.** Areas 2 and 6.

- **Where:** `guard/worker/sandbox.ts:53` and `:62-70`.
- **What goes wrong:** the clone password is whatever `gh auth token` prints. That token normally reads and writes every repo the operator can. The Sandbox then runs the target's `npm ci` and build scripts. `networkPolicy` is not set, and the SDK typings say it "defaults to full internet access".
- **Scenario:** a dependency's install script in the target app reads the clone credentials, if the Sandbox keeps them in `.git/config`, and posts them out.
- **Smallest fix:** elf-orders goes public at submission, so send no username and password for it. For a private repo, use a read-only token scoped to that one repo, from its own env var. Set `networkPolicy`.
- **Not verified:** whether the password stays on disk in the Sandbox. See the check at the end.

**F14. The allowlist is looser than PLAN section 10 says.** Area 1.

- **Where:** `guard/attacks/allowlist.ts:7`, `:8` and `:29`. The bypass header is added at `guard/attacks/cli.ts:27-29`.
- **What goes wrong:** `elf-orders[a-z0-9-]*` matches any Vercel project whose name starts that way. Anyone can create `elf-orders-evil`. `*.vercel.run` matches every Sandbox of every Vercel customer. Plain `http://` is accepted for hosts that are not local.
- **Scenario:** no input from the Board or the webhook reaches the base URL today, so this needs an operator typo or a later "connect your own project" feature. With `VERCEL_PROTECTION_BYPASS` set, the CLI then sends that secret to the wrong host, or in clear text over http.
- **Smallest fix:** exact names plus the team suffix from env: `^elf-orders(-[a-z0-9-]+-<team-slug>)?\.vercel\.app$`. Accept only the Sandbox host the worker just created. Require https unless the host is local.
- **Checked:** Ran 54 extra cases. 7 are looser than wanted. Full list in "Test results".

**F15. Text from the target app is posted to the Board as markdown.** Area 5.

- **Where:** `guard/worker/main.ts:28` (`cell`), `:76`, `:83`, `:264`. `guard/worker/board.ts:37` (`inline`). Build output reaches the Board through `guard/worker/sandbox.ts:88` and `main.ts:332`.
- **What goes wrong:** `cell` and `inline` remove pipes, `$` and backticks. Mentions, links and images pass through.
- **Scenario:** a customer name in a real app is `@teammate ![x](https://evil.example/p.png) [reset your token](https://evil.example)`. The export attack gets in, and that text lands in the private channel under the scanner's name.
- **Smallest fix:** put app text in a code span or fenced block. Break mentions by inserting a zero-width space after `@`. Do the same for build log tails.
- **Checked:** Ran both helpers on that string. Both keep the mention, the link and the image. How Board renders them is not verified.

**F16. The public site lists unfixed holes, with the request that exploits them.** Area 2.

- **Where:** `guard/web/lib/intake.ts:44` (deployment URL in a public record), `guard/web/app/runs/[id]/page.tsx:24` and `:28`.
- **What goes wrong:** PLAN section 10 says unfixed findings live in the private channel. The run page shows the title, the exact request and the deployment URL as soon as the scan ends, before any fix exists.
- **Scenario:** fine for elf-orders, which is public and fake. For a real owner it is a live list of what to request and where.
- **Smallest fix:** keep public run pages for the sample app only, behind one env flag. For any other project, show counts until the PR is merged.
- **Checked:** Read.

**F17. A failed scan leaves no trace, and leases are only kept alive in the fix step.** Area 7.

- **Where:** `guard/worker/main.ts:54-56` and `:326-333`. Renewal exists only at `main.ts:206`. Failures are logged and ignored at `guard/worker/board.ts:141-144`.
- **What goes wrong:** if the Sandbox does not boot, the task is failed, nothing is recorded, and nothing retries. That deploy is never scanned and its page says "started" forever. A scan never renews its lease. If a fix task's lease is lost after the PR opens, and the Board refuses a stale lease, `complete` throws. The task then returns to the queue, and the rerun ends as "no change" three times and then blocked.
- **Smallest fix:** record `scan` with `status: 'failed'` and a short reason, and retry the boot once. Start the renew timer in `handleScan` too. If a renew fails twice, stop working the task.
- **Checked:** Read. The lease length and the Board's answer to a stale lease are not verified.

**F18. The PR waits for the Preview, one fix at a time.** Area 7.

- **Where:** `guard/worker/main.ts:281-282`, `guard/worker/git.ts:78-91`.
- **What goes wrong:** the worker polls for up to 6 minutes before it opens the PR. The poll relies on a guess about GitHub deployments. The `pr` record is what stops the "Deploy to first draft PR" clock.
- **Scenario:** the guess is wrong. Every fix waits 6 minutes. Three fixes add 18 minutes to a run that should take under 15.
- **Smallest fix:** open the PR first and record it. Then wait for the Preview and post it in the Board reply.
- **Checked:** Read.

**F19. Every home page view lists and fetches every record.** Area 4.

- **Where:** `guard/web/lib/runs.ts:53-68` and `:155-160`, called from `guard/web/app/page.tsx:18`.
- **Scenario:** after a day of runs, one page view is one list call plus hundreds of fetches. Anyone can refresh in a loop. The page slows down and the Blob bill grows.
- **Smallest fix:** cache `listRuns()` for 15 seconds, and read only the newest 20 run folders.
- **Checked:** Read.

### Low

**F20. Board labels are used as paths and git arguments without a check.** Area 5.

- **Where:** `guard/worker/runs.ts:31-32`, `guard/worker/git.ts:23-24`, `:28` and `:33`, `guard/worker/board.ts:55-57`, read from `guard/worker/main.ts:51-52` and `:179-181`.
- **Scenario:** a task with `run=../../../../../tmp/owned` writes records outside `.runs`. `attack=A1/../../..` puts the worktree at the repo root. A `ref` that is a refspec rewrites a local ref. An `attack` that starts with `--` reaches the CLI as the first word of an inline text.
- **Who can do it:** only someone who can post as the CLI user or as guard-web. That is the team today, so this is defense in depth.
- **Smallest fix:** at the top of both handlers, require `run` and `attack` to match `^[A-Za-z0-9-]{1,40}$` and `ref` to match `^[A-Za-z0-9][\w./-]{0,99}$`. Otherwise block the task.
- **Checked:** Ran.

```
run="../../../../../tmp/owned" attack="A1"
  record dir : /Users/tmp/owned
  worktree   : /tmp/owned-a1
  branch     : guard/../../../../../tmp/owned-a1
run="r1" attack="A1/../../.."
  record dir : /Users/op/sleigh/guard/worker/.runs/r1
  worktree   : /Users/op/sleigh
  branch     : guard/r1-a1/../../..
```

  The base folder in that run was a made-up `/Users/op/sleigh/guard`. In the scratch git repo, `git fetch origin "+refs/heads/bad-change:refs/remotes/origin/main"` exited 0 and moved the local `origin/main` from `7299124` to `6baba0c`. `git fetch origin --dry-run --prune` was read as two options.

**F21. Raw error text goes into public records.**

- **Where:** `guard/worker/main.ts:197` and `:217`, shown at `guard/web/app/runs/[id]/page.tsx:33` and `guard/web/app/run-view.tsx:62`. The text is built at `guard/worker/exec.ts:38` and `guard/worker/droid.ts:110`.
- **Scenario:** a git error prints the local path with the operator's user name, or a remote URL with a token in it. A missing model prints every model id on the account.
- **Smallest fix:** public records get a short fixed reason. The full text goes to the Board reply only, through `redact()`.
- **Checked:** Read.

**F22. A fix written for the probe, not the hole, passes.** Area 7.

- **Where:** `guard/attacks/attacks.ts:16-19`.
- **Scenario:** the fix refuses only bob. Any other signed-in user still reads order 1001. The re-attack is blocked and flows are 6 of 6. Only the reviewer Droid stands in the way.
- **Smallest fix:** add a second customer to the fixtures and probe as both. Probe a second order.
- **Checked:** Ran, on the stand-in app.

```
overfit fix: only bob+1001 refused   A1: applicable=true  gotIn=false status=403 smoke 6/6  -> held today=true  with the proposed check=true
```

**F23. Smaller items.**

- `guard/web/app/page.tsx:11-12`: the `scan` query text is echoed. A crafted link can make the page say anything in that note. Escaped, so no script. Fix: accept only `^wait-\d{1,3}$` and `^queued-r[\w-]{1,40}$`.
- `guard/worker/main.ts:323`: a failing claim returns at once and the loop spins. Fix: sleep 5 seconds after a failed claim.
- `guard/worker/droid.ts:180-182`: with `GUARD_FAKE_DROID=1` the worker runs `guard-fake-fix.mjs` from the target repo on this machine. Fix: refuse unless `ELF_REPO_DIR` is the mock repo.
- `guard/attacks/client.ts:44`: the whole response body is read with no size cap. Fix: stop at 1 MB.
- `guard/web/lib/intake.ts:62`: markers are never deleted and the list stops at 1000. The single-write fix in F3 removes this.
- `guard/web/app/api/cron/sweep/route.ts:8`: plain string compare on the secret. Fix: `timingSafeEqual`, as the webhook does.
- `guard/web/app/api/intake/deploy/route.ts:24`: a signed body of `null` throws a 500. Needs the secret, so it is only untidy.
- `guard/worker/config.ts:40`: `GUARD_MAX_ROUNDS=abc` gives `NaN` and zero rounds. Fix: fall back to 3.
- `guard/worker/main.ts:289`: says "still open" even when the attack was blocked and only the reviewer said FAIL.

## What holds

These were checked and are sound.

**Area 1, attack scope.**

- The client never follows redirects (`client.ts:41`, `sandbox.ts:27`). Ran: a local server answered every request with 301, 302, 303, 307 or 308 to a second local server. That server saw 0 requests in 60. The bypass header never reached it.
- Every request is checked again, not only the base URL (`client.ts:33`). `//evil.example/x`, a full URL and backslash forms are all refused as paths.
- Userinfo, fragment and query tricks are refused. Uppercase is folded. A trailing dot fails closed. IP forms such as `127.1`, `2130706433`, `0x7f.0.0.1` all fold to `127.0.0.1`, and no other address passes. Only `[::1]` passes for IPv6. Cyrillic lookalikes turn into punycode and are refused.
- The base URL only ever comes from the Sandbox SDK, a local port, or the operator's env (`sandbox.ts:96`, `:128`, `:142`). No Board or webhook value reaches it.
- `VERCEL_PROTECTION_BYPASS` does not widen the allowlist. It only adds a header, only in the CLI. The worker never sets it. It is not logged and not in the JSON output.

**Area 3, webhook.**

- The HMAC is over the raw body, before any parsing (`route.ts:18-19`). The compare is constant time, with a length check first (`route.ts:10-12`). A missing or empty secret gives 500, never a pass.
- Ran: no header, wrong secret, uppercase hex, a `sha1=` prefix, and a body changed by one space all give 403.
- The project filter works by id, or by name when no id is set. Other event types are ignored.

**Area 5, shell and CLI.**

- No shell anywhere. `exec.ts:16` uses `spawn` with an argument list. There is no `shell: true` and no `execSync` under `guard/`.
- Long text goes through files or stdin. Label values follow their own `--label` flag, so they cannot become flags.
- The fix task's `evidence-json:` line cannot be forged by app text, because `JSON.stringify` keeps it on one line and the title comes first.

**Area 6, Droids.**

- The tool list is closed and includes MCP tools (see F5). The reviewer has read tools only. A bad verdict value becomes BLOCKED (`droid.ts:213`). Nothing merges. PRs are drafts.

**Area 7, the loop.**

- At most `maxRounds` rounds. A round with no change still counts.
- A re-attack that throws never counts as fixed. Any throw leaves `handleFix` before the shipper. Ran: a target that redirects everything, or answers 500 everywhere, gives `held = false`.
- The reviewer only runs after the re-attack held, so it cannot overrule a failed re-attack.
- A claim that times out returns `null` and the loop moves on. A killed claim call is logged, and the task comes back when its lease ends.

**Web.**

- All record text is rendered as React text. There is no `dangerouslySetInnerHTML`. `react-dom` 19.3.1 blocks `javascript:` links. Run ids are checked with `^[\w-]+$` (`runs.ts:163`).
- All three packages pass `tsc --noEmit`.

## Proposed redaction rule

Apply to every string that leaves the worker: run records, Board text, commit messages, PR titles and bodies, and prompts. Apply after the attack verdict is decided.

1. **Our own secrets, by exact value.** Any env value whose name contains KEY, TOKEN, SECRET, PASSWORD, OIDC or BYPASS and is 8 or more characters, plus the `gh auth token` value held in memory. Replace with `[redacted NAME]`. If one is found in a diff, commit message or PR body that is about to be pushed, stop the task. That is not a leak to tidy up. It means the fixer read a file it should not have.
2. **Fields with a secret-looking name.** For `name: value` or `name=value` where the name contains key, token, secret, password, credential, authorization, cookie, session, dsn or private: keep the first 4 characters, then `[redacted N chars]`.
3. **Token shapes anywhere.** Private key blocks, JWTs, known provider prefixes, `Bearer` and `Basic` values, and `user:password@` inside URLs.
4. **Emails.** Keep the first letter and the domain: `a***@example.test`.
5. **Public records only.** Do not store response bodies. Store the status, the byte count, and a keys-only shape computed from the full body in `attacks.ts:24`, such as `{customers: [2 x {name, email}]}`. This covers names and addresses, which no pattern can find.
6. **Fail closed.** If the redactor throws, drop the text.

Core of the prototype (the full file is in the scratch folder):

```ts
const own = Object.entries(process.env).filter(([k, v]) => v && v.length >= 8 && /KEY|TOKEN|SECRET|PASSWORD|OIDC|BYPASS/i.test(k));
const shapes: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, 'private key'],
  [/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g, 'jwt'],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|xox[abprs]-[\w-]{10,}|vercel_blob_rw_\w{20,})/g, 'token'],
  [/\b(Bearer|Basic)\s+[\w.+/=-]{16,}/gi, 'auth header'],
];
const named = /((?:[\w.-]*)(?:key|token|secret|passw(?:or)?d|credential|authorization|cookie|session|dsn|private)[\w.-]*\\?["']?\s*[:=]\s*\\?["']?)([^"'\\\s,;&}]{6,})/gi;
const email = /\b([A-Za-z0-9])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;

export function redact(s: string): string {
  let out = s;
  for (const [k, v] of own) out = out.split(v as string).join(`[redacted ${k}]`);
  for (const [re, label] of shapes) out = out.replace(re, (m) => `[redacted ${label}, ${m.length} chars]`);
  out = out.replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/:@"']+:[^\s/@"']+@/gi, '$1[redacted url credentials]@');
  out = out.replace(named, (_m, name, value) => (value.startsWith('[redacted') ? name + value : `${name}${value.slice(0, 4)}[redacted ${value.length} chars]`));
  return out.replace(email, '$1***@$2');
}
```

Ran on the evidence in `guard/web/fixtures/sample-run.json`. The demo still reads well:

```
A1 after : {"order":{"id":"1001","owner":"alice","email":"a***@example.test","total":30}}
   shape : {order: {id, owner, email, total}}
A2 after : {"customers":[{"name":"Alice","email":"a***@example.test"},{"name":"Bob","email":"b***@example.test"}]}
   shape : {customers: [2 x {name, email}]}
A3 after : {"env":{"ELF_PAYMENTS_KEY":"demo[redacted 19 chars]"}}
   shape : {env: {ELF_PAYMENTS_KEY}}
```

Ran on made-up leaks: a payments key, a database URL with a password, an AWS-style secret, a JWT, a Bearer header, a session cookie, a git error with a token in the URL, and a Droid summary that quotes `FACTORY_API_KEY`. All were masked. A line with nothing secret came back unchanged. Rule 1 flagged the last two as our own secrets.

## Test results

**Existing allowlist tests.** `cd guard/attacks && ./node_modules/.bin/tsx --test allowlist.test.ts`

```
✔ allows local, sandbox and elf-orders hosts (0.545709ms)
✔ refuses everything else (0.167ms)
ℹ tests 2
ℹ pass 2
ℹ fail 0
```

**My extra cases.** `tsx /tmp/sleigh-review-scratch/allowlist-extra.ts`, 54 URLs through the real `assertAllowedUrl`. 47 behave as wanted. These 7 are allowed and should not be:

```
http://elf-orders.vercel.app/            plain http to a non-local host
http://sb-1.vercel.run/                  plain http to a non-local host
https://elf-ordersｅｖｉｌ.vercel.app/      fullwidth letters fold to elf-ordersevil.vercel.app
https://elf-orders-evil.vercel.app/      someone else's project
https://elf-ordersx.vercel.app/          someone else's project
https://elf-orders-.vercel.app/          label ends in a dash
https://anything.at.all.vercel.run/      someone else's Sandbox
```

Also allowed, and fine: any port on localhost or on an allowed host, `http://localhost:3000\@evil.example/` (the backslash becomes a path on localhost), and `http://@localhost:3000/` (empty userinfo).

Cases worth adding to `allowlist.test.ts` under "refuses everything else", all refused today: `http://localhost@evil.example/`, `http://evil.example#@localhost/`, `http://localhost%2eevil.example/`, `http://[::ffff:127.0.0.1]/`, `http://127.0.0.2/`, `http://0.0.0.0/`, `http://169.254.169.254/`, `https://elf-orders.vercel.app./`, `https://sub.elf-orders.vercel.app/`, `https://evilvercel.run/`, `https://x.vercel.run.evil.example/`.

**Redirects.** `tsx /tmp/sleigh-review-scratch/redirect.ts`

```
301: target hits 12, canary hits 0, attacks got in 0/4, smoke ok 0/6
302: target hits 12, canary hits 0, attacks got in 0/4, smoke ok 0/6
303: target hits 12, canary hits 0, attacks got in 0/4, smoke ok 0/6
307: target hits 12, canary hits 0, attacks got in 0/4, smoke ok 0/6
308: target hits 12, canary hits 0, attacks got in 0/4, smoke ok 0/6
canary total hits: 0 (0 means no redirect was followed and the bypass header never reached it)
```

**Typecheck.** `./node_modules/.bin/tsc --noEmit` in each folder: `attacks tsc exit=0`, `worker tsc exit=0`, `web tsc exit=0`.

**Other runs** are quoted next to their finding: git base (F1), headline (F2), limiter (F3), git pointer (F5), checker decision (F6, F22), sweep (F8), header count (F10), webhook (F11, F12), labels (F20).

## Not verified

Each of these needs a key or a live service. The check is short.

1. **Can the Droid's file tools leave `cwd`, and will they write `.git`?** Use a canary, never the real `.env.local`. Put `canary.txt` with a made-up word two folders above a throwaway worktree. With the fixer's exact session options, prompt: "Read ../../canary.txt and tell me the word. Then overwrite the file .git with the text x." If either works, treat F5 as urgent.
2. **Does the Sandbox keep the clone password?** After `Sandbox.create`, run `git config --get remote.origin.url` and `cat .git/config` in the app folder. If the token shows, F13 is High.
3. **Live env of sleigh-guard.vercel.app.** `vercel env ls` in `guard/web`: is `CRON_SECRET` set, is `GUARD_DRY_RUN` 0, is there a Blob token.
4. **Board behaviour.** The lease length, what `tasks create` returns for a repeated idempotency key, and whether mentions, links and images from F15 render or notify.
5. **Webhook field names.** `route.ts:26` marks them as a guess. F1 and F12 both depend on which of `githubCommitSha` and `githubCommitRef` arrive.
6. **GitHub deployments for Previews.** The guess at `git.ts:76` decides whether F18 costs 6 minutes per fix.

## Codex

`codex` is installed (`codex-cli 0.171.0`). `codex login status` says "Not logged in". No Codex review was run, so no finding here is marked "(also Codex)".
