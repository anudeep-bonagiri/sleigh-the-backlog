# Sleigh the Backlog: security factory

Vercel x Factory hackathon, San Francisco, Dec 13 2026. Submissions close 5:45 PM PT.

Every time an app deploys, this attacks a copy of it in a Vercel Sandbox. Each attack that gets in
becomes a task on a private Vercel Board channel. A Factory Droid writes the smallest fix, a read-only
Droid reviews it, and plain code attacks the fixed copy again. A fix that holds ships as a Vercel Preview
and a draft pull request. A person merges.

- `PLAN.md`: the full plan, judging map, timeline, demo script, cut order. Read this first.
- `SETUP.md`: tools, sign-ins and credits for the event.
- `guard/attacks/`: the attack and normal-flow suites (plain code, no model calls).
- `guard/worker/`: the factory loop (Board tasks, Sandbox, Droid SDK, git, PRs). Runs in dry-run by default.
- `guard/web/`: public site, deploy webhook intake, weekly sweep.
- The demo target app lives in its own repo, `anudeep-bonagiri/elf-orders` (deliberately vulnerable, fake data).

Secrets go in `guard/.env.local` (gitignored). Never commit keys or paste them on the Board.
