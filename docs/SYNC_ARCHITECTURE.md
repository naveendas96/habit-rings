# Sync architecture

How Habit Rings keeps one copy of your data in the private repo (`<you>/habit-rings-data`) while the app, the
Scriptable scripts, the GitHub Actions jobs and AI agents all write to it. There is no server: GitHub's Contents API
is the database, and its `sha` check is the lock.

## Writers

| Writer | Files it writes | How |
|---|---|---|
| The app (`index.html` + `sync.js`) | all of them | queued operations, field level |
| `health-sync.js` (Scriptable) | `log.json` (`health`, `nutrition`, `mfp`), `weight.json`, `checks.json` (auto-ticks), `food.json` | read-modify-write with sha |
| `trainerize-sync.js` (Scriptable) | `log.json` (`workout`, `session`), `weight.json` | read-modify-write with sha |
| AI agents | `habits.json` (via `scripts/edit-habit.mjs` for schedules), `food.json`, `weight.json`, `log.json` | git commits |
| Actions jobs | `reports/` only (export) | git commit |

## The app's write path

```
user action ──► apply to the local copy ──► save to localStorage ──► queue op (localStorage) ──► upload
                     (validated; an invalid           (fails → toast,        (opId; read on every
                      change is refused here)          nothing claimed)        use: shared by tabs)
upload = navigator.locks('habit-rings-<file>') ► GET latest {sha,data} ► apply every queued op ► PUT with sha
         ├─ 409/422/429/5xx/network → re-read, re-apply, backoff (4 tries), ops are idempotent
         ├─ 401 → "sign-in needed"; 403/404 → "token can't write"; ops stay queued
         └─ OK → remove exactly the uploaded opIds; adopt GitHub's copy + ops still queued
```

- **Operations, not snapshots.** Ticks/restores `{k, id, on}`, snoozes `{k, id, part}`, food `{add|del|targets|day|meal…}`,
  weight `{patch|set|del}`, log `{k, set:{field:value}, base:{field:before}}` plus `{k, session}`, `{k, health}`,
  `{food}`, `{goals}`. Habits and categories: field patches kept in `ht.local` until uploaded.
- **The app owns only some fields of a log day** (`food`, `workout`, `work`, `weight`). `health`, `nutrition`, `mfp`,
  `session` and unknown fields are never written by a day edit.
- **Conflicts.** If a field's current value on GitHub differs from the `base` the edit started from (someone else
  changed the same field), the edit wins and the other value is stored in Settings → Recovery. Different fields never
  conflict.
- **Validation failures** during upload (an op that GitHub's newer copy makes invalid) are set aside in Recovery,
  never dropped silently.
- **Stale reads.** A read that started before an upload finished is ignored (generation counter), so it can't undo a
  change on screen.
- **Several tabs.** One queue in storage; uploads of one file serialized with Web Locks; a `storage` listener refreshes
  the other tabs.

## Reads

- A missing file (404) is an empty file. **Any other failure is an error**: the cached copy stays, the status shows
  the file and reason, and nothing is overwritten. The same rule applies to `scripts/fetch-private.sh` in Actions
  (a 503 fails the job instead of sending reminders from empty ticks).
- On open, cached habits render at once; the files load in parallel afterwards.
- Damaged local copies (wrong shape) are repaired on load instead of crashing the app.

## First sync

A device that never synced with this repo (no `ht.syncRepo`) and then connects:

1. Snapshot of everything on the device → Recovery.
2. For each file: read the repo's copy (404 → empty; failure → that file stays pending and is retried next load),
   merge record by record — food entries and meals by `id`, weigh-ins and log days by date and field, ticks and
   restores as sets, targets and settings by key — and write the merged copy back. Local-only and remote-only records
   both survive; on a real difference the repo's value stays and the local one goes to Recovery. Running it twice
   adds nothing.
3. Ticks on demo-list habits (first visit without sync) are set aside rather than uploaded.

Devices that synced before this version are recognised (token present) and are not re-merged. Switching to a
**different** repo snapshots the old data to Recovery and starts clean, so two repos' data never mix.

## Status

Each file has a state (`synced`, `syncing`, `failed` + reason, `auth`) and a pending count. The overall line (⟳ tooltip,
toast, Settings) is "Up to date" only when every file synced and nothing waits; otherwise it names what failed or
waits. Storage failures (quota, private mode) raise a warning and the action reports that it was not saved.

## Schedule history

Habits carry `history: [{until, ...schedule fields}]`. `core.js` `habitOn(h, day)` returns the rules in effect that day;
every scheduling, stats, reminder and food function uses it. `withHistory` (app) and `scripts/edit-habit.mjs` (agents)
add an entry when a schedule field changes.

## Backups

Version 2: `{app, backupVersion: 2, exportedAt, schemaVersion, data: {file, local, checks, restores, snoozes, log, food,
weight, queues}, metadata: {counts}}`. Secrets are removed by name (`token`, `calendarKey`, `calendarUrl`, `claudeKey`,
push `keys`/`auth`/`p256dh`, …) and by shape (`github_pat_…`, `ghp_…`, `sk-ant-…`). Version-1 backups still import.
Import: validate → preview counts → merge (default) or replace → snapshot first → differences queued as normal ops.

## Guarantees and limits

| Guaranteed (tested) | Not guaranteed |
|---|---|
| A change saved on the device is uploaded or visibly pending | Edits survive clearing the browser's storage before upload |
| Different fields edited concurrently all survive | Same-field edits are merged (one wins, the other is in Recovery) |
| A failed read never empties data | Scriptable scripts share the app's queue (they retry on their own) |
| Re-importing / re-syncing is idempotent | Real iPhone / Shortcuts behaviour (simulated only) |
