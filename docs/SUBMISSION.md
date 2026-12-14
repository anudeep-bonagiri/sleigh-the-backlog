# Riposte: submission text

Sleigh the Backlog (Vercel x Factory), Dec 13 2026. Each section below is one field of the form, ready to paste. Text in square brackets still needs a value. The last section is a checklist for the team and does not go in the form.

## The form (community.vercel.com, final copy)

Project Name: Riposte

Description:

We built Riposte for people who ship to Vercel fast, often with AI-written code (slop), and don't have anyone checking security. Every time the app deploys, Riposte boots a copy in a Vercel Sandbox and tries to break into it. When an attack works (in our demo shop, bob can open alice's order with her address), a Factory Droid writes the patch, we run the same attack against a fresh build, a second Droid reviews the diff, and you get a draft PR with the before and after. Nothing ships until you merge it.

Every handoff is a Vercel Board task. The deploy webhook creates a scan task. The scanner claims it and files a fix task for each hole. The patch Droid claims the fix, then the review Droid claims the review, then the publisher opens the draft PR, and the task waits for you: merge it, or reply on the task to steer the Droid.

From Factory we used the Droid SDK (@factory/droid-sdk). The patch Droid is a createSession() session inside a git worktree that may only edit files there. The review Droid runs our custom droid, evidence-check (.factory/droids/evidence-check.md), with read-only tools.

When we tested it, 3 vulnerabilities were found. All 3 fixes held when we ran the same attacks again, and each one is waiting in its own draft PR (#4 to #6). All 5 normal flows still worked, and the first PR was up 3.2 minutes after the scan started.

Challenges: Best use of Vercel Board (0:38 in the video) and Best use of Factory Primitives (0:45).

Public Deployed URL: https://riposte-security.vercel.app

Social links:
1. https://www.youtube.com/watch?v=d3qcrPDnUW8 (final cut, 1:36)
2. https://github.com/anudeep-bonagiri/sleigh-the-backlog
3. https://github.com/anudeep-bonagiri/elf-orders/pull/4
4. https://github.com/anudeep-bonagiri/elf-orders/pull/7
5. https://riposte-security.vercel.app/deck

## Elevator line

Every time a web app deploys on Vercel, Riposte boots a copy of it in a Vercel Sandbox and attacks the copy. Each attack that gets in becomes a plan on Vercel Board: a fix task for a Factory Droid, a review task for a second Droid, and a publish task. A fix ships only after the same attack fails against a fresh build of it, and it reaches the owner as a draft pull request with the before and after evidence.

## Team roster

[roster]

## What we built today

Riposte is a deploy-time security factory. We wrote it today, starting from an empty repo. It has four parts.

- `guard/attacks`: the attack suite and the normal-flow checks. Plain TypeScript, no model calls. Four attacks (A1 to A4) and five checks of the app's normal flows. It refuses to send a request to any host outside its allowlist.
- `guard/worker`: the loop. It claims Board tasks, boots the app in a Vercel Sandbox, runs the two Droid sessions, re-attacks every fix and opens draft pull requests.
- `guard/web`: the public site at https://riposte-security.vercel.app. It receives the deploy webhook and shows every run: the findings, an Activity log of every Board handoff, and a Map tab that draws each hole from the route that leaked to its pull request. It has the "Run a scan on the demo shop" button, and a 3D tour of the latest run at `/tour`, built from the same run records.
- `elf-orders`: a fake shop with seeded holes and fake data, in its own repo. It is the app we attack.

What happens on one deploy:

1. `elf-orders` deploys. Vercel sends a `deployment.succeeded` webhook to `/api/intake/deploy` on our site. The route checks the `x-vercel-signature` header and posts a scan task to the private Vercel Board channel `factory-security`, as the `intake` profile.
2. The `scanner` profile claims the scan task. It boots that commit in a Vercel Sandbox and runs the attacks and the normal-flow checks against it. For each attack that got in, it files a plan of three tasks in one write: fix, review (needs the fix) and publish (needs the review). A hole that already has an open draft pull request is skipped, so the owner never gets the same fix twice.
3. The `fixer` profile claims the fix task. A Factory Droid session with read and edit tools only works in a git worktree on the branch `guard/<run>-<attack>` and returns a structured result. The worker commits the change.
4. The worker boots that commit in a fresh Sandbox and runs the same attack and the same normal flows again. This check is plain code. If the attack still gets in or a flow broke, the same Droid session gets the new evidence and tries again, up to 3 rounds. A fix that holds completes the fix task with "held in round N at <sha> on <branch>".
5. The `reviewer` profile claims the review task. A second Droid session with read-only tools checks the diff against the evidence and answers PASS, FAIL or BLOCKED. On PASS it labels the thread `verdict=pass` and completes. FAIL files the next try with its gaps as a note. BLOCKED asks the owner.
6. The `publisher` profile claims the publish task, opens the draft pull request at once and completes with its link. When Vercel has built the branch's Preview, it posts that link in the same thread. Riposte never merges. A person merges on GitHub.
7. The owner steers from the Board thread. A reply of "yes" on a blocked review approves it, and the publish task becomes ready. Any other reply starts a new try, with the reply passed to the fixer as a quoted note.

Limits today:

- One app is connected, `elf-orders`. The four attacks are written for it. Another app needs its own attacks and flow checks.
- The worker runs on our Mac mini. The Droid SDK starts a local `droid` process, which a Vercel Function cannot host. A run only moves while the worker is running.

Credit: the idea follows Antibody (HackHarvard 2026, Factory Droid SDK prize). What is new here: it runs on every deploy instead of on a pasted URL; every handoff is a Vercel Board task claimed by its own profile; the attacks run against a Vercel Sandbox copy, never the live app; a second Droid reviews each fix; the owner can steer a fix by replying in its thread; and a hole with an open pull request is not filed again.

## Who it helps

The owner of a web app on Vercel who ships often and has nobody to review security. A build passes and a deploy succeeds even when an access check is missing. Our sample app shows this: `elf-orders` builds and deploys without an error, and it serves any order to any signed-in user.

Why this matters:

- Veracode's 2025 GenAI Code Security Report (July 2025) covered more than 100 models and 80 coding tasks. AI-generated code failed security tests in 45% of cases.
- CVE-2025-48757: apps built on Lovable shipped without row level security, so anyone could read or write their tables.
- The Tea app breach (July 2025) exposed about 72,000 images, including about 13,000 selfies and ID photos.

With Riposte the owner does not have to find the hole first. They get a draft pull request with the evidence, and the merge stays their decision.

## Working deployment

https://riposte-security.vercel.app

It is public and needs no sign-in. Two more links:

- One finished run: https://riposte-security.vercel.app/runs/r20261213-2215-afw9
- The app it attacks: https://elf-orders.vercel.app (a fake shop with fake data, vulnerable on purpose)

## One sample input

The input is one deploy of a web app. Our sample is `elf-orders` at branch `main`. It has three seeded holes, and the suite has one attack for each.

| Attack | Request | What it shows |
|---|---|---|
| A1 | Signed in as bob: `GET /api/orders/1001`. Order 1001 belongs to alice. The attack also tries the page `/orders/1001`. | Any signed-in user can read anyone's order. |
| A2 | `GET /api/admin/export` with no cookie, and again signed in as bob. | The customer export has no admin check. |
| A3 | `GET /api/debug` with no cookie, and again signed in as bob. | The debug route returns the payments key. The key is a planted fake, `demo-not-a-real-key`. |

The "Run a scan on the demo shop" button on the site submits this input. A push to the `elf-orders` repo submits it too, through the deploy webhook.

## Steps to try it

1. Open https://riposte-security.vercel.app in a browser. No account is needed. The first card is one real finding from a live run, before and after.
2. Click "Run a scan on the demo shop". The page answers with the new run id. The limit is one scan per 5 minutes for all visitors together. If the page asks you to wait, use the finished run in the list.
3. Open the run. The steps across the top fill in as the run moves: Boot copy, Attack, Fix, Re-attack, Review, Pull request. The page refreshes itself while the run is moving.
4. On the Findings tab, each finding shows the request, what came back before the fix and after it, and the buttons "Open draft pull request" and "Open Preview".
5. Open the Map tab. It draws every hole on one line, from the route that leaked and the data at risk, through the fix and the re-attack, to its pull request, with the Board tasks of each step under it.
6. Optional: https://riposte-security.vercel.app/tour walks through the latest run in 3D, one room per step, built from the same run records.
7. Optional check by hand. Open https://elf-orders.vercel.app/api/admin/export signed out. That request is attack A2. Then open the same path on the Preview of the A2 fix.

A new scan needs our worker, which runs on our Mac mini. It stays on through judging on Dec 13. If a new run sits at Queued, the worker is off: open a finished run instead. Holes that already have an open draft pull request are not filed again, so a new scan of `main` finds the three holes but does not open new pull requests for them while #4 to #6 are open.

## Expected result

For `main` with its three holes, the finished run https://riposte-security.vercel.app/runs/r20261213-2215-afw9 shows:

- The title "3 attacks got in. All 3 are fixed."
- Scan done 31 seconds after the scan started, first fix held at 1.7 minutes, first draft pull request at 3.2 minutes, and all three in about 5 minutes. No person acted.
- One finding card per hole. Before the fix: HTTP 200 and the protected data, marked. After the fix: the same request is refused (404 or 401). Each card says 5 of 5 normal flows pass, the reviewer passed, and links the draft pull request and its Preview.
- The Activity tab lists every step with who did it (scanner, fixer, reviewer, publisher, or code for the re-attack) and its Board task.

Each draft pull request has a title that starts with `[guard]`. Its body has the diagnosis, the before and after for the same attack, the normal flows on the fixed build and the rounds. It ends with "Merging is your call."

The pull requests from that run: https://github.com/anudeep-bonagiri/elf-orders/pull/4 (A1), https://github.com/anudeep-bonagiri/elf-orders/pull/5 (A2), https://github.com/anudeep-bonagiri/elf-orders/pull/6 (A3).

## Video

[video link]

YouTube, Unlisted. Length: [MEASURE: length of the final video, limit 3:00].

## Optional challenges and video timestamps

**Best use of Vercel Board.** Timestamp: [MEASURE: start of the Board shot in the final video].

The chain starts at intake. Our site posts a scan task when the deploy webhook arrives. The `scanner` profile claims it and hands off by filing one plan per hole: a fix task, a review task that needs the fix, and a publish task that needs the review. Each step is claimed by its own profile (`fixer`, `reviewer`, `publisher`) only when the step before it is complete, and each completes with a result the next one uses: "held in round 1 at <sha> on <branch>", then the reviewer's verdict with a `verdict=pass` label and a check mark on the fixer's reply, then the draft pull request link and its Preview. The scan thread carries `found=3` and `fixed=3` labels. The owner inspects all of it in the `factory-security` channel, and steers by replying: "yes" approves a blocked review, any other text starts a new try with that note. The same steps are public on the run page, under Activity, and the Map tab draws each hole's chain from route to pull request with its fix, review and publish task ids.

**Best use of Factory Primitives.** Timestamp: [MEASURE: start of the Droid fix shot in the final video].

A Droid produces a patch for the hole: a commit on `guard/<run>-<attack>` plus a structured result with its diagnosis and its confidence. We validate it in two steps before the owner sees it. First, plain code boots that commit in a fresh Vercel Sandbox and runs the same attack and the five normal flows: the attack must fail and every flow must pass. Second, a read-only reviewer Droid checks the diff against those observations. The re-attack is what decides whether a fix ships.

## How we used Factory

- **Droid SDK session as the fixer.** `guard/worker/droid.ts` calls `createSession` from `@factory/droid-sdk` 0.12.0, once per fix task. The session's `cwd` is a git worktree of `elf-orders`. This is the step that writes the patch.
- **Tool limits.** The fixer session runs with `autonomyLevel: AutonomyLevel.Low` and `restrictToolIds` set to read tools, edit tools and `StructuredOutput`. It has no shell and no network tool, so it cannot run a command, push or merge. The worker checks the session's tool list when it starts.
- **Structured output.** Every fixer turn returns JSON that matches a schema: `diagnosis`, `change`, `files`, `confidence`, `summary` and `lesson`. The diagnosis and change go into the Board thread and the pull request. A `confidence` of `low` makes the worker ask the owner.
- **One session across rounds.** After a failed re-attack the next prompt goes to the same session, with the new evidence and the Droid's own last diagnosis. Round 1 uses `claude-sonnet-5-5`. Later rounds switch the session to `claude-opus-5-5` with `updateSettings`. Both ids come from `listModels()`.
- **Reviewer Droid with the `evidence-check` droid file.** A second session with read-only tools. Its system prompt is the `evidence-check` droid file from the event's Factory kit. Its input is the diff plus every request the re-attack sent and what came back. It returns PASS, FAIL or BLOCKED, with an observation for each check.

## How we used Vercel

- **Deploy webhook.** Starts a run. Vercel calls `/api/intake/deploy` on `deployment.succeeded` for `elf-orders`. The route verifies `x-vercel-signature`, drops events older than 10 minutes, files one task per event id, and skips our own `guard/` fix branches. File: `guard/web/app/api/intake/deploy/route.ts`.
- **Vercel Board.** Carries every handoff. Five profiles post: `intake` for the site, then `scanner`, `fixer`, `reviewer` and `publisher` for the worker. Each hole becomes a plan of three tasks linked with needs. Each claim has a 3 minute lease, renewed every minute while the work runs. The worker also uses labels (`verdict`, `found`, `fixed`), reactions, block and unblock for the owner, and reads owner replies to steer. Files: `guard/web/lib/intake.ts`, `guard/worker/board.ts`, `guard/worker/main.ts`.
- **Vercel Sandbox.** Runs the copy we attack. The worker clones the repo at the commit into a Sandbox, runs `npm ci`, `npm run build` and `npm start` inside it, and attacks the Sandbox URL. A boot took a median of 16 seconds over five runs. The scan uses one Sandbox and every re-attack uses a fresh one. File: `guard/worker/sandbox.ts`.
- **Vercel Blob.** Stores the run records, one JSON file per step under `runs/<run>/`. The public run pages read them. Every string in a record is redacted before it is written. Files: `guard/worker/runs.ts`, `guard/web/lib/runs.ts`.
- **Vercel Preview.** Gives the owner a running copy of each fix. Every pushed branch `guard/<run>-<attack>` gets a Preview. The publisher finds it through the Vercel API and posts it in the Board thread, and the run page links it. File: `guard/worker/git.ts`.
- **Vercel Cron.** Keeps scans coming after today. A weekly job (Mondays, 16:00 UTC) calls `/api/cron/sweep`, which files a scan task. Files: `guard/web/vercel.json`, `guard/web/app/api/cron/sweep/route.ts`.
- **Vercel hosting.** Serves both Next.js apps: the Riposte site in `guard/web` and `elf-orders`.

## Judging criteria and what proves each one

| Criterion | The one thing in the demo that proves it | Where to see it |
|---|---|---|
| Usefulness: "Can the owner use and check the result? Show one real task." | One hole, "Any signed-in user could read anyone's order", ends as draft pull request #4 with a Preview. The owner checks it by repeating the request on the Preview, and the owner decides the merge. | Video at [MEASURE: start of the pull request shot]. The first card on the home page. |
| Creativity: "Which creative choice made the result better? Show it in action." | The attacker checks the fixer. The same plain-code attack runs against a fresh build of the Droid's commit before any reviewer sees it, so a fix only ships when the hole is shut on a running copy, and each step is its own Board task with its own owner. Because every fix is proven against a real request, a new scan also knows a hole is already handled: scans of `main` find A1 to A3 and file nothing new while pull requests #4 to #6 are open. | Video at [MEASURE: start of the re-attack shot]. Run page, Activity and Map tabs. A rescan that filed nothing new: https://riposte-security.vercel.app/runs/r20261214-0011-t029 |
| Impact: "What changed? Compare time, quality or what's now possible." | Before: 3 of 3 attacks got in on a deploy that built without an error. After one run with no person acting: 0 of 3, with 5 of 5 normal flows passing, and three draft pull requests in about 5 minutes. | Video at [MEASURE: start of the numbers shot]. Run page header. |

Impact in numbers, all read from run records:

- Before: 3 of 3 attacks got in on a deploy that built without an error. Nothing reported them.
- After one run: 0 of 3 still get in, and 5 of 5 normal flows pass.
- Time: the first draft pull request 3.2 minutes after the scan started, all three in about 5 minutes. No person acts before the merge.
- Quality, over the five runs we measured: 15 holes found, 13 of 14 fixes held on the re-attack, 12 of them in round 1. No fix reached a pull request without holding.
- Now possible: a teammate pushed the branch `bad-change`, which adds a new hole (A4, checkout trusts a client-sent price). Nobody started anything. The deploy webhook filed the scan, the scanner found all 4 holes, skipped the 3 that already had draft pull requests, and the fix for A4 held in round 1 with 6 of 6 normal flows. Draft pull request #7 opened 10.7 minutes after the deploy: https://riposte-security.vercel.app/runs/r20261213-2240-4f236f. One run record write hung for 5 of those minutes; writes now time out after 20 seconds.

## Before pasting (for the team, not for the form)

1. Replace `Riposte`, `[roster]` and `[video link]`.
2. Fill every `[MEASURE: ...]` from the final video. Delete a line that has no measurement behind it.
3. Signed-out links. Done at 4:28 PM: `elf-orders` is public, and pull requests #4 to #7 and the Previews open signed out (checked with curl, no cookies). Check once more in a private window before pasting.
4. State of `main`. "Expected result" and step 5 assume `main` of `elf-orders` still has holes A1 to A3, and that pull requests #4 to #6 are open. If one was merged, change the numbers.
5. Worker. A new scan only moves while `guard/worker` is running. If it will be off during judging, say so in "Steps to try it".
