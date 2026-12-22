# Deployment checklist

## Before merging the PR
- [ ] CI "Tests" is green (lint, unit/integration, SDK build, browser tests in Chromium and WebKit).
- [ ] Review the diff; no tokens, keys, calendar links or personal data in it.
- [ ] Phone: export a backup with the current version (Settings → Backup); nothing waiting in Settings → Sync.

## Merge and deploy
- [ ] Squash-merge to `main`. `deploy.yml` runs the tests again, then deploys to Pages (a few minutes).
- [ ] Open the app, pull to refresh / reopen until the new version loads (Settings → Recovery section appears only
      when it has items; the Backup note now lists what a backup contains).

## Check on the phone (real device: the browser tests can't cover these)
- [ ] Today shows the right ticks; tick and untick one habit; it shows on the Mac a few seconds later.
- [ ] ⟳ runs the shortcuts as before; back in the app, Settings → Sync says "Up to date".
- [ ] Food tab: today's MyFitnessPal items and totals are as before.
- [ ] Log tab: today's workout (if any) and Health numbers are as before.
- [ ] Widget refreshes.
- [ ] Export a new backup (version 2).

## GitHub settings (recommended)
- [ ] Branch protection on `main`: require the "Tests / test" check to pass before merging.
- [ ] Actions → General → Workflow permissions: read repository contents by default.

## Calendar: move the feed out of the public site (P0-01, one time)

The old feed URL contained `settings.calendarKey`, and that key appeared in the public deploy logs. These steps move the
feed to a secret gist and retire the key. Do them in order; skip none.

1. **Create a secret gist** at https://gist.github.com: filename `habit-rings.ics`, any content, **Create secret gist**.
   Copy its id (the last part of the URL).
2. **Create a token** for it: GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic) →
   scope **gist** only, an expiry you're comfortable with.
3. **Add two secrets to the private data repo** (`habit-rings-data` → Settings → Secrets and variables → Actions):
   `GIST_TOKEN` = the token, `CALENDAR_GIST_ID` = the gist id.
4. **Add the workflow**: copy `deploy/data-repo/calendar.yml` from this repo to the data repo as
   `.github/workflows/calendar.yml`, commit, then run it once (Actions → Publish calendar → Run workflow). Its log
   should say `calendar: N recurring events written` and nothing else.
5. **Tell the app where the feed is**: in `habits.json` settings add
   `"calendarUrl": "https://gist.githubusercontent.com/<you>/<gist id>/raw/habit-rings.ics"`.
6. **Stop the public feed**: app repo → Settings → Secrets and variables → Actions → **Variables** →
   `CALENDAR_DELIVERY` = `private`. The next deploy publishes no calendar.
7. **Retire the old key**: in `habits.json` settings remove `calendarKey` (or replace it with a new random value if you
   want to keep the legacy path available). The old URL stops working with the next deploy.
8. **Delete old logs and artifacts** that contain the key: app repo → Actions → Deploy site and calendar → for each run
   from before step 6: ⋯ → **Delete workflow run** (this deletes its logs and its Pages artifact). As of this writing
   there were about 20 artifacts.
9. **Resubscribe**: iPhone Settings → Calendar → Accounts → remove the old subscription; add a new subscribed calendar
   with the gist URL from Settings → Calendar → Copy link.

## If something is wrong
[ROLLBACK_GUIDE.md](ROLLBACK_GUIDE.md).
