# Stabilization report

Branch `fix/habit-rings-production-stability` (from `main` @ `2a00909`). Not merged, not deployed.
Baseline: [STABILIZATION_BASELINE.md](STABILIZATION_BASELINE.md).

## Executive summary

- **Fixed:** the calendar key no longer reaches public logs and a private delivery path is ready; edits merge field by
  field instead of overwriting each other; the first sync on a device merges instead of replacing; backups contain
  everything (and no secrets) and import safely; sync status is truthful per file; jobs stop on failed reads instead
  of acting on empty data; reminders no longer crash, retry, and catch up within limits; schedule edits keep past days
  intact; streak restores and backup import no longer collide. Two extra defects found by the new tests were fixed
  (damaged local data crashed the app; slow networks showed a blank screen).
- **Preserved:** every screen and feature. 50 of 60 baseline screenshots are pixel-identical; the other 10 are the
  Settings tab, where only the Backup note's text changed. No data format changed; old files, queues and backups load.
- **Unresolved:** P0-01 needs your manual steps (gist, secrets, key rotation, deleting old logs). Real-iPhone
  behaviour (Shortcuts, Health, Scriptable, push) was not and cannot be verified by the automated tests.
- **Ready for review:** yes. **Ready for production:** after review and the manual checks below.

## Issue resolution matrix

| Issue | Root cause | Fix | Regression test | Status |
|---|---|---|---|---|
| P0-01 Calendar key exposure | Builder printed the key-bearing path; feed published in the public Pages artifact | Builder prints counts only, key masked, private files removed before upload; private gist delivery (`publish-calendar.mjs` + data-repo workflow); app shows `calendarUrl` | `test-calendar.mjs` (fails on old builder) | PARTIALLY RESOLVED — key rotation, log deletion and gist setup are manual |
| P0-02 Safe first sync | Pre-sync records not queued; first pull replaced local copies; failed reads treated as empty | Snapshot, then per-file record-level merge; failed files stay pending; repo switch isolates data; only 404 = empty | `test-sync.mjs` §7; e2e first-sync, repo-switch, failed-read | FIXED AND VERIFIED (simulated GitHub) |
| P0-03 Complete backup | Export covered habits/ticks only; import overwrote | Backup v2 of all stores and queues, secrets stripped; validated preview, merge/replace, snapshot, idempotent; v1 accepted | `test-sync.mjs` §8; e2e backup, legacy, invalid, interrupted | FIXED AND VERIFIED |
| P0-04 Concurrent updates | Whole-day log snapshots, whole-object habit upserts, per-tab queues | Field-level ops with base values, conflict capture in Recovery, habit field patches, shared storage queue with opIds, Web Locks | `test-sync.mjs` §1–6; e2e weight/body-fat, two tabs, agent edit, stale read | FIXED AND VERIFIED (simulated) |
| P1-01 Streak restores | Duplicate `Store.restore` | `restoreStreak` / `importBackup`, save-first with honest result | lint `no-dupe-keys`; e2e earn/spend/undo | FIXED AND VERIFIED |
| P1-02 Reminders | Missing import; tag-level ids; no retry; unbounded catch-up | Planner module, per-reminder ids, retries, 24 h cap and lateness limit, dry run | `test-reminders.mjs`; lint `no-undef` | IMPLEMENTED — LIVE VERIFICATION REQUIRED (real push) |
| P1-03 Sync reporting | Fixed "Up to date" toast; no queues for restores/snoozes; `fetch-private.sh` masked failures | Per-file status and reasons, queues for all stores, storage warnings; fetch fails on non-404 | e2e failed-read, bad token, failed PUT, offline, storage full; `test-fetch-private.mjs` | FIXED AND VERIFIED |
| P1-04 Schedule history | Current rules applied to all past days; `done` cut to 24 | `history` + `habitOn` across core, food, app, export, widget; agent CLI | `test-history.mjs` (7 scenarios + CLI); e2e history | FIXED AND VERIFIED |
| P1-05 Tests and CI | None | ESLint incl. inline script; 70 browser runs; `test.yml` on PRs; deploy waits for tests | lint catches both historic bugs; suite itself | FIXED AND VERIFIED (CI will first run on the PR) |

## Test results

| Suite | Result |
|---|---|
| Pre-existing (`test-deploy`, `test-core`, `test-widget`, `test-food`, `test-health-sync`) | all passed |
| New unit/integration (`test-calendar`, `test-reminders`, `test-sync`, `test-fetch-private`, `test-history`) | all passed |
| Static analysis (`npm run lint`, 37 files incl. inline `index.html`) | clean; flags both historic bugs when reintroduced |
| Browser (`npm run test:e2e`) | 70/70 passed (35 tests × Chromium, iPhone 13 WebKit), stable over repeated runs |
| Failed / skipped | 0 / 0 |
| Old code against new tests | 5 of 6 sync browser tests and the fetch, calendar and reminder tests fail on the old code |
| SDK build | OK, output identical to the committed bundle |
| Synthetic calendar | 14 events; log prints only the count |
| Reminder dry runs | morning: 1 due; evening: 2 due, 1 correctly skipped as too late |
| Synthetic Excel + SQLite | built; tables populated (habits 20, daily_log 133, goals 4, tasks 10, weight 1, workout_sets 1) |
| Screenshots vs baseline | 50/60 identical; 10 Settings screens differ only in the Backup note; 0 console errors, 0 overflow |
| Rollback rehearsal | revert + keep calendar fix → old suite passes |

Local runs used Node 25.5.0 (only version installed); CI runs Node 22, matching the jobs.

**Not covered by automation (manual):** iPhone Shortcuts, Apple Health reads, Scriptable scripts on device, real
push delivery, real GitHub API latency and rate limits, Safari storage eviction.

## Data integrity report

- **Schema compatibility:** no file format changed. New fields (`history`, op `opId`s) are additive. Old queues and v1
  backups load (tested).
- **Historical records:** schedule edits keep past rules; recurring-task `done` no longer truncated.
- **First sync:** snapshot first; record-level merge; unreadable files never treated as empty; idempotent (tested).
- **Backups:** all stores and pending changes; round trip and double import tested.
- **Concurrent writes:** different fields always survive; same-field conflicts keep both values (one in Recovery).
- **Pending operations:** persist across reloads and tabs, removed only after GitHub accepts them (tested offline,
  failed PUT, two tabs).
- **Credentials:** never in backups (tested by value); never in logs (calendar test); branch diff scanned: no tokens,
  keys or personal data. The live data repo was not modified.

## User interface report

| Before | After |
|---|---|
| ![](stabilization/settings-backup-before.png) | ![](stabilization/settings-backup-after.png) |

New, visible only with sync on: per-file sync status and a Recovery section.

| Sync status (a failed file) | Recovery |
|---|---|
| ![](stabilization/settings-sync-status.png) | ![](stabilization/settings-recovery.png) |

Other changes without layout impact: ⟳ tooltip/toast report the real outcome; import shows a preview dialog.

## Files changed

| File | Purpose |
|---|---|
| `sync.js` (new) | Pure sync rules: queues, field ops, conflicts, first-sync merge, backup v2, status |
| `index.html` | Persistence layer on `sync.js`, status UI, Recovery, backup import/export, history, startup |
| `core.js`, `food.js` | Schedule history (`habitOn`, `withHistory`), versioned habit food |
| `chat.js`, `widget.js` | Weight patches; widget uses habit history for food |
| `scripts/build-ics.mjs`, `publish-calendar.mjs`, `deploy/data-repo/calendar.yml` | Calendar privacy (P0-01) |
| `scripts/send-reminders.mjs`, `reminders-lib.mjs` | Reminder reliability (P1-02) |
| `scripts/fetch-private.sh` | Only 404 is empty; otherwise fail, write nothing |
| `scripts/export.mjs`, `log-entry.mjs` | Use the rules of each day |
| `scripts/edit-habit.mjs` (new) | Schedule edits with history, for agents |
| `scripts/lint.mjs`, `serve.mjs`, `screenshots.mjs` (new) | Static analysis, test server, screenshot capture |
| `scripts/test-*.mjs`, `tests/e2e/*`, `playwright.config.mjs` | Tests |
| `.github/workflows/test.yml` (new), `deploy.yml`, `export.yml`, `reminders.yml` | CI, deploy gate, calendar masking, failed-read handling |
| `package.json`, `package-lock.json`, `.gitignore` | Dev-only test dependencies, scripts |
| `AGENTS.md`, `CLAUDE.md`, `README.md`, `docs/*` | Documentation |

## Git commits

| Commit | Issue |
|---|---|
| `1c14b72` | Test setup |
| `dc77dad` | P0-01 |
| `b825f0d` | P1-01 |
| `9e614f0` | P1-02 |
| `7298cca` | P1-05 (static analysis) |
| `22ec107` | P1-03 (jobs) |
| `f907ed4` | P0-04, P0-02, P0-03, P1-03 (one persistence layer, so committed together) |
| `ab83e2a` | P1-04 |
| `48f68fb` | P1-05 findings |
| `5f55703` | P1-05 |
| `5a31a20` | P1-03 UI polish |
| (docs commit) | Documentation |

## Manual actions required from Naveen

See [DEPLOYMENT_CHECKLIST.md](DEPLOYMENT_CHECKLIST.md) for full steps.
1. Review and merge the PR (after CI is green); turn on branch protection requiring "Tests / test".
2. Before merging: export a backup on the phone; check nothing is waiting to upload.
3. Calendar (P0-01): create a secret gist and a gist-only token; add `GIST_TOKEN` and `CALENDAR_GIST_ID` to the data
   repo; add `deploy/data-repo/calendar.yml` there and run it; set `settings.calendarUrl`; set the app-repo variable
   `CALENDAR_DELIVERY=private`; remove or rotate `settings.calendarKey`; delete old deploy runs (logs and ~20
   artifacts); resubscribe on the iPhone.
4. After deploy, on the iPhone: tick/untick, ⟳ with both shortcuts, Food and Log tabs, widget, Settings → Sync
   "Up to date", export a v2 backup.
5. Watch the next reminder run and the 23:55 export in Actions.

## Rollback procedure

[ROLLBACK_GUIDE.md](ROLLBACK_GUIDE.md): upload waiting changes and export a backup, then revert the merge commit by PR
while keeping the calendar privacy files (rehearsed: the old suite passes). Data files need no changes.

## Remaining risks

- Real-device behaviour is untested by automation: Safari storage, Shortcuts, Scriptable, Health, push.
- Scriptable scripts write without the app's queue; they rely on the sha check and their own retries.
- Same-field edits from two places resolve as "latest wins" with the other value in Recovery, not a true merge.
- The old calendar key stays valid until you rotate it, and old logs stay until you delete them.
- CI has not run on GitHub yet (it will on the PR); local runs used Node 25.

## Production readiness decision

**READY FOR REVIEW — MANUAL SETUP REQUIRED.** All automated checks pass and the code is safe to merge after review;
the calendar exposure is only closed once the manual steps are done, and the iPhone checks must be done by hand after
deploying.
