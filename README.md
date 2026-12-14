# Riposte: a deploy-time security factory

Vercel x Factory hackathon, San Francisco, Dec 13 2026. Submissions close 5:45 PM PT.

Every time an app deploys, this attacks a copy of it in a Vercel Sandbox. Each attack that gets in
becomes a task on a private Vercel Board channel. A Factory Droid writes the smallest fix, a read-only
Droid reviews it, and plain code attacks the fixed copy again. A fix that holds ships as a Vercel Preview
and a draft pull request. A person merges.

## Try it

Live site: https://riposte-security.vercel.app. It works signed out.

Sample input: the fake shop `elf-orders` at branch `main`, live at https://elf-orders.vercel.app. It has three
seeded holes. A1: any signed-in user can read any order. A2: the admin export has no admin check. A3: the debug
route returns a planted fake key.

1. Open https://riposte-security.vercel.app and click "Scan now". The limit is one scan per 5 minutes for all
   visitors together. If the page asks you to wait, use the run that is already listed.
2. Click the run id next to "Latest run". Reload the page to see new steps.
3. When a row says "Draft PR", open the pull request and the Preview linked in that row.

Expected result: the scan reports that 3 of 3 attacks got in. A Factory Droid writes a fix for each one, and
the same attack runs again against a fresh build of the fix. A fix that holds shows "blocked" under After and
gets a "Draft PR" link. If no fix holds after 3 rounds, the row says "asked the owner". Riposte never merges.

A run only moves while our worker is running. The worker runs on our Mac mini (see `PLAN.md` section 3). If your
run shows 0 of 0 and a single "Deploy received" row, the worker has not claimed it yet. A run that finished:
https://riposte-security.vercel.app/runs/[run-id]

What to look at on the run page:

- The four numbers at the top. "Attacks that got in, before" and "Still getting in, after" are the result.
  "Deploy to first draft PR" is the time it took. "Normal flows passing after" shows that the fix did not
  break the shop.
- The "Rounds" column. A number above 1 means an earlier fix did not pass and the Droid tried again.
- The timeline rows named "Re-attack". Each one says "still got in" or "blocked", with the HTTP status. This
  check is plain code from `guard/attacks`.
- The timeline rows named "Reviewer Droid". Each one shows the verdict of the read-only Droid, or "skipped:
  the re-attack decided this round".
- The note under the run title, if there is one. It marks a sample run, a dry run or a run with a stand-in
  fixer. A live run has no note.

## How the work moves on the Board

Each step is a task in the private Board channel `factory-security`, claimed by its own profile:

- `intake` (the site) files a scan task.
- `scanner` claims it, attacks a copy, and files one plan per hole that got in: a fix task, a review task
  that waits for the fix, and a publish task that waits for the review. The scan thread gets `found=<n>`,
  then `fixed=<n>` as fixes are published.
- `fixer` claims the fix, writes the change with a Factory Droid, attacks a fresh build of it, and completes
  with "held in round N at <sha> on <branch>".
- `reviewer` claims the review, checks the evidence and the diff with a read-only Droid, labels the fix
  thread `verdict=pass`, puts a check mark on the fixer's handover reply and completes.
- `publisher` claims the publish task, opens the draft PR, completes with its link, and replies with the
  Preview link when Vercel has built it.

To inspect a run: `vercel board tasks factory-security --label run=<run> --state all`. Each task's thread
is the work log of the profile that did it. A blocked task waits for a reply in its thread: "yes" on a
blocked review publishes anyway (a draft PR; merging stays on GitHub), and any other reply goes to the
fixer as a quoted note for a new try.

The submission text is in `docs/SUBMISSION.md`. The video script is in `docs/VIDEO_SCRIPT.md`.

- `PLAN.md`: the full plan, judging map, timeline, demo script, cut order. Read this first.
- `SETUP.md`: tools, sign-ins and credits for the event.
- `guard/attacks/`: the attack and normal-flow suites (plain code, no model calls).
- `guard/worker/`: the factory loop (Board tasks, Sandbox, Droid SDK, git, PRs). Runs in dry-run by default.
- `guard/web/`: public site, deploy webhook intake, weekly sweep.
- The demo target app lives in its own repo, `anudeep-bonagiri/elf-orders` (deliberately vulnerable, fake data).

Secrets go in `guard/.env.local` (gitignored). Never commit keys or paste them on the Board.
