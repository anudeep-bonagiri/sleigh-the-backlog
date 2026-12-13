# [Name]: demo video script

Length 2:45. The limit is 3:00. Upload to YouTube as Public or Unlisted.

The script follows `PLAN.md` section 8. Record a real run. Say only what the run record of that run shows.

Square brackets mark values to fill in. The one exception is `[guard]`, the real prefix of our pull request titles. Angle brackets such as `<sha>` stand for values that the run produces.

## What the viewer must know, and by when

| By | The viewer knows | Shots |
|---|---|---|
| 0:15 | The task: find the holes in a deployed app and send the owner a tested fix. | 1 |
| 1:00 | The workflow: deploy, Board scan task, attack in a Sandbox, one fix task per hole, Droid fix, re-attack, pull request. | 2 to 4 |
| 1:30 | The check: plain code attacks the fix again, the normal flows pass, then the reviewer Droid says PASS. | 5 and 6 |

## Shot list

| # | Time | What is on screen | What we say |
|---|---|---|---|
| 1 | 0:00 to 0:15 | Browser at https://elf-orders.vercel.app, signed in as bob. Type `/orders/1001` in the address bar. Alice's order opens. Caption: "Signed in as bob. This order belongs to alice." | This shop built and deployed without an error. Bob is signed in, and he is reading Alice's order. [Name] finds holes like this on every deploy and sends the owner a tested fix. |
| 2 | 0:15 to 0:28 | Left: a push to `main` of `elf-orders`, then the deployment turns Ready in the Vercel dashboard. Right: Vercel Board, channel `factory-security`. A new task appears: `Scan elf-orders@<sha> (deploy, <deployment url>)` with the labels `step=scan`, `run`, `ref` and `source=deploy`. | Here is a new deploy. Vercel's webhook calls our intake route, and the route files a scan task on a private Vercel Board channel. From here the work moves through Board tasks. |
| 3 | 0:28 to 0:42 | Worker terminal (`guard/worker`). Lines: `vercel board tasks claim --ready factory-security --label step=scan ... --as scanner`, `sandbox <name> created in <n>s`, `sandbox npm ci ... ok`, `sandbox npm run build ok`, `sandbox up at https://<id>.vercel.run`. | The scanner claims the task and boots that exact commit in a Vercel Sandbox. It is a throwaway copy, so the attacks never touch the live shop. |
| 4 | 0:42 to 1:00 | Terminal line `scan <run>: 3 of 3 attacks got in; smoke 5/5`. Then the scanner's reply on the Board with the attack table: A1, A2 and A3 say "YES" under "Got in". Then three new tasks: "Fix A1: Order IDOR: any signed-in user can read any order", "Fix A2: ..." and "Fix A3: ...". Each has the label `step=fix` and its own `attack` label. | Plain code attacks the copy. [MEASURE: attacks that got in on the recorded scan, target 3 of 3] attacks get in. The scanner files one fix task per hole, with the evidence. For each task a Factory Droid writes a fix and we attack again. Only a fix that holds becomes a pull request. |
| 5 | 1:00 to 1:15 | The Board thread of "Fix A1", claimed by `fixer`. The fixer's reply `Round 1: <summary>` with Diagnosis, Change, Files, Confidence and `Commit <sha> on guard/<run>-a1`. Then the diff of that commit. Then the terminal line `fix A1 round 1: re-attack STILL GOT IN, smoke 5/5` and the Board reply `Round 1 re-attack on <sha>: the attack still gets in`. Overlay: the log line `fixer session <id>: tools Read, Grep, Glob, LS, Edit, ...`. | A Factory Droid with edit-only tools claims A1 and writes a patch. We rebuild the patched branch in a fresh Sandbox and run the same attack. Bob still gets in, through the other route. |
| 6 | 1:15 to 1:30 | The fixer's reply `Round 2: <summary>`. Terminal line `fix A1 round 2: re-attack blocked, smoke 5/5`. Then the reply posted as `reviewer`: `Review of <sha> (evidence-check): Verdict: PASS`, with one line per check. | The same Droid session gets the new evidence for round two. Now the attack is blocked and every normal flow still passes. Only then a read-only reviewer Droid checks the diff against that evidence. It says PASS. |
| 7 | 1:30 to 1:55 | One slow scroll of the "Fix A1" thread on Vercel Board, top to bottom. A caption at each stop: (a) "Created by scanner", with the labels `step=fix`, `attack=A1`, `run=<id>` and the evidence. (b) "Claimed by fixer". (c) "Round 1" and "the attack still gets in". (d) "Round 2". (e) "reviewer: PASS". (f) The last reply, "A1 fixed in round 2.", with the before and after table, the draft PR link, the Preview link and "Merging is your call." (g) The task state: completed, with the result `A1: got in before, blocked after (round 2). PR <url>. Preview <url>`. | This is the whole task on the Board. The scanner filed it with the evidence, and the fixer claimed it. Each round and the reviewer's verdict are replies in the thread. The last reply links the draft pull request and the Preview. The task is completed with that result, so the owner reads its history in one place. |
| 8 | 1:55 to 2:15 | The draft pull request on GitHub, titled `[guard] A1: <summary>`. Scroll past "Before and after (same attack, plain code)", "Normal flows on the fixed build", "Rounds" and "Merging is your call." Open the Preview link. Signed in as bob, `/orders/1001` is refused. Back on GitHub, click "Ready for review", then "Merge pull request". | The owner gets a draft pull request. It shows the same attack before and after, next to the flows that still pass. On the Preview, Bob can no longer open Alice's order. [Name] never merges. A person does. |
| 9 | 2:15 to 2:30 | Terminal: `git push origin bad-change` in `elf-orders`. Hands leave the keyboard. Board: a new scan task with `source=deploy`. Then the run page of that run: row "A4 Price tamper: checkout trusts a client-sent price", Before "got in", After "blocked", link "Draft PR". Caption: "No hands. [MEASURE: minutes from the bad-change deploy to its draft PR] min from deploy to draft PR." | A teammate pushes a branch with a new bug. Its checkout trusts the price the browser sends. Nobody starts anything. The deploy triggers the same loop, and a draft pull request arrives. |
| 10 | 2:30 to 2:45 | The run page `https://sleigh-guard.vercel.app/runs/<id>` in a signed-out window. Hold on the four numbers at the top. Caption: "From the run record." Then an end card: "[Name]" and "sleigh-guard.vercel.app". | Before, [MEASURE: "Attacks that got in, before" on the run page, target 3 of 3] attacks got in. After, [MEASURE: "Still getting in, after" on the run page, target 0 of 3]. The first draft pull request came [MEASURE: "Deploy to first draft PR" on the run page] minutes after the deploy. [Name] attacks every deploy, so you don't find out from a leak. |

Pacing: the voiceover is 363 words when each placeholder counts as one word. That is about 132 words per minute.

## Challenge shots and their timestamps

| Challenge | Time | Shots | What it shows |
|---|---|---|---|
| Best use of Vercel Board | 1:30 to 1:55 | 7 | One fix task traced on the Board from its creation by the scanner, through the fixer's claim and the reviewer's reply, to the completed result. The chain starts at 0:15 (shot 2), when intake files the scan task. The scanner claims it at 0:28 (shot 3) and hands off by filing the fix task at 0:42 (shot 4). The owner inspects it in the thread and on the public run page (shot 10). |
| Best use of Factory Primitives | 1:00 to 1:30 | 5 and 6 | The artifact: a Droid's patch, shown as the "Round 1" reply and the diff of its commit. The validation: the same attack and the smoke flows run against a fresh build of that commit in a Vercel Sandbox. A read-only reviewer Droid then checks the diff against that evidence. |

These are script times. Read the real timestamps off the final cut before they go into `docs/SUBMISSION.md` and the YouTube description.

## If round 1 does not miss

`PLAN.md` section 8: "If round 1 never misses in practice, say 'the re-attack is what decides', not that it caught a miss."

Look at the "Rounds" column of the recorded run. If another fix task had a round 1 miss, use that task for shots 5 to 8. The script names A1 because the order page and the API route use separate lookups. If no task had a miss, use these two shots instead:

| # | Time | What is on screen | What we say |
|---|---|---|---|
| 5 | 1:00 to 1:15 | The Board thread of "Fix A1", claimed by `fixer`. The reply `Round 1: <summary>` with the commit. Then the diff of that commit. Then the terminal line `fix A1 round 1: re-attack blocked, smoke 5/5`. | A Factory Droid with edit-only tools claims A1 and writes a patch. We rebuild the patched branch in a fresh Sandbox and run the same attack on both routes. Bob is refused. |
| 6 | 1:15 to 1:30 | The Sandbox log of the re-attack. Then the reply posted as `reviewer`: `Review of <sha> (evidence-check): Verdict: PASS`, with one line per check. | Every normal flow still passes. The re-attack is what decides. A miss would send the new evidence back to the Droid. Then a read-only reviewer Droid checks the diff against the evidence. It says PASS. |

In that case shot 7 has no stops (c) and (d), and its last reply reads "A1 fixed in round 1." Change the 1:00 and 1:15 lines of the YouTube description to match.

## Before recording

1. Pick the run to show. Fill every `[MEASURE: ...]` from its run page or from the worker log.
2. Open its run page. A note under the run title means it is a sample run, a dry run or a run with a stand-in fixer. Do not record one of those.
3. Record the site, the pull request and the Preview in a private window, signed out.
4. Keep `guard/.env.local` and every token off screen.
5. Cut the waits. When a wait is cut, put the real elapsed time from the run page timeline on screen.
6. Use shot 9 only if the `bad-change` run reached a draft pull request with no manual step. If it did not, cut shot 9 and give its 15 seconds to shots 7 and 10.
7. The merge in shot 8 changes `main` of `elf-orders`. Record it last, or revert it after. The steps in `docs/SUBMISSION.md` assume `main` still has its three holes.
8. After the upload, open the YouTube link in a private window. Check that it plays and that the length is 3:00 or less.

## YouTube description

Paste this. Fix the timestamps after the final cut.

```text
[Name] attacks a copy of a Vercel app on every deploy. A Factory Droid fixes what got in, and the same attack runs again before a draft pull request opens.

Built today at Sleigh the Backlog (Vercel x Factory), Dec 13 2026.
Live: https://sleigh-guard.vercel.app
Sample app (fake data): https://elf-orders.vercel.app

0:00 The hole: Bob reads Alice's order
0:15 A deploy files a scan task on Vercel Board
0:28 The commit boots in a Vercel Sandbox
0:42 Attacks get in, one fix task per hole
1:00 A Factory Droid writes a patch, the re-attack still gets in
1:15 Round 2 is blocked, flows pass, reviewer Droid says PASS
1:30 One Board task from intake to the checked result
1:55 Draft pull request, Preview, a person merges
2:15 A second deploy with a new bug, no hands
2:30 The numbers from the run record

Best use of Vercel Board: 1:30
Best use of Factory Primitives: 1:00
```
