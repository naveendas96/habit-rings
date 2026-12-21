# Stabilization baseline (before any fix)

Branch `fix/habit-rings-production-stability`, created from `main` at `2a00909` on 2026-12-21.
Local runtime: Node 25.5.0 (the workflows use Node 22 and 24; CI runs the suite on 22).

## Results on the unchanged code

| Check | Result |
|---|---|
| `npm ci` | OK |
| `npm test` (deploy, core, widget, food, health-sync) | all passed |
| `npm run build:sdk` | OK (`vendor/anthropic-sdk.js`, 437 KB) |
| Screenshots: 5 widths (375, 390, 430, 768, 1280) × light/dark × 6 tabs | 60 captured, 0 console errors, 0 horizontal overflow |
| Static analysis | none existed |
| Browser tests | none existed |
| CI on pull requests | none; deploy ran without tests |

## Confirmed defects (reproduced before fixing)

| Issue | Evidence |
|---|---|
| P0-01 calendar key in public logs | The builder printed the feed path including `calendarKey`; the last 5 deploy logs contained it; the feed was inside the public Pages artifact. |
| P0-02 first sync | Food, weight and log records made before sync weren't queued; the first pull replaced them. |
| P0-03 backup | Export held habits, local edits and ticks only (no food, weight, log, restores, snoozes); import overwrote. |
| P0-04 concurrent updates | `Log.editDay` sent the whole day: a work edit could wipe a Trainerize workout; habit edits upserted whole objects; queues lived per tab and overwrote each other in storage. |
| P1-01 restores | `Store.restore` defined twice; the backup import shadowed the streak restore. |
| P1-02 reminders | `plannedOn` used but not imported in `send-reminders.mjs` (crash); per-tag ids; no retries; unbounded catch-up. |
| P1-03 sync reporting | ⟳ always toasted "Up to date"; restores/snoozes had no queue; `fetch-private.sh` turned any failed read into `{}`. |
| P1-04 schedule history | Editing a habit's schedule rewrote all past days; recurring-task history cut to 24 dates. |
| P1-05 tests and CI | No browser tests, no lint, no PR workflow. |

Baseline screenshots are kept outside the repo (they show the demo list only); the comparison is in
[STABILIZATION_REPORT.md](STABILIZATION_REPORT.md).
