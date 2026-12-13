# Riposte: demo video script

Length 2:45. The limit is 3:00. Upload to YouTube as Public or Unlisted.

Record real runs and say only what their run records show. The script uses two of them:

- The clean run on `main`, https://riposte-security.vercel.app/runs/r20261213-2215-afw9: 3 holes, 3 fixes that held in round 1, draft pull requests #4, #5 and #6.
- The `bad-change` deploy run, https://riposte-security.vercel.app/runs/r20261213-2240-4f236f: a teammate's branch adds a checkout that trusts the price the browser sends (A4). Nobody started the run. 4 of 4 attacks got in; A1 to A3 already had draft pull requests #4 to #6, so only A4 got a plan. Its fix held in round 1 with 6 of 6 normal flows, and draft pull request #7 (into `bad-change`) opened 10.7 minutes after the deploy. One run record write hung for 5 of those minutes; writes now time out after 20 seconds.

Square brackets mark values to fill in. `[guard]` is the real prefix of our pull request titles. Angle brackets such as `<sha>` stand for values the run produces.

## What the viewer must know, and by when

| By | The viewer knows | Shots |
|---|---|---|
| 0:30 | The task: find the holes in a deployed app and send the owner a tested fix. | 1, 2 |
| 1:10 | The workflow: deploy, a Board scan task, attacks on a Sandbox copy, a plan of fix, review and publish tasks per hole. | 3, 4 |
| 1:55 | The check: plain code attacks the fix again, the normal flows pass, then the reviewer Droid passes it, and each step is its own Board task. | 5, 6 |

## Shot list

| # | Time | What is on screen | What we say |
|---|---|---|---|
| 1 | 0:00 to 0:15 | https://elf-orders.vercel.app signed in as bob. Type `/orders/1001`. Alice's order opens, with her email and address. Caption: "Signed in as bob. This order belongs to alice." | This shop built and deployed without an error. Bob is signed in, and he is reading Alice's order. |
| 2 | 0:15 to 0:30 | https://riposte-security.vercel.app, signed out. The first card: "Any signed-in user could read anyone's order". Before the fix: 200 with Alice's data marked. After the fix: 404. "Open draft pull request". | Riposte attacks a copy of your app on every deploy, fixes what got in, and hands you a draft pull request with the proof. Here is that same hole, before and after, from a live run. |
| 3 | 0:30 to 0:50 | Terminal in `elf-orders`: `git push origin bad-change`. Hands leave the keyboard. The Vercel dashboard: the branch deployment turns Ready. Vercel Board, channel `factory-security`: a new scan task from `intake` with `source=deploy`. | A teammate pushes a branch with a new checkout. Vercel deploys it, the webhook calls our intake route, and a scan task lands on a private Vercel Board channel. Nobody starts anything. |
| 4 | 0:50 to 1:10 | The run page of the `bad-change` run. The steps across the top fill in: Boot copy, Attack. Worker terminal: the scanner's claim and the Sandbox boot in 13.6 s. Findings: A4 "Checkout trusted the price the browser sent" got in, the request `POST /api/checkout` with `price: 0`. | The scanner claims it and boots that exact commit in a Vercel Sandbox, a throwaway copy. Plain code attacks it. The new checkout takes a price of zero. The three old holes already have open pull requests, so they are not filed again. |
| 5 | 1:10 to 1:35 | Vercel Board: the plan for A4, three tasks. Fix, then review (needs the fix), then publish (needs the review). The fix task claimed by `fixer`, completed with "held in round 1 at <sha> on guard/<run>-a4". The run page Activity tab: the "code" rows of the re-attack: same request, refused; 5 of 5 normal flows pass. | The hole becomes a plan of three Board tasks. A Factory Droid with read and edit tools only claims the fix and writes a patch. Then plain code boots the patch in a fresh Sandbox and runs the same attack. It is refused, and every normal flow still works. The re-attack decides whether a fix ships. |
| 6 | 1:35 to 1:55 | Board: the review task claimed by `reviewer`, the verdict PASS, the `verdict=pass` label and a check mark on the fixer's reply. Then the publish task claimed by `publisher`, completed with the draft pull request link, and its Preview reply. | A second, read-only Droid reviews the diff against that evidence and passes it. The publisher opens the draft pull request and posts the Preview. Each step is its own task with its own owner, so you can read the whole chain on the Board. |
| 7 | 1:55 to 2:20 | The draft pull request on GitHub, `[guard] A4: <summary>`. Scroll the before and after, the normal flows and "Merging is your call." Open the Preview: checkout with `price: 0` is refused. Back on GitHub: "Ready for review", then "Merge pull request" (it merges into `bad-change`). | The owner gets a draft pull request with the same attack before and after. On the Preview the zero-price checkout is refused. Riposte never merges. A person does. |
| 8 | 2:20 to 2:45 | The `main` run page, signed out: "3 attacks got in. All 3 are fixed." Hold on the steps and the Activity tab. Caption: "First draft PR 3.2 min after the scan started. All three in about 5 min. From the run record." End card: "Riposte" and "riposte-security.vercel.app". | On `main`, 3 of 3 attacks got in. After one run, none do, every normal flow passes, and three draft pull requests were waiting about five minutes later. Riposte attacks every deploy, so you don't find out from a leak. |

Pacing: about 330 words, about 125 words per minute.

## Challenge shots and their timestamps

| Challenge | Time | Shots | What it shows |
|---|---|---|---|
| Best use of Vercel Board | 1:10 to 1:55 | 5, 6 | One hole traced on the Board from the intake task (0:30, shot 3) through the scanner's plan, the fixer's claim and result, the reviewer's verdict and label, to the publisher's completed task with the pull request. The owner inspects it in the channel and on the public run page (shot 8). |
| Best use of Factory Primitives | 1:10 to 1:55 | 5, 6 | The artifact: a Droid's patch on its own branch. The validation: the same attack and the normal flows against a fresh build of that commit in a Vercel Sandbox, then a read-only reviewer Droid on the evidence. |

These are script times. Read the real timestamps off the final cut before they go into `docs/SUBMISSION.md` and the YouTube description.

## Before recording

1. Read the real times off the final cut for the YouTube description and `docs/SUBMISSION.md`.
2. Record the site, the pull request and the Preview in a private window, signed out.
3. Keep `guard/.env.local`, the worker's environment and every token off screen.
4. Cut the waits. When a wait is cut, put the real elapsed time from the run page on screen.
5. Do not merge #4, #5 or #6 on camera. They target `main`, and the submission steps assume `main` keeps its three holes. The merge in shot 7 targets `bad-change`.
6. After the upload, open the YouTube link in a private window. Check that it plays and that it is 3:00 or less.

## YouTube description

Paste this. Fix the timestamps after the final cut.

```text
Riposte attacks a copy of a Vercel app on every deploy. A Factory Droid fixes what got in, the same attack runs again on a fresh build, and a draft pull request opens only for a fix that held.

Built today at Sleigh the Backlog (Vercel x Factory), Dec 13 2026.
Live: https://riposte-security.vercel.app
Sample app (fake data): https://elf-orders.vercel.app

0:00 The hole: Bob reads Alice's order
0:15 The same hole, before and after
0:30 A deploy files a scan task on Vercel Board
0:50 The commit boots in a Vercel Sandbox and the attacks run
1:10 A plan of Board tasks: a Droid fix, then the re-attack
1:35 The reviewer Droid passes it, the publisher opens the pull request
1:55 Draft pull request, Preview, a person merges
2:20 The numbers from the run record

Best use of Vercel Board: 1:10
Best use of Factory Primitives: 1:10
```
