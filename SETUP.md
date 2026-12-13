# Sleigh the Backlog: setup (Dec 13, 2026, submit by 5:45 PM PT)

Guide: https://sleigh-backlog-deck.vercel.app/guide
Submit: https://community.vercel.com/hackathons/sleigh-the-backlog/rules

## Done on this MacBook (11:30 AM to 11:50 AM)

- Droid CLI updated 0.249.0 to 1.33.0 (`~/.local/bin/droid`). Not signed in yet.
- FX 0.0.20 installed (`~/.local/bin/fx`). Not signed in yet.
- Factory desktop app installed (`/Applications/Factory.app`, Homebrew cask). Local Workstreams need it.
- Vercel CLI updated 68.9.0 to 69.1.0. `vercel board whoami` works on team anudeep-bonagiri's projects (Pro).
- Board channel `backlog` created (next to `general`).
- Board skill installed: `~/.agents/skills/board`, linked into Claude Code and read by Droid.
- Factory kit files installed as personal files, so they load in any repo:
  - `~/.factory/skills/issue-brief/SKILL.md` (`/issue-brief`)
  - `~/.factory/droids/evidence-check.md` (read-only reviewer, check `/droids`)
- Vercel MCP added to Droid and signed in (306 tools). The Droid account itself is still not signed in to Factory, and no Gateway models are set.
- Vercel agent setup (vercel.com/get-started.md): the CLI is signed in as anudeep-bonagiri. The Claude Code plugin vercel@claude-plugins-official 0.56.0 is the latest in that marketplace; `vercel setup plugin` offers 0.58.1 but fails. The MCP comes from the plugin (https://mcp.vercel.com). A fresh session passed both search_vercel_documentation and list_teams.
- Event ZIPs unpacked in `kit/`:
  - `kit/factory-zip/Sleigh-Factory/` (demo queue app with the filter bug, and the two .factory files)
  - `kit/starter-zip/sleigh-starter/` (offline help-link practice). `node --test test.mjs` gives 9 of 9 passing. `node verify.mjs` fails on the broken link, which is the expected starting state.
- `kit/resources.txt`: the guide's doc links, ready to hand to an agent.

## Still yours (sign-ins and consent)

1. https://credits.vercel.sh/: sign in and redeem `FACTORY-BUILD` ($50 AI Gateway) on anudeep-bonagiri's projects. The team is already Pro, so `FACTORY-BUILD-PRO` probably does nothing.
2. Factory credits form (one voucher per email): https://docs.google.com/forms/d/e/1FAIpQLSeGrWBCrzIOqP7xCAkZ7xBcWLSb1Z8Hg-pJuXVJRmV-oA7Nng/viewform
3. Join the hackathon on the Community page (every teammate). Pick one person to submit.
4. Open Factory.app, sign in, then Settings, BYOK, Vercel AI Gateway. Authorize anudeep-bonagiri's projects, pick that team and click Save. Send "Without using tools or editing files, reply with just the words "Sleigh ready"." and look for the request in Vercel, AI Gateway, Logs (it can take 90 s to show up).
5. In a terminal, run `droid`, then `/login`, then `/model`, and pick a model under Custom Models labeled Vercel AI Gateway. Then run `droid mcp auth` to sign Droid into Vercel MCP.
6. `fx login vercel`, then `fx teams` and `fx status` (Gateway should be the provider). Inside `fx`, run `/mcp add vercel https://mcp.vercel.com`.

## Needed only for some project picks

- Droid SDK (`npm install @factory/droid-sdk@0.12.0`) needs a FACTORY_API_KEY from app.factory.ai/settings/api-keys. The Gateway login does not give you one.
- Foreman (eve Software Factory template) needs a GitHub repo, the GitHub App with write access, and FACTORY_REPO set at build time.
- Factory QA (`/install-qa`) needs GitHub Actions access.
