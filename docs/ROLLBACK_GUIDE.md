# Rollback guide

Rolling back the app never touches your data repo. All data files stay readable by the previous version.

## 1. Protect data first (2 minutes)
1. On the phone: Settings → Sync. If changes are waiting, tap **Upload** (or wait until online).
2. Settings → Backup → **Export backup**. Keep the file.

## 2. Put the previous app back

Revert the app, but **keep the calendar privacy fix** (the old deploy workflow printed the calendar key into public
logs). Do it with a pull request (no force-push):

```bash
git switch main && git pull
git switch -c revert/stabilization
git revert --no-edit <merge commit>                       # the squash commit of the stabilization PR
# keep the P0-01 calendar fix:
git checkout <merge commit> -- scripts/build-ics.mjs scripts/publish-calendar.mjs deploy/data-repo/calendar.yml .github/workflows/deploy.yml
```

Then edit `.github/workflows/deploy.yml`, because the reverted code has neither the new tests nor `sync.js`:
- delete the `tests:` job (the comment line and the 5 lines after it, up to `build:`),
- under `build:` delete the two lines `needs: tests` and `if: always() && …`,
- in the `cp index.html core.js food.js sync.js …` line, remove `sync.js`.

```bash
npm test                                                   # the old suite must pass (it includes the deploy check)
git commit -am "Revert stabilization release, keep the calendar privacy fix"
git push -u origin revert/stabilization
gh pr create --title "Revert stabilization release" --body "Rollback, see docs/ROLLBACK_GUIDE.md"
```

Merge it; `deploy.yml` deploys the previous app.

## 3. After rolling back
- Open the app on every device once online.
- Changes made with the new version are in the repo and stay. What the old version handles differently:
  - `history` on habits is ignored: past days use the current rules again (as before the upgrade).
  - Waiting changes queued by the new version in `ht.logOps` with field patches are **not** understood by the old
    app. Upload them before rolling back (step 1). If some remain, export a backup with the new version first.
  - Recovery items stay in browser storage but the old app doesn't show them; they come back if you upgrade again.
- Calendar: keep `CALENDAR_DELIVERY=private` set if you finished the private-calendar steps.

## 4. Undo a bad data change (not an app problem)
See [DATA_RECOVERY.md](DATA_RECOVERY.md) § 3: restore a file from the data repo's history with a new commit.
