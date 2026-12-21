# Getting data back

Your data lives in three places: this device's browser storage, the private repo `<you>/habit-rings-data` (with its
full git history), and any backup files you exported. Start with the least invasive option.

## 1. Settings → Recovery (in the app)

Appears when there is something to recover:
- **📦 Snapshots** taken automatically before a first sync, a repo switch, a backup import or a snapshot restore
  (newest 5 kept). **Restore** merges it back (adds what's missing, removes nothing). **Save** downloads it.
- **↔️ The other version** of a field two devices changed at the same time (the newer edit won).
- **⛔ / 🗂 Set aside**: a change that failed validation, or an edit to a habit that no longer exists in the repo.

**Save** before **Dismiss** if in doubt. Recovery items live on this device only.

## 2. Backups

Settings → Backup → **Export backup** writes `habit-rings-backup-<date>.json` (habits, ticks, food, weight, workouts,
restores, snoozes, waiting changes; no tokens or keys). It is personal health data: store it privately.

**Import backup…** shows what the file contains, then:
- **OK = merge**: adds what this device is missing, keeps what it has; differences go to Recovery.
- **Cancel → OK = replace**: the backup's data replaces this device's for each part it contains.
A snapshot is taken first either way, and the changes upload as normal edits (other devices' newer changes survive).
Older (version 1) backups import too. A damaged or partial file is refused with the reason and changes nothing.

## 3. The repo's history (any file, any day)

Every write is a commit. To see or restore an older version of a file:

```bash
cd data && git pull
git log --oneline -- log.json | head -20          # find the commit before the problem
git show <commit>:log.json > /tmp/log-old.json    # inspect it
```

To put a version back, make a **new** commit (never rewrite or force-push the data repo):

```bash
git show <commit>:log.json > log.json && node ../scripts/log-entry.mjs check . && git commit -am "Restore log.json from <commit>" && git push
```

Restoring a whole file also removes anything written after that commit (e.g. tonight's Apple Health sync). Prefer
copying just the missing records, or ask an AI agent to merge them.

## 4. A device that lost its storage

Turn on sync with the same repo and token: it loads everything from the repo. Changes that were still waiting to
upload on that device are lost unless they are in a backup or snapshot.

## What to check after a recovery
- Today and a few past days show the right ticks and ring %.
- Food and weight on a recent day match what you logged.
- Settings → Sync shows "Up to date" and nothing waiting.
