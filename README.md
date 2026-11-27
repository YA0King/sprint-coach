# Sprint Coach — Codegeist 2026

A Forge app for Jira that tells a team, at a glance, whether its sprint
is healthy and whether an issue is ready to be worked on. Built for
[Codegeist 2026](https://codegeist2026.devpost.com/) (Atlassian Forge
hackathon, $120,000 prize pool), category **Apps for Software Teams**,
also entering the **Best app with Atlassian MCP** bonus prize.

## What it does

- **Jira project page — sprint health.** Live from the open sprint(s):
  done vs open counts and points, unestimated issues, blocked issues,
  stale work (untouched 7+ days), scope added after sprint start, and
  workload balance per assignee. Risks are listed worst first.
- **Jira issue panel — issue quality score (0–100).** Eight checks:
  description, acceptance criteria, story points, assignee, priority,
  labels, linked work/subtasks, due date. One-click fixes: assign to me,
  add a `needs-grooming` label.
- **MCP tools for Rovo agents (`rovo:mcp`).** The same analysis is
  exposed as two tools — `get-sprint-health` and `get-issue-quality` —
  so a custom agent in Rovo Studio (or any MCP-compatible client) can
  answer “how is the sprint going?” and “is this issue ready?”.
  `app.rovo` metadata is included (mandatory for `rovo:mcp` apps from
  5 January 2027).

No external services, no API keys, no paid anything: only Forge
platform APIs (`requestJira`, resolvers) and UI Kit.

## Repo layout

- `manifest.yml` — modules, scopes, `app.rovo` metadata
- `src/index.js` — backend resolvers + MCP action functions
- `src/lib/analysis.js` — pure sprint/issue analysis (unit-tested)
- `src/frontend/index.jsx` — UI Kit UI for both modules
- `test/analysis.test.mjs` — `node --test` unit tests

## Run it (needs a free Atlassian account)

```bash
npm install
npm test            # unit tests for the analysis logic
forge lint          # manifest + code checks (no login needed)

forge login         # Atlassian API token (free developer account)
forge register      # replaces the placeholder app id in manifest.yml
forge deploy
forge install       # pick your free developer site
```

The placeholder `app.id` in `manifest.yml` is a generated UUID. It must
be replaced by `forge register` before deploying.

## Status (verified 2026-11-27)

- Unit tests: **7/7 pass** (`npm test`).
- `forge lint`: **clean** (no issues).
- **Deployed and verified working on a live Jira site**
  (one-atlas-lzxq.atlassian.net, demo data): issue panel scores
  MOBL-10 at **63/100** (8 checks, story points read correctly as
  3 points); project page renders MOBL Sprint 1 — 2 of 37 issues done,
  0 of 73 points, 5 risks, workload table, and all four
  "Needs attention" lists with real issue keys. Development version
  2.5.0, production version 2.1.0.
- Demo video: `sprint-coach-demo-subs.mp4` (1 min 20 sec, English
  narration with subtitles) in `demo-video/` — see the repo's
  `demo-video` folder in the workspace; the video file is also
  attached to the Devpost submission.
- The placeholder `app.id` in `manifest.yml` is the app's real id
  (`8821b297-bec7-4631-9688-8a9f449aab4f`); it was registered with
  `forge register` on 2026-11-27, so the repo deploys as-is after
  `forge login`.
