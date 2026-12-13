---
colors:
  canvas: "#ffffff"
  ink: "#15171c"
  ink-muted: "#5a616d"
  hairline: "#e0e3e8"
  soft: "#f5f6f8"
  red: "#b3261e"            # open hole: an attack got in
  red-soft: "#fcf0ee"       # only behind a leaked value
  green: "#1a7f37"          # fixed: the fix held and the reviewer passed, or a pull request was opened
  amber: "#b45309"          # needs you: blocked for the owner
  blue: "#0b62d6"           # running
  grey: "#8b919b"           # stalled or queued, always with the reason or last step
  on-primary: "#ffffff"
typography:
  family-text: "Familjen Grotesk (next/font/google), weights 400 to 600"
  family-mono: "IBM Plex Mono (next/font/google), weights 400 to 600"
  h1: { family: text, size: "clamp(26px, 3.1vw, 34px)", weight: 600, line-height: 1.22, tracking: "-0.012em" }
  h2: { family: text, size: 21px, weight: 600, line-height: 1.3, tracking: "-0.012em" }
  body: { family: text, size: 16px, weight: 400, line-height: 1.55 }
  small: { family: text, size: 14px to 15px, weight: 400 }
  label: { family: text, size: 14px, weight: 600, tracking: 0, case: sentence }
  code: { family: mono, size: 13px to 14px, weight: 400 }
rounded:
  sm: 4px
  md: 6px
  lg: 8px
components:
  status: { shape: "8px dot + word", size: 14px, rule: "never a filled pill" }
  chip: { border: "1px #c9ced6", rounded: "{rounded.md}", use: "severity and CWE of a check" }
  verdict-got-in: { background: "{colors.red}", color: "{colors.on-primary}", case: upper }
  verdict-blocked: { background: "{colors.ink}", color: "{colors.on-primary}", case: upper }
  button-primary: { background: "{colors.ink}", color: "{colors.on-primary}", rounded: "{rounded.md}" }
  proof-block: { rule-top: "1px {colors.ink}", rows: "hairline", box: none }
---

# Design

## Overview

A plain report. The page should read like the proof a careful engineer would attach to a pull request: the request, what came back before the fix, what comes back after, and who checked it. It is a ledger look (white canvas, dark ink, a status palette where each colour has one job), structured like GitHub code scanning alerts and Vercel deployments.

Key characteristics:
- The proof is the hero. The home page opens on one real finding from a live run, before and after, not on a picture or a feature list.
- A status palette with one meaning per colour, shown as a small dot plus a word (Vercel style): red for an open hole or "Got in", green for fixed, amber for "Needs you", blue for running, grey for stalled or queued (always with the reason or last step). Ink marks a run where nothing got in.
- "Blocked" only ever means an attack was stopped. A task waiting on the owner is "Needs you", everywhere.
- Two typefaces with separate jobs: Familjen Grotesk for all text, IBM Plex Mono only for requests, HTTP statuses, ids, code and diffs.
- Hierarchy from size and spacing, with hairline rows. No cards around things that are not objects.
- Plain words for findings ("Anyone could download every customer's name, email and address"), not scanner jargon.
- Every number on the page comes from a run record. Stand-in values from samples are printed, never linked.

## Colors

`canvas` and `ink` carry the page. `ink-muted` is for secondary lines and sources. `hairline` separates rows. Each status colour has one meaning (above) and appears as an 8px dot next to a word, never as a filled pill. `red-soft` sits only behind a leaked value inside a response body. Severity and CWE are outlined neutral chips, the metadata of a check (lib/checks.ts), so they never borrow a status colour.

## Typography

Headlines at weight 600 with slight negative tracking, body at 400. Labels are sentence case at weight 600, no letter-spacing. The two verdict badges, GOT IN and BLOCKED, are the only uppercase text.

## Layout

One column, max width 1088px. Home order: the claim (h1), the proof block, Try it, recent runs, how it works. On a phone the proof rows stack: label and status on one line, the response below.

## Elevation and depth

None. No shadows, no gradients, no glows. Depth comes from the ink rule over the proof block and hairlines between rows.

## Shapes

Radii 4px (badges), 6px (buttons, small boxes), 8px (lists). The runs list is the only bordered group on the home page.

## Components

- Proof block: an ink rule on top, a plain title, a muted source line linking to the run, the request in mono, a "Before the fix" row and an "After the fix" row, then one line saying who fixed it, how it was checked, the reviewer verdict, and links to the draft pull request and the Board trace.
- Verdict badges: GOT IN on red, BLOCKED on ink. Only attacks are ever "Blocked". Nothing else uses a filled badge.
- Run rows: time, app and ref, counts, status in plain text (accent only when the owner is needed).

## Do's and Don'ts

Do:
- Show a real finding from a run record, chosen by code. Fall back to the dry-run sample and say so.
- Keep each status colour on its one meaning.
- Open every external link in a new tab with `rel="noopener noreferrer"`.
- Collapse raw JSON, long diffs and passing flow lists by default.

Don't:
- Don't use red for anything that is not an open hole or "Got in": no red borders, outlines, pills, buttons, headings, or counts of fixed things.
- Don't add a coloured left-border callout or a grey box with a thick left bar. Notes are plain muted lines with a bold lead word.
- Don't put coloured bars on the top or left of cards or rows.
- Don't add uppercase letter-spaced labels or eyebrows above headings.
- Don't box the steps of how it works, and don't put the numbers in filled circles.
- Don't use mono for prose, labels or headings.
- Don't add a third typeface, or Inter, Geist, Space Grotesk, Instrument Serif or Playfair.
- Don't add shadows, gradients, glows, sparkle icons, live dots or emoji.
- Don't hardcode a finding, invent a number, or link a stand-in value from a sample.
- Don't use a dark "hacker console" theme. The audience needs calm, not alarm.
