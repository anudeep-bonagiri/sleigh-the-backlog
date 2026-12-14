---
colors:
  canvas: "#0b0d10"           # near-black page with a faint 24px dot grid
  card: "#111419"
  ink: "#e8eaed"
  ink-muted: "#9aa0a6"
  hairline: "#23272e"
  hairline-strong: "#353a43"  # chip and control outlines
  soft: "#161a20"             # card headers, table heads, code chips
  red: "#f87171"              # open hole: an attack got in
  red-soft: "rgba(248,113,113,0.12)"  # behind a leaked value and a status code that got in
  green: "#4ade80"            # fixed: the fix held and the reviewer passed, or a pull request was opened
  amber: "#fbbf24"            # needs you: blocked for the owner
  blue: "#60a5fa"             # running
  grey: "#8b919b"             # stalled or queued, always with the reason or last step
  diff-add: "rgba(74,222,128,0.12)"   # added rows in a diff
  diff-del: "rgba(248,113,113,0.12)"  # removed rows in a diff
  on-primary: "#0b0d10"       # text on the light filled button and badges
typography:
  family-text: "Familjen Grotesk (next/font/google), weights 400 to 600"
  family-mono: "IBM Plex Mono (next/font/google), weights 400 to 600"
  h1: { family: text, size: "clamp(24px, 2.6vw, 30px)", weight: 600, line-height: 1.25, tracking: "-0.012em" }
  h2: { family: text, size: 20px, weight: 600, line-height: 1.3, tracking: "-0.012em" }
  card-title: { family: text, size: 18px, weight: 600, line-height: 1.35 }
  body: { family: text, size: 16px, weight: 400, line-height: 1.55 }
  meta: { family: text, size: 13px to 14px, weight: 400, color: "{colors.ink-muted}" }
  code: { family: mono, size: 12px to 13px, weight: 400 }
  numbers: "tabular-nums everywhere"
rounded:
  badge: 4px
  control: 6px   # buttons, chips, copy buttons, tab counts
  card: 8px      # finding cards, fix cards, lists, tables
components:
  status: { shape: "8px dot + word", size: 14px, rule: "never a filled pill" }
  chip: { border: "1px {colors.hairline-strong}", rounded: "{rounded.control}", use: "severity and CWE of a check" }
  verdict-got-in: { background: "{colors.red}", color: "{colors.on-primary}", case: sentence, text: "Got in" }
  verdict-blocked: { background: "{colors.ink}", color: "{colors.on-primary}", case: sentence, text: "Blocked" }
  button-primary: { background: "{colors.ink}", color: "{colors.on-primary}", rounded: "{rounded.control}" }
  button-quiet: { background: "{colors.canvas}", border: "1px {colors.hairline-strong}", rounded: "{rounded.control}" }
  card: { border: "1px {colors.hairline}", rounded: "{rounded.card}", shadow: none }
---

# Design

## Overview

A professional security devtool, plain and dense. A run page reads like a GitHub code scanning alert: what got in, the request, before and after, the fix with its diff, and who checked it. The home page reads like a Vercel deployments list under one real finding. White canvas, dark ink, hairlines, and a status palette where each colour has one job. Structure borrowed from GitHub code scanning, XBOW, Aikido, Vercel deployments and Semgrep; never their logos, names or colours.

Key characteristics:
- The proof is the hero. The home page opens on one real finding from a live run, drawn as the same finding card a run page uses.
- A status palette with one meaning per colour, shown as a small dot plus a word (Vercel style): red for an open hole or "Got in", green for fixed, amber for "Needs you", blue for running, grey for stalled or queued, always with the reason or last step ("Stalled, last step A2 round 2 fix at 1:20 PM"). An ink dot marks a run where nothing got in.
- "Blocked" only ever means an attack was stopped. A task waiting on the owner is "Needs you", everywhere.
- Severity and CWE are properties of each check, like a scanner rule's metadata, kept in one table in `lib/checks.ts` with each check's plain title: A1 High CWE-639, A2 High CWE-862, A3 Critical CWE-215, A4 Medium CWE-602.
- Two typefaces with separate jobs: Familjen Grotesk for all text, IBM Plex Mono only for requests, HTTP statuses, ids, code and diffs.
- Plain words. Each term is explained once where it first appears: "Board task" (with the private-to-the-team helper line). The Factory Droid is named once per page: on the home page in How it works, on a run page in the fix card of the first finding, on the Activity tab in its legend. Everywhere else it is "fixer agent" and "reviewer agent". Run sources read "started by a deploy", "started from the site", "started by hand".
- Every number on the page comes from a run record. Stand-in values from samples and dry runs are printed, never linked.

## Colors

`canvas` and `ink` carry the page. `ink-muted` is for meta lines, labels and sources. `hairline` separates rows and outlines cards. Each status colour has one meaning (above) and appears as an 8px dot next to a word, never as a filled pill. `red-soft` sits only behind a leaked value in a response body and behind a status code that got in. Diff rows use `diff-add` and `diff-del`, the only tints on the page. Chips are outlined neutral, so they never borrow a status colour.

## Typography

Headlines at weight 600 with slight negative tracking, body at 400. Meta text is 13px to 14px in `ink-muted`. Labels are sentence case, no letter-spacing, and so are the two verdict badges, "Got in" and "Blocked". Nothing is uppercase. Numbers are tabular everywhere so counts line up.

## Layout

One container for every section on every page: 1088px of content (`--content`), 24px side padding, 16px on a phone.

- Top bar on every page: the wordmark (NAME from `lib/brand.ts`) on the left; on the right a text link "How it works" (hidden on a phone to fit) and the single primary button "Run a scan on the demo shop" (the Try it control, with its 5 minute rate limit and messages in a small panel under the bar).
- Home: the claim (h1) with one muted line saying what the button does, the proof as a finding card, Recent runs as a deployments list, How it works as a plain numbered list of the six stages.
- Run page: breadcrumb (elf-orders / Runs / run id in mono), the headline sentence as h1, a meta line (status dot, sample or dry run chip, branch or commit, how it started, start time, duration), source notes, the stage stepper, then tabs with counts: Findings, Activity, Normal flows (server-rendered `?tab=` links that keep `?upto=`).
- On a phone the finding rail stacks under each finding (two columns, the Board task under them), the stepper is a vertical list, before and after rows stack, the checks table keeps its one result cell, and the activity line puts the actor and time above the text. The Findings tab of a three-finding run stays well under 5,000px.

## Elevation and depth

None. No shadows, no gradients, no glows. Depth comes from hairline borders, soft card headers and the ink underline of the current tab.

## Shapes

Radii 4px (verdict badges, inline status codes), 6px (buttons, chips, copy buttons, tab counts), 8px (cards, lists, tables).

## Components

- Status: an 8px dot and a word, with a muted detail after a comma. Run status comes from `runStatus()` and finding status from `findingTone()` in `app/trace.ts`.
- Stage stepper: Boot copy, Attack, Fix, Re-attack, Review, Pull request. Each stage is done (ink mark with a check), current (blue ring, "now"), stalled (grey mark) or not reached (hairline ring), derived from the records, with the time of its last record (the Fix stage shows the last round, the Pull request stage the last pull request). On a phone it is a vertical list, a thin line between the stage marks, name on the left and time on the right. No animation.
- Finding card (alert style): plain title, chip row (severity, CWE, status dot), a before and after table aligned by request (no separate request line above it: the first row already holds the request; the request cell shows the method and path in mono and the plain-English part, such as "signed in as bob; order belongs to alice", under it in the text face), a hairline "Needs you" box with an amber dot and the question when the fixer asked, then the fix card. A narrow right rail on desktop lists check, route, branch, commit and pull request, then the Board task once: "Board task" and the short id in mono with one copy button (it copies the whole id), and the muted helper line "Private to the team. The owner opens it with vercel board read <id>." The Board is private, so a signed-out visitor cannot open it; the id links only when BOARD_THREAD_URL is set.
- Fix card: a soft header ("Fix by the fixer agent, round N", with "(a Factory Droid)" only in the first finding's card, and the one-line summary) with the actions on the right (Open draft pull request, Open Preview, only when real), the diff in a unified view (file path header with +/- counts, pale green and red rows), and a footer with the re-attack verdict, normal flows and "Reviewer: passed" or "Reviewer: needs you".
- Every check in this scan: a bordered table of all checks with chips and one result cell that holds before and after ("Got in", then a status dot "now fixed"), on every width.
- Activity: a thin vertical rail, one line per record: the actor, what happened in one line, the time. Agents are only the fixer and reviewer steps and the scanner and publisher Board claims, tagged "agent". The attack, the re-attack and the normal flows are plain code run by the worker: their actor is "code", never an agent and never the fixer. Intake is not an agent and has no tag; the owner is tagged "you". A tag shows only when the actor type changes from the row above, and the legend under the list explains only the tags and actors on the page. Evidence, reviewer notes, raw JSON and the Board task id sit behind one "Details" disclosure per line.
- Reviewer text: backticks become `<code>`; "expected X; observed Y (evidence)" becomes labelled Expected, Observed and Evidence lines.
- Normal flows tab: one table, a row per flow, a column for the deploy and one per fixed copy.
- Runs list (deployments style): status dot and word, run id in mono with a muted line (how it started, or the stall reason and last step), branch or commit, counts in fixed columns ("3 found", "2 fixed", "1 needs you"), relative time right-aligned. The two sample runs are the last rows of Recent runs, each with a "Sample" chip; there is no separate sentence listing them.
- Verdict badges: "Got in" on red, "Blocked" on ink, sentence case. Only attacks are ever "Blocked". Nothing else uses a filled badge.
- One vocabulary for results: a request in a table reads its HTTP status and "got in" or "blocked", nothing else (no "not found", "refused" or "PASS"). The reviewer reads "Reviewer: passed" or "Reviewer: needs you". A check that did not run reads "Not tested" with the reason, for A4 "Not tested: this deploy has no checkout route".

## Do's and Don'ts

Do:
- Show a real finding from a run record, chosen by code. Fall back to the dry-run sample and say so.
- Keep each status colour on its one meaning, and give every grey status its reason.
- Open every external link in a new tab with `rel="noopener noreferrer"`.
- Fold raw JSON, response bodies, prompts and passing flow lists by default.
- Keep focus rings visible (2px ink outline).

Don't:
- Don't use red for anything that is not an open hole or "Got in": no red borders, outlines, pills, buttons, headings, or counts of fixed things.
- Don't say "Blocked" or "blocked for the owner" about a task. It is "Needs you".
- Don't print a Board id more than once per card or per activity line.
- Stat tiles appear once: the totals row on home, under the proof card, and every number in it comes from live run records. No stat-card grid on the run page: there the summary is the header, the stepper and the tab counts.
- Don't add a coloured left-border callout or a grey box with a thick left bar. Notes are plain muted lines with a bold lead word.
- Don't add uppercase letter-spaced labels or eyebrows above headings.
- Don't put the How it works numbers in filled circles.
- Don't use mono for prose, labels or headings.
- Don't add a third typeface, or Inter, Geist, Space Grotesk, Instrument Serif or Playfair.
- Don't add shadows, gradients, glows, sparkle icons, live dots or emoji.
- Don't hardcode a finding, invent a number, or link a stand-in value from a sample.
- The whole site is dark (owner asked for the war-room look): near-black canvas, faint dot grid, light ink, status colours brightened for contrast. Still no glow, no neon, no scanlines, no green-on-black terminal text.
- Motion has a job: the How it works track runs once every 6 s to show the order of the steps, and the Map draws each hole left to right. Nothing else moves. Both stop under prefers-reduced-motion.
- Few words: one-line pitch, one line per step, one line under the proof. Detail lives on the run page.
