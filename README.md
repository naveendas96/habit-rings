# Habit Rings

A personal habit tracker, built phone-first. One day at a time, checkboxes grouped by category, and Apple-style rings that fill as you tick.

**Specs:** [Product spec](docs/PRODUCT_SPEC.md) (what it does) · [Technical spec](docs/TECH_SPEC.md) (how it's built).

## Files
| File | What it is |
|---|---|
| `index.html` | The whole app: UI and logic, no build step |
| `habits.sample.json` | Demo habits shown to visitors without sync. Your real list is private (see below). |
| `AGENTS.md` | Rules for Codex, Grok or any agent (Claude reads them through `CLAUDE.md`) |
| `manifest.json`, `icon.svg` | Let you "Add to Home Screen" so it opens like an app |

## Run it on your Mac
```bash
python3 -m http.server 8765
```
Then open http://localhost:8765

## Where everything is stored
No database and no spreadsheet: plain JSON files in two GitHub repos, with full history.

| What | Where | Who can see it |
|---|---|---|
| App code | this repo `habit-rings`, served by GitHub Pages | public |
| Your habits (`habits.json`) | `habit-rings-data` | only you |
| Your ticks (`checks.json`) | `habit-rings-data` | only you |
| Food (`food.json`) and body weight (`weight.json`) | `habit-rings-data` | only you |
| Phones registered for reminders (`push/subscriptions.json`) | `habit-rings-data` | only you |
| Calendar feed | `…/cal/<calendarKey>.ics` on the site | anyone with that exact link |
| Stats: Excel workbook + SQLite database (`reports/`) | `habit-rings-data`, rebuilt hourly | only you |
| Offline copy | each device's browser storage | that device |

The workflows in this repo read the private files with the repo secret **`DATA_TOKEN`**: a fine-grained token
for `habit-rings-data` with **Contents: Read and write** (write is for saving the stats export). Set it once:
`gh secret set DATA_TOKEN -R naveendas96/habit-rings`, then paste the token.

## Stats (Excel + database)
`.github/workflows/export.yml` runs hourly. It builds `reports/habit-rings.xlsx` (sheets: Overview, Daily, Habits,
Categories, Tasks, Goals, Log, Food, Food items, Weight, …) and `reports/habit-rings.db` (SQLite: tables `daily_log`, `daily_summary`,
`category_daily`, `habit_stats`, `goals`, `tasks`, `habits`, `categories`, `food_entries`, `food_items`, `nutrition_daily`, `weight`,
`workout_sets`, `work_log`, `health`; views `weekly`, `monthly`, `category_monthly`, `weekday_rates`, `nutrition_weekly`, `weight_weekly`,
`food_log`, `exercise_best`) and commits them to the private repo. Run now: `gh workflow run export.yml`.
Locally: `npm run export` (with the private repo cloned in `data/`).

## Calendar
`.github/workflows/deploy.yml` runs on every push and every hour. It reads the private `habits.json`, builds
the feed (`scripts/build-ics.mjs`) at `cal/<settings.calendarKey>.ics` and deploys the site. Subscribe from the
app's Settings → Calendar. The calendar is one-way: you tick habits in the app, not in the calendar.

## Reminders (push notifications)
`.github/workflows/reminders.yml` runs every 15 minutes and sends notifications that fell due
(`scripts/send-reminders.mjs`). Devices register from Settings → Notifications and are stored in `push/subscriptions.json` in the private repo.
Open recurring tasks nudge 3 times a day (morning, afternoon, evening) until ticked or closed.
The private key is the repo secret `VAPID_PRIVATE_KEY`; the public key is in `core.js`.
Send a test: `gh workflow run reminders.yml -f test=true`.

## Food & body weight
The **Food** tab shows the day's meals (grams, kcal, protein, carbs, fat, where each estimate came from and how sure it is),
totals against the daily targets you set in Settings, a 14-day calorie trend and a body-weight chart with a 7-day average.
Agents log entries with `node scripts/log-entry.mjs food|weight|check …`, which checks them with the same rules as the app
(`food.js`); see AGENTS.md. Older food and weight in `log.json` still show up and are exported, read-only.

## Code layout
- `appearance.js`, `layouts.js`, `themes.css`: the six layouts and Settings → Appearance ([guide](docs/APPEARANCE.md)).
- `core.js`: scheduling logic (cycles, routines, reminders), shared by the app and the scripts. Tests: `npm test`.
- `food.js`: food & weight schema, checks, totals and averages, shared by the app, chat, the export and `scripts/log-entry.mjs`.

## Roadmap: one app for every device
1. **Now:** a web app (PWA). Host it and use Add to Home Screen on iPhone. Mac, Windows and Android browsers work too.
2. **Sync:** move `Store` to a small backend (e.g. Supabase) so ticks sync across devices and agents can update habits from anywhere.
3. **Native apps from the same code:** Capacitor for the iOS and Android App Store builds, Tauri for Mac and Windows desktop apps.

## ✨ Ask Claude (in-app chat)

`chat.js` lets you add, change and stop habits, tick them, and log food (from text or a photo) by chatting.
It calls the Claude API from the browser with your own API key (Settings → ✨ Ask Claude; stored only in that
device's localStorage). The Anthropic SDK is bundled into `vendor/anthropic-sdk.js`; after updating
`@anthropic-ai/sdk`, rebuild it with `npm run build:sdk`.

## Reliability, tests and recovery
- How sync works and what it guarantees: [docs/SYNC_ARCHITECTURE.md](docs/SYNC_ARCHITECTURE.md)
- Getting data back (Recovery, backups, git history): [docs/DATA_RECOVERY.md](docs/DATA_RECOVERY.md)
- Before and after deploying: [docs/DEPLOYMENT_CHECKLIST.md](docs/DEPLOYMENT_CHECKLIST.md),
  [docs/MIGRATION_GUIDE.md](docs/MIGRATION_GUIDE.md), [docs/ROLLBACK_GUIDE.md](docs/ROLLBACK_GUIDE.md)
- Tests: `npm run lint`, `npm test`, `npm run test:e2e` (synthetic data only; CI runs all three on every PR)

