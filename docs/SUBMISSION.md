# [Name]: submission text

Sleigh the Backlog (Vercel x Factory), Dec 13 2026. Each section below is one field of the form, ready to paste. Text in square brackets still needs a value. The last section is a checklist for the team and does not go in the form.

## Elevator line

Every time a web app deploys on Vercel, [Name] boots a copy of it in a Vercel Sandbox and attacks the copy. Each attack that gets in becomes a Vercel Board task, and a Factory Droid writes a fix for it. [Name] then attacks the fixed copy again, and a fix that holds reaches the owner as a draft pull request with the before and after evidence.

## Team roster

[roster]

## What we built today

[Name] is a deploy-time security factory. We wrote it today, starting from an empty repo. It has four parts.

- `guard/attacks`: the attack suite and the smoke suite. Plain TypeScript, no model calls. It has four attacks (A1 to A4) and six checks of the app's normal flows. It refuses to send a request to any host outside its allowlist.
- `guard/worker`: the loop. It claims Board tasks, boots the app in a Vercel Sandbox, runs the Droid sessions, re-attacks every fix and opens draft pull requests.
- `guard/web`: the public site at https://sleigh-guard.vercel.app. It receives the deploy webhook and shows every run. It also has the "Scan now" button.
- `elf-orders`: a fake shop with seeded holes and fake data, in its own repo. It is the app we attack.

What happens on one deploy:

1. `elf-orders` deploys. Vercel sends a `deployment.succeeded` webhook to `/api/intake/deploy` on our site. The route checks the `x-vercel-signature` header and creates a scan task on the private Vercel Board channel `factory-security`.
2. The scanner claims the task. It boots that commit in a Vercel Sandbox, then runs the attack suite and the smoke suite against the Sandbox URL. It replies in the task thread with the evidence and creates one fix task per attack that got in.
3. The fixer claims a fix task. A Factory Droid session with edit-only tools works in a git worktree on the branch `guard/<run>-<attack>`. It returns a structured result, and the worker commits the change.
4. The worker pushes the branch and boots it in a fresh Sandbox. The same attack and the same smoke flows run again. This check is plain code.
5. If the attack still gets in, or a normal flow broke, the same Droid session gets the new evidence and tries again. The limit is 3 rounds.
6. If the attack is blocked and every flow passes, a second Droid session with read-only tools reviews the diff against the evidence. It answers PASS, FAIL or BLOCKED. FAIL starts another round with the reviewer's gaps.
7. On PASS the worker waits for the branch's Vercel Preview and opens a draft pull request. It posts both links in the Board thread with the before and after, then completes the task. [Name] never merges. A person merges on GitHub.
8. If no fix holds after 3 rounds, the worker blocks the task with a question for the owner. It does the same when the reviewer answers BLOCKED or the Droid reports low confidence.

Limits today:

- One app is connected, `elf-orders`. The four attacks are written for it. Another app needs its own attacks and flow checks.
- The worker runs on our laptop. The Droid SDK starts a local `droid` process, and a Vercel Function cannot host one. A run only moves while the worker is running.

Credit: the idea follows Antibody (HackHarvard 2026, Factory Droid SDK prize). What is new here: it runs on every deploy, Vercel Board carries every task, the attacks and checks run in Vercel Sandbox, and a second Droid reviews each fix.

## Who it helps

The owner of a web app on Vercel who ships often and has nobody to review security. A build passes and a deploy succeeds even when an access check is missing. Our sample app shows this: `elf-orders` builds and deploys without an error, and it serves any order to any signed-in user.

Why this matters:

- Veracode's 2025 GenAI Code Security Report (July 2025) covered more than 100 models and 80 coding tasks. AI-generated code failed security tests in 45% of cases.
- CVE-2025-48757: apps built on Lovable shipped without row level security, so anyone could read or write their tables.
- The Tea app breach (July 2025) exposed about 72,000 images, including about 13,000 selfies and ID photos.

With [Name] the owner does not have to find the hole first. They get a draft pull request with the evidence, and the merge stays their decision.

## Working deployment

https://sleigh-guard.vercel.app

It is public and needs no sign-in. Two more links:

- One finished run: https://sleigh-guard.vercel.app/runs/[run-id]
- The app it attacks: https://elf-orders.vercel.app (a fake shop with fake data, vulnerable on purpose)

## One sample input

The input is one deploy of a web app. Our sample is `elf-orders` at branch `main`. It has three seeded holes, and the suite has one attack for each.

| Attack | Request | What it shows |
|---|---|---|
| A1 | Signed in as bob: `GET /api/orders/1001`. Order 1001 belongs to alice. If the API route refuses, the attack tries the page `/orders/1001`. | Any signed-in user can read any order. |
| A2 | `GET /api/admin/export` with no cookie. | The customer export has no admin check. |
| A3 | `GET /api/debug` with no cookie. | The debug route returns the payments key. The key is a planted fake, `demo-not-a-real-key`. |

The "Scan now" button on the site submits this input. A push to the `elf-orders` repo submits it too, through the deploy webhook.

## Steps to try it

1. Open https://sleigh-guard.vercel.app in a browser. No account is needed.
2. Click "Scan now". The page answers "Scan queued as run" with the new run id. The limit is one scan per 5 minutes for all visitors together. If the page asks you to wait, skip this step and use the run that is already listed.
3. Click the run id next to "Latest run". Reload the page to see new steps. Each step adds one row to the timeline.
4. When a row says "Draft PR", open its two links: the draft pull request on GitHub and the Vercel Preview of the fix.
5. Optional check by hand. Open https://elf-orders.vercel.app/api/admin/export signed out. That request is attack A2. Then open the same path on the Preview link of the A2 fix.

A new scan needs our worker, which runs on our laptop during the event. If your run shows 0 of 0 and a single "Deploy received" row, the worker has not claimed it yet. The finished run linked under "Working deployment" shows the same page for a run that completed.

## Expected result

A full run takes about [MEASURE: median minutes from "Scan now" to the last draft PR, over the measured runs] minutes. For `main` with its three holes, the run page shows:

- "Attacks that got in, before": 3 of 3. A4 does not count on `main`, because `main` has no checkout route.
- "Still getting in, after": [MEASURE: "Still getting in, after" on the finished run, target 0 of 3].
- "Deploy to first draft PR": [MEASURE: "Deploy to first draft PR" on the finished run] min.
- "Normal flows passing after": [MEASURE: "Normal flows passing after" on the finished run, target 5 of 5].
- One table row per attack. Before says "got in". After says "blocked". The row ends with the links "Draft PR" and "Preview".
- A timeline. A fix that held in round 1 has the rows "Fix task queued", "Droid fix (round 1)", "Re-attack (round 1)", "Reviewer Droid (round 1)", "Draft PR (round 1)" and "Task completed (round 1)". A fix that needed another round has "Droid fix", "Re-attack" and "Reviewer Droid" rows for round 2 as well.

Each draft pull request has a title that starts with `[guard]`. That tag is literal. Its body has the diagnosis, a before and after table for the same attack, the smoke flows on the fixed build, the rounds and the Preview link. It ends with "Merging is your call."

[Name] merges nothing. If no fix holds after 3 rounds, that attack's row says "asked the owner" and it has no pull request.

## Video

[video link]

YouTube, Unlisted. Length: [MEASURE: length of the final video, limit 3:00].

## Optional challenges and video timestamps

**Best use of Vercel Board.** Timestamp: [MEASURE: start of the Board thread shot in the final video, script target 1:30]. The chain starts at intake, at [MEASURE: start of the deploy shot in the final video, script target 0:15].

Our site files a scan task when the deploy webhook arrives, and the scanner claims it. The scanner hands off by filing one fix task per hole, with the attack evidence. We then follow one fix task down its Board thread to its result. The fixer claims it and replies once per round. The reviewer posts its verdict in the same thread. The task is completed with a result line: the before and after, plus links to the draft pull request and the Preview. The owner inspects it in the `factory-security` channel. The same steps are public on the run page, with the time of each one since the deploy.

**Best use of Factory Primitives.** Timestamp: [MEASURE: start of the Droid fix shot in the final video, script target 1:00].

A Droid produces a patch for the hole: a commit on `guard/<run>-<attack>` plus a structured result with its diagnosis. We validate it by running the same attack and the smoke flows against a fresh build of that commit in a Vercel Sandbox. A read-only reviewer Droid then checks the diff against that evidence. In the video the first patch fails this check and the second one passes.

## How we used Factory

- **Droid SDK session as the fixer.** `guard/worker/droid.ts` calls `createSession` from `@factory/droid-sdk` 0.12.0, once per fix task. The session's `cwd` is a git worktree of `elf-orders`. This is the step that writes the patch.
- **Tool limits.** The fixer session has `autonomyLevel: AutonomyLevel.Low` and `restrictToolIds` set to Read, Grep, Glob, LS, Edit, MultiEdit, Create and ApplyPatch. It can read and edit files. It has no tool that runs a command, so it cannot push or merge.
- **Structured output.** Every fixer turn returns JSON that matches a schema: `diagnosis`, `change`, `files`, `confidence`, `summary` and `lesson`. The worker puts the diagnosis and the change into the Board reply and the pull request. A `confidence` of `low` makes the worker ask the owner.
- **One session across rounds.** After a failed re-attack the next prompt goes to the same session, with the new evidence and the Droid's own last diagnosis. Round 1 uses the model named in `GUARD_MODEL_FAST`. Later rounds switch the session to `GUARD_MODEL_STRONG` with `updateSettings`. The model ids come from `listModels()`.
- **Reviewer Droid with the `evidence-check` droid file.** A second session with read-only tools (Read, Grep, Glob, LS). Its system prompt is the `evidence-check` droid file from the event's Factory kit. Its input is the diff plus what the re-attack and the smoke flows observed. It returns PASS, FAIL or BLOCKED, with a quoted observation for each check.

How we validated the Droid's patch: two checks run before the owner sees it. First, the worker boots the exact commit in a fresh Vercel Sandbox and `guard/attacks` runs the same attack and the smoke flows. The pass rule is in `guard/worker/main.ts`: the attack no longer gets in and every smoke flow passes. Second, the reviewer Droid reads the diff next to those observations. The owner can then repeat the attack on the Preview.

## How we used Vercel

- **Deploy webhook.** Starts a run. Vercel calls `/api/intake/deploy` on `deployment.succeeded` for `elf-orders`. The route verifies `x-vercel-signature` (HMAC-SHA1 of the raw body) and skips our own `guard/` fix branches. File: `guard/web/app/api/intake/deploy/route.ts`.
- **Vercel Board.** Carries every task. The site creates the scan task in the private channel `factory-security` with the labels `step=scan`, `run`, `ref`, `source` and `deployed`. The worker claims tasks by label and replies with the evidence. It creates one fix task per hole. While a fix is in progress it renews its claim every 4 minutes. It ends each task with complete or block. Four Board profiles post: `intake` for the site, then `scanner`, `fixer` and `reviewer` for the worker. Files: `guard/web/lib/intake.ts`, `guard/worker/board.ts`.
- **Vercel Sandbox.** Runs the copy we attack. `Sandbox.create` clones the repo at the commit. Then `npm ci`, `npm run build` and `npm start` run inside it. The suites attack `sandbox.domain(3000)`, and the Sandbox is stopped after. The scan uses one Sandbox and every re-attack uses a fresh one. File: `guard/worker/sandbox.ts`.
- **Vercel Blob.** Stores the run records. The worker writes one JSON file per step under `runs/<run>/`. The public run pages find them with `list()`. Files: `guard/worker/runs.ts`, `guard/web/lib/runs.ts`.
- **Vercel Preview.** Gives the owner a running copy of each fix. Every pushed branch `guard/<run>-<attack>` gets a Preview. Its URL goes into the pull request and the Board thread. The run page links it too. File: `guard/worker/git.ts`.
- **Vercel Cron.** Keeps scans coming after today. A weekly job (Mondays, 16:00 UTC) calls `/api/cron/sweep`, which files a scan task. Files: `guard/web/vercel.json`, `guard/web/app/api/cron/sweep/route.ts`.
- **Vercel hosting.** Serves both Next.js apps: the [Name] site in `guard/web` with its three API routes, and `elf-orders`.
- **Vercel AI Gateway.** Serves the models for both Droid sessions, through Factory's bring-your-own-key setting. Fixer round 1 uses [fast model id]. Rounds 2 and 3 use [strong model id].

## Judging criteria and what proves each one

| Criterion | The one thing in the demo that proves it | Where to see it |
|---|---|---|
| Usefulness: "Can the owner use and check the result? Show one real task." | One task, "Fix A1: Order IDOR: any signed-in user can read any order", ends as a draft pull request. The owner checks it by repeating the attack on the Preview, and the owner decides the merge. | Video at [MEASURE: start of the pull request shot in the final video, script target 1:55]. Run page, row A1, links "Draft PR" and "Preview". |
| Creativity: "Which creative choice made the result better? Show it in action." | The attacker checks the fixer. The same plain-code attack runs against a fresh build of the Droid's commit before any reviewer sees it. In the demo the first patch for A1 fails this re-attack through the other route, and the second patch holds. | Video at [MEASURE: start of the Droid fix shot in the final video, script target 1:00]. Run page timeline, row "Re-attack (round 1)", text "still got in". |
| Impact: "What changed? Compare time, quality or what's now possible." | The four numbers at the top of the run page. They compare the deploy before and after one run, with the minutes it took. | Video at [MEASURE: start of the numbers shot in the final video, script target 2:30]. Run page header. |

Impact in numbers, all read from run records:

- Before: 3 of 3 attacks got in on a deploy that built without an error. Nothing reported them.
- After one run: [MEASURE: "Still getting in, after" on the finished run] still get in, and [MEASURE: "Normal flows passing after" on the finished run] normal flows pass.
- Time: [MEASURE: median minutes from deploy to first draft PR, over the measured runs] minutes from deploy to the first draft pull request, over [MEASURE: number of runs measured] runs. No person acts before the merge.
- Quality: the re-attack rejected [MEASURE: number of round 1 fixes where the re-attack still got in] of [MEASURE: number of round 1 fixes in the measured runs] first fixes. Without the re-attack, each of those would have gone to review as if it worked.
- Now possible: the branch `bad-change` added a new hole (A4, checkout trusts a client-sent price). Its deploy was scanned and fixed with no person starting anything, [MEASURE: minutes from the bad-change deploy to its draft PR] minutes after the deploy.

## Before pasting (for the team, not for the form)

1. Replace `[Name]`, `[roster]`, `[video link]`, `[run-id]`, `[fast model id]` and `[strong model id]`.
2. Fill every `[MEASURE: ...]` from a run page or the worker log. Delete a line that has no measurement behind it.
3. Round 1 miss. If row A1 of the finished run shows 1 round, no patch failed the re-attack. Then change the last sentence of the Creativity row and of the Factory challenge text to "The re-attack is what decides whether a fix ships." Use the alternate shots in `docs/VIDEO_SCRIPT.md`.
4. Signed-out links. Open the run page, one "Draft PR" link and one "Preview" link in a private window. The `elf-orders` repo must be public, and its Previews must open without a Vercel login.
5. State of `main`. "Expected result" and step 5 assume `main` of `elf-orders` still has holes A1 to A3. If a fix was merged for the video, revert it or change the numbers.
6. Worker. "Scan now" only produces a run while `guard/worker` is running. If it will be off during judging, say so in "Steps to try it" and put the finished run first.
7. Webhook. Keep the webhook sentences only if the webhook is connected. If a scan task was posted by hand, say that.
8. AI Gateway. Keep that bullet only if the worker log shows Gateway ids in its `model "<name>" -> <id>` lines.
9. Fixer tools. Check that the log line `fixer session <id>: tools ...` lists only read and edit tools. The submission says the Droid cannot run commands.
10. `bad-change`. Keep the "Now possible" line only if that run reached a draft pull request with no manual step.
