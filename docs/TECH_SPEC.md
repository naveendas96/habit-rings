# Habit Rings: technical spec

How the product in [PRODUCT_SPEC.md](PRODUCT_SPEC.md) is built, as of December 2026. Data formats are described in full in
[`AGENTS.md`](../AGENTS.md); this document covers the architecture, modules, flows and algorithms.

## 1. Architecture

```
            iPhone                                     GitHub
 ┌──────────────────────────────┐       ┌─────────────────────────────────────────┐
 │ PWA (index.html + modules)   │──────▶│ habit-rings-data (PRIVATE)              │
 │ Scriptable: widget, health-  │ REST  │  habits.json checks.json restores.json  │
 │   sync, trainerize-sync      │ API   │  snoozes.json log.json food.json        │
 │ Shortcuts: Habit Rings Sync  │       │  weight.json push/subscriptions.json    │
 └──────────────┬───────────────┘       │  reports/habit-rings.xlsx + .db         │
                │ loads code             └───────────────▲─────────────────────────┘
                ▼                                         │ DATA_TOKEN
 ┌──────────────────────────────┐       ┌────────────────┴────────────────────────┐
 │ GitHub Pages (PUBLIC)        │◀──────│ habit-rings (PUBLIC) + Actions          │
 │  app, scripts, shortcuts,    │deploy │  deploy.yml  hourly + on push           │
 │  cal/<calendarKey>.ics       │       │  export.yml  hourly (Excel + SQLite)    │
 └──────────────────────────────┘       │  reminders.yml every 15 min (Web Push)  │
                                        └─────────────────────────────────────────┘
```

- **No backend.** The GitHub Contents API is the database, git history is the audit log, and GitHub Pages is the host.
- **Two repos.** The public repo holds the code. The private `<owner>/<repo>-data` repo holds the data. Phone scripts
  work out the data repo from the site URL (`https://<owner>.github.io/<repo>/` → `<owner>/<repo>-data`).
- **One logic layer.** `core.js` and `food.js` are pure ES modules (no DOM, no storage). The browser, Node scripts,
  the export and the CLI all import them, and Scriptable runs equivalent code.

## 2. Code map

| File | Role |
|---|---|
| `index.html` | The whole UI (≈2.4k lines): views, sheets, `Store`/`Gh`/`fileStore` persistence and rendering. No build step. |
| `appearance.js`, `layouts.js`, `themes.css`, `art/`, `fonts/` | How the app looks: six layouts and Classic, see [APPEARANCE.md](APPEARANCE.md). No data logic. |
| `core.js` | Dates, routines, habit kinds, scheduling, Sundays, streaks, restores, cycles, the day summary, reminders and ring themes. |
| `food.js` | Food and weight schema, validation, edits, source merging, targets, totals, the cut, the daily tracker, the weight trend, the progress report, and the AI prompts and parsers. |
| `chat.js` | The ✨ Ask Claude chat: Anthropic SDK in the browser, a system prompt, and tools that act on the app's stores. |
| `widget.js` / `widget-loader.js` | Scriptable widget (Home and Lock Screen). The loader fetches the latest `widget.js` from Pages. |
| `health-sync.js` / `health-loader.js` | Scriptable script that receives Apple Health values from the Shortcut and writes them to the data repo. |
| `trainerize-sync.js` / `trainerize-loader.js` | Scriptable script that reads Trainerize workouts and weigh-ins through its API. |
| `sw.js`, `manifest.json`, `icon.svg` | PWA: install metadata and a service worker that shows push notifications. |
| `shortcuts/*.shortcut` | 8 signed "Habit Rings Sync" variants (scale / food / cycling) and "Trainerize Sync", all built and signed by `scripts/build-sync-shortcuts.sh` (`build-sync-shortcut.py`, `build-trainerize-shortcut.py`). |
| `vendor/anthropic-sdk.js` | The bundled Anthropic SDK (`npm run build:sdk`). |
| `scripts/` | `build-ics.mjs` (calendar), `send-reminders.mjs` (Web Push), `export.mjs` (Excel + SQLite), `log-entry.mjs` (checked writes for agents), `fetch-private.sh`, `check-site.mjs`, `build-sync-shortcut(s)`, and tests `test-*.mjs`. |
| `.github/workflows/` | `deploy.yml`, `export.yml`, `reminders.yml`. |

## 3. Data model (private repo)

| File | Shape (short; full schema in AGENTS.md) | Writers |
|---|---|---|
| `habits.json` | `{version: 2, categories[], habits[], settings}` | app, chat, agents |
| `checks.json` | `{"YYYY-MM-DD": [habitId…]}` | app, chat, health-sync (auto-ticks) |
| `restores.json` | `{"YYYY-MM-DD": [habitId…]}`: restores spent | app |
| `snoozes.json` | `{"YYYY-MM-DD": {habitId: routineId}}` | app |
| `log.json` | `{goals, workTypes, foods[], days: {date: {health, nutrition, workout[], session, work, food[]*, weight*}}}` (*older, read-only) | app, health-sync, trainerize-sync, agents |
| `food.json` | `{version: 1, targets {…, byDay, proteinPerKg}, currency, cut, days {date: {label, note}}, meals[], entries[]}` | app, chat, agents through `log-entry.mjs` |
| `weight.json` | `{version: 1, entries: [{date, kg, time, source, via, bodyFat, leanKg, bmi, note}]}`: one per date | app, chat, health-sync, trainerize-sync, agents |
| `push/subscriptions.json` | Web Push subscriptions | app |
| `reports/` | `habit-rings.xlsx`, `habit-rings.db` | export.yml |

Habit `id`s are permanent. Habits are stopped with `end`, never deleted, so past percentages can always be rebuilt.
When a schedule field changes, the old rules go to `h.history` (`core.js` `habitOn`/`withHistory`, agents:
`scripts/edit-habit.mjs`), so past days are always judged by the rules that applied then.

## 4. Persistence and concurrency

Details, guarantees and failure handling: [SYNC_ARCHITECTURE.md](SYNC_ARCHITECTURE.md). In short:

- **`sync.js`** holds the pure rules (queues, field-level patches, merges, backups, status), shared by the app and the
  Node tests.
- **Every change is saved on the device first, then queued** (`localStorage`, read on every use, so tabs share one
  queue; each op has an `opId` and leaves the queue only once GitHub accepted it).
- **`GH.apply(path, fn, message)`** reads the latest copy, applies the queued ops, `PUT`s with the sha, and on
  409/422/429/5xx or a network error re-reads and re-applies with backoff (4 tries). Ops are idempotent.
- **Field level:** a log edit sends only the fields it changed (`{k, set, base}`), a weight edit is a `patch`, habit
  and category edits are field patches. Apple Health, Trainerize, MyFitnessPal and agent edits to other fields survive.
  A same-field conflict keeps the newer edit and puts the other value in Settings → Recovery.
- **A failed read is never "empty":** only 404 means a file doesn't exist yet (app and `fetch-private.sh`).
- **First sync** merges this device's data into the repo record by record, after a snapshot.
- **The Scriptable scripts** write directly with the same read-modify-write and sha check; the token is in the iOS
  Keychain (`habit-rings-token`).
- **Load order on open:** the cached habits render at once; `habits.json` and the six data files then load in parallel.

## 5. Scheduling engine (`core.js`)

- **Dates** are `YYYY-MM-DD` keys. `parseKey` builds a local Date at noon (safe across DST). `addMonths` clamps
  (31 Jan + 1 month = 28 Feb).
- **`kind(h)`**, in order of precedence: `cycle` (every) › `weekly` (perWeek) › `monthlyGoal` (perMonth) › `interval`
  (everyDays > 1) › `monthDates` › `days` › `daily`.
- **`onDay(h, k)`** checks it is active (start/end), not a goal or cycle, then applies the kind's rule. Interval:
  `((daysBetween(anchor, k) mod n) + n) mod n == 0`. Month dates: `-1` means the last day.
- **Sunday layer:**
  - `restDay(k)` is true on Sundays and on holidays: `settings.holidays` in habits.json, `{"YYYY-MM-DD": true}`
    (`false` = taken back; merged per day). `useHolidays(settings)` loads them; `daySummary` and `remindersFor` call it.
  - `plannedOn = !bonus && onDay` (used for habit food).
  - `scheduled = plannedOn && !restDay` (rings, %, reminders).
  - `bonusOn = onDay && (bonus || restDay)`.
- **Cycles:** due date number n is `nthDue(h, n)`, with the window `[due − lead, due + grace]`.
  - `cycleAt` finds the window containing k.
  - `nextCycle` finds the first window not yet closed.
  - `cyclesBetween` lists the due dates in a range.
  - Searches start near the answer (`approxN`), with an iteration cap.
- **Streaks:** `streakOn = !restDay && onDay`.
  - `currentStreak` walks back from k. An undone day breaks it unless it is k or later than today.
  - `bestStreak` scans up to 730 days.
  - `lastMissed` finds the latest breakable day within 60 days (the target for a restore).
- **Restores:** `restoreRules(settings)`, defaulting to 15k steps or 5 km cycling. `restoreEarned(health, rules)` is
  the first rule where every number is reached. `restoreLedger(days, used, rules)` → `{earned[], spent[], left}`.
- **`daySummary(data, checks, k, now, snoozes)`** gives the single per-day model shared by the app, widget and
  native surfaces: totals, by category, routines with the current or next one, open tasks and bonus points.
- **`remindersFor(data, k, done, snoozes)`** lists the notifications due that local day (routine, habit time, and a
  task nudge with one tag per day so each replaces the last).

## 6. Food and progress engine (`food.js`)

- **Validation:** `checkFoodEntry`, `checkWeightEntry` and `checkFoodFile` return `{errors, warnings}`, and errors
  block the save.
  - id pattern, date, time, meal, source and confidence;
  - grams required for photo and text estimates;
  - macro weight must not exceed the food's weight;
  - a warning when kcal is far from 4P + 4C + 9F.
- **Edits:** `addFoodEntry` does nothing if the id already exists (safe to retry). `setWeightEntry` replaces by date.
- **Source merging, `allFoodEntries(food, log, extra)`:**
  1. `healthFoodEntries(log)`: one synthetic entry per date with `days[date].nutrition.kcal > 0` or diary items. Its items are, in
     order of preference:
     `days[date].mfp.items` (food names from the MyFitnessPal diary page, `{meal, name, portion, kcal, protein, carbs, fat}`,
     written by health-sync.js, which reads www.myfitnesspal.com/food/diary in a Scriptable WebView that keeps the
     user's own sign-in; opt-in with Keychain `habit-rings-mfp`; it wins over Health, which MyFitnessPal updates late),
     then `nutrition.meals` when they add up to the day's kcal within 2% (one per meal, named by time:
     Breakfast · 08:15), else one "day total" item.
  2. On those dates, habit-food entries (`extra` with `fromHabit`) are dropped. Entries from `food.json` and older
     `log.json` food are kept and add to MyFitnessPal's total.
  3. Sorted by date and time.
- **`habitFoodEntries(file, checks, plannedOn, upTo)`:**
  - fixed macros per ticked habit with `food`;
  - a category's `food` × (done ÷ due) over its habits with no food of their own that are due that day;
  - `food.until` stops it after that date.
- **Targets, `targetsOf(food, log, kg, date)`:** older `log.goals` ⊕ `food.targets` ⊕ `targets.byDay[weekday]`. If
  `proteinPerKg` is set, protein = round(perKg × the 7-day average kg).
- **Totals:** `entryTotals` and `sumTotals` (with `partial` when an item lacks carbs or fat). `dailyTotals` covers only
  days with entries.
- **Weight:** `weightSeries` (older log entries overlaid by `weight.json`), `withMovingAvg` (7 calendar days),
  `weightOn`, `fatKg`.
- **Cut:** `cutDay` (day n of N) and `cutWeeks`.
  - Week 0 is the start weight.
  - Week w takes the mean weigh-in, loss against the previous week that has one, and the total.
  - Average kcal and protein count logged days only; also spend and notes.
- **`holidayEntries`:** read-only entries (`source: "holiday"`, `estimated: true`) that top a holiday up to `HOLIDAY_KCAL` or to
  `food.json days[date].kcal`. Callers add them to `extra`, so every total, chart, the widget, reminders and the Excel agree.
- **`monthReport`:** the month's sums from `dailyTracker` rows; `skip` says why a day is not counted.
- **`splitMeals`:** a pasted AI reply → one entry per meal (`items[].meal`); a meal picked by hand wins for a single meal.
- **`dailyTracker`:** one row per day, newest first. "Logged" means food other than `fromHabit`.
  - burn = active + resting kcal;
  - deficit = burn − kcal (only on logged days);
  - protein met or short;
  - steps, workout, label and note.
- **`weightTrend`:** 7-day averages now and 14 days ago. `enough` needs data 14 days back and 4+ weigh-ins in the last
  14 days. Plateau: −0.2 < Δ14 ≤ 0.3. Gaining: Δ14 > 0.3. Fat and lean change over ~4 weeks.
- **`progressReport`:** `{trend, week, tips[]}` using the rules in Product spec 3.7. The app's Progress card, the
  export's Progress sheet and alerts all call it.
- **AI relay (no key):** `aiPrompt` / `parseAIReply` and `workoutPrompt` / `parseWorkoutReply`. `extractJSON`
  accepts code fences, smart quotes and trailing commas, then the result goes through the same validation. Photo
  estimates with a key use `estimateFood` (chat.js) and the same parser.
- **Photo without a key:** a web page can't choose the receiving app or chat, so `photoToChat` copies the photo as PNG
  (`ClipboardItem`) and opens `ht.aiChats[ai]` (this device only, chat addresses checked by `CHAT_LINK`) or a new chat.
  If the copy is refused, `sharePhoto` opens the share list.
- **Leaving the app (`leaveTo`):** in the iPhone Home Screen app, links to AI sites open in Safari (`x-safari-https:`),
  not with `window.open`, which leaves an empty in-app browser over the app. `ht.foodDraft` reopens the Add food sheet
  if iOS closed the app within 30 minutes.

## 7. Integrations

### 7.1 Apple Health (`health-sync.js` + the "Habit Rings Sync" shortcut)
- **Shortcut** (generated by `scripts/build-sync-shortcut.py`, one signed variant per combination of
  `--scale --food --cycling`, plus an optional `--source <device>`):
  0. Cooldown: run the script with `{check: 1}`. If it answers `skip`, stop.
  1. Activity: steps, active and resting energy, exercise minutes and walking/running distance for 4 days grouped by
     day, plus the latest resting heart rate from 7 days.
  2. Scale: weight (latest in 30 days, with its source app) and body fat %.
  3. Food: dietary energy, protein, carbohydrates and total fat for 8 days.
  4. Cycling: distance.
  5. Scale: lean mass and BMI.
  - Each stage builds a Dictionary and calls Scriptable's **`UnifiedRunScriptIntent`** (saved script plus JSON input,
    output "Script Result").
  - Stages are separate because "Find Health Samples" stops the whole shortcut when a type has no samples.
- **Wire format:** `"YYYY-MM-DD=value[@source];…"`, where a plain number means today. `num()` accepts thousands
  separators and decimal commas.
- **Script:**
  - keeps 3 days of activity and 7 of food;
  - writes `days[date].health` and `days[date].nutrition` only when they change;
  - weigh-ins go to `weight.json` on their own date with `via: source`, skipping `settings.health.ignoreWeightFrom`
    (default `['MyFitnessPal']`);
  - auto-ticks habits whose `health` goal is met on each date;
  - a 30-minute cooldown file;
  - asks for the token in the app on first run (secure field, saved to the Keychain);
  - silent output for the automation;
  - `status.json` → `health`, `food {kcal, items, diary}`, `scale` `{at, ok}` for what each run read (the app's sync panel);
  - food moved off a day in the food app: that day's `nutrition` is removed (only within the week the shortcut sends);
  - `{check: 1, input: 'force'}` skips the cooldown: the shortcut takes text input ("Receive Text"), which the app's
    ⟳ button sends;
  - MyFitnessPal diary (opt-in, Keychain `habit-rings-mfp`): opened in Scriptable with no input, the script shows a
    WebView to sign in to myfitnesspal.com (the session stays in the WebView; no password is stored). The
    activity run (so also when Health has no food and the shortcut stops before its food step) loads
    `/food/diary?date=` in a hidden WebView for today, yesterday and days since the last complete read (at most 7,
    newest first, 15 s per page, no new page after 30 s); the food run reads today, yesterday and changed days. It parses `tr.meal_header` tables
    (`mfpPage`, `mfpItems`) and writes `days[date].mfp = {items, updated}` when changed. Errors never fail the sync;
    "0 items" reports the columns and rows it saw.
- **⟳ Sync button (`sync.js`, `syncShortcutsURL`)** on iOS opens
  `shortcuts://x-callback-url/run-shortcut?name=Habit Rings Sync&input=text&text=force` with x-success → Trainerize
  Sync (only if a day has a Trainerize session). No callback to the PWA is possible; `visibilitychange` reloads data.
- **Trigger:** a Shortcuts automation, App → Is Opened → Run Immediately. Night-time automations can't read Health
  while the phone is locked.

### 7.2 Trainerize (`trainerize-sync.js`)
- Signs in to the Trainerize API with credentials kept in the Keychain (typed by the user in Scriptable).
- Backfills 45 days the first time, then 14.
- Writes `days[date].workout` + `session{source: 'trainerize', name, start, minutes, rpe}` and weigh-ins with
  `source: 'trainerize'`.
- Copies only workouts marked complete in Trainerize, on the **day Trainerize shows them**. One done late stays on its
  planned day, as it does there.
- Completed cardio with a duration goes to `days[date].cardio [{name, minutes, km}]`.
- Every run, also a failed one, writes `status.json` → `trainerize {at, ok, note, lastOk}` in the data repo, in fixed wording
  (never the login or a server message). The app shows it on Log and in Settings.
- Replaces a day's workout only if it came from Trainerize, is empty, or is an untouched ↻ Repeat copy of another day's
  Trainerize workout.
- Set up from Settings → Apple Health & Trainerize: copy `trainerize-loader.js` into Scriptable as "Trainerize Sync", add
  `shortcuts/trainerize-sync.shortcut` (one step: run that script) and a Time of Day automation. The coach's group
  (`GROUP` in `trainerize-sync.js`) is hard-coded for now.

### 7.3 Widget (`widget.js`)
- Reads the private files with the Keychain token.
- `cached()` keeps the last good copy on disk for offline use.
- Renders `core.daySummary` for every widget family, including the Sunday rest-day state.
- Medium and large use the app's Bento look: tiles for the rings, calories, protein, the latest weigh-in and the last workout.
  `sizeOf()` picks the tile sizes from the phone's screen; `test-widget.mjs` checks that they fit on four phone sizes.

### 7.4 ✨ Ask Claude (`chat.js`)
- The browser Anthropic SDK with the user's key. The model can be chosen (Opus, Sonnet or Haiku 5.5).
- **Tools:** `save_habit`, `stop_habit`, `resume_habit`, `save_category`, `set_tick`, `log_food`, `set_weight`,
  `set_day`. Each runs against the app's own stores, so it uses the same validation and commit path as the UI.

### 7.5 Reminders (`reminders.yml` → `send-reminders.mjs`)
- Every 15 minutes, computes `remindersFor` for the local day in `settings.timezone`.
- Sends the ones that fell due since the last run through Web Push (VAPID; the private key is the `VAPID_PRIVATE_KEY`
  secret).
- Subscriptions are in `push/subscriptions.json`. `sw.js` shows the notification and focuses or opens the app on tap.

### 7.6 Calendar (`deploy.yml` → `build-ics.mjs`)
- Hourly and on every push: fetches the private `habits.json` and writes `cal/<settings.calendarKey>.ics` into the
  Pages site.
- The key is a secret and must never be printed. Logs show counts only.

### 7.7 Export (`export.yml` → `export.mjs`)
- Hourly: builds the Excel workbook (ExcelJS) and the SQLite database from all the private files through `core.js`
  and `food.js`.
- Commits to `reports/` only when something changed.

## 8. Deployment and secrets

| Secret / setting | Where | Used by |
|---|---|---|
| `DATA_TOKEN` | Actions secret: a fine-grained token, Contents read and write on the data repo | deploy, export, reminders |
| `VAPID_PRIVATE_KEY` | Actions secret | reminders |
| GitHub token (phone) | the browser's localStorage and the iOS Keychain | app, widget, health-sync, trainerize-sync |
| Anthropic API key | localStorage on that device | chat |
| `settings.calendarKey` | private `habits.json` | legacy calendar URL (being replaced: see DEPLOYMENT_CHECKLIST) |
| `settings.calendarUrl` | private `habits.json` | private calendar link (secret gist), shown in Settings |
| `GIST_TOKEN`, `CALENDAR_GIST_ID` | data-repo Actions secrets | `publish-calendar.mjs` (private delivery) |
| `CALENDAR_DELIVERY` | public-repo Actions variable | `private` = never publish a calendar in the public Pages site |

`deploy.yml` copies a fixed list of files plus `vendor/` and `shortcuts/` into `_site`. `check-site.mjs` fails the
deploy if a module the app imports is missing, rather than shipping a blank app. The deploy job waits for the test
workflow. The calendar key is masked in logs and the builder never prints it; private files are removed from the
workspace before the Pages artifact is made.

## 9. Testing

All tests use synthetic data; none reads the private repo or a real token.
- `npm run lint` (`scripts/lint.mjs`): ESLint over the inline `index.html` module, the shared modules, jobs and the
  Scriptable scripts (duplicate keys, undefined names, unreachable code, accidental globals, missing named imports).
- `npm test`: `test-deploy`, `test-calendar` (the key never reaches logs), `test-reminders` (dedupe, retries, catch-up,
  DST), `test-sync` (queues, field-level ops, conflicts, first-sync merge, backups, status), `test-fetch-private`
  (only 404 → empty), `test-core`, `test-history` (schedule history + agent CLI), `test-widget`, `test-food`,
  `test-health-sync` (mocked Scriptable APIs).
- `npm run test:e2e`: Playwright, Chromium and iPhone 13 WebKit, against an in-memory fake GitHub
  (`tests/e2e/helpers.mjs`). This is a browser simulation: it does not prove that iOS Shortcuts, Apple Health,
  Scriptable or push notifications work on a real iPhone.
- `LOOK=bento npm run test:e2e` runs the shared browser tests in one of the six layouts.
- `.github/workflows/test.yml` runs all of the above on pull requests; `deploy.yml` runs it before deploying.
- `scripts/screenshots.mjs OUT` captures 60 screens (5 widths × light/dark × 6 tabs) for visual comparison.
- `scripts/log-entry.mjs check data` validates the live data files.

## 10. Known limits and technical debt
- **Same-field edits on two devices:** the later upload wins; the other value is kept in Recovery, not merged.
- **Two Scriptable scripts and the app writing one file** rely on the sha check and retries; a script that fails after
  4 retries reports it and runs again next time.
- **`index.html` is one large file.** The UI could be split into modules (logic is already split out).
- **GitHub API rate limits and Actions delays** (a few minutes) are accepted trade-offs of having no backend.
- **MyFitnessPal diary reading** depends on the page's HTML (no public API; unofficial, against its terms of use).
  The tests use a fake page; real-page changes surface as "0 items" with the page shape in the sync message.
- **Imported shortcuts** can lose Health types on some iPhones even with an identical plist; cause unknown, fixed by
  re-picking the type in the editor.
