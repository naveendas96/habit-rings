# Migration guide: stabilization release

No data files change format. Everything written by the previous version is read as before, and the previous version
can read everything this one writes (new fields are additive).

## What changes automatically

| Item | Before | After | Action needed |
|---|---|---|---|
| Pending tick queue (`ht.ops`) | in memory per tab | in storage, with `opId`s | none: old entries get ids on first read |
| Log edits queued by the old app (`{k, day}`) | whole-day replace | still accepted (applied to app fields only) | none |
| Habit edits waiting in `ht.local` | full objects | field patches for new edits; old full objects still upload | none |
| Devices already synced | — | marked as synced with that repo on first open; no merge runs | none |
| Habits without `history` | — | behave exactly as before | none |
| `done` on recurring tasks | cut to the last 24 dates | kept in full | none (older dates already cut stay cut) |
| Backups | v1 (habits, local edits, ticks) | v2 (everything) | export a new backup after updating |
| `habits.json` `history` | — | added on the first schedule edit | agents use `scripts/edit-habit.mjs` |
| Calendar | public Pages URL with the key | private gist URL (`settings.calendarUrl`) | manual: DEPLOYMENT_CHECKLIST § Calendar |

## Before deploying
1. Export a backup from the phone (Settings → Backup) with the **current** version and keep it.
2. Make sure nothing is waiting to upload (Settings → Sync).

## After deploying
1. Open the app on each device once while online. Check Settings → Sync says "Up to date".
2. Export a new (v2) backup.
3. Run the Habit Rings Sync and Trainerize Sync shortcuts once; check the Food and Log tabs.

## Downgrading
See [ROLLBACK_GUIDE.md](ROLLBACK_GUIDE.md). The old app ignores `history` (past days then use current rules again,
as before) and reads every file this version writes.
