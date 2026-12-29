# Habit Rings: product spec

Describes the product as it is built today (December 2026). It is a record of current behaviour, not a roadmap.
For how it is built, see [TECH_SPEC.md](TECH_SPEC.md).

## 1. What it is

A personal, phone-first habit and body-composition tracker. One screen per day: checkboxes grouped by category,
Apple-style rings that fill as you tick, and a food, weight and training log beside it. It is meant for one person
following a plan (for example a fat-loss cut with a coach). Anyone can run their own copy: the app is public code,
and each user's data lives in their own private GitHub repository.

### Principles
- **Phone first.** An installable web app (Add to Home Screen) with widgets and push reminders. No App Store.
- **Your data stays yours.** Everything is plain JSON in a private GitHub repo, with full history. There is no
  server and no database to run.
- **Automatic where possible.** Apple Health, MyFitnessPal and Trainerize feed it. Ticks happen by themselves when a
  goal (such as 10,000 steps) is reached.
- **Nothing counts twice.** Every number has exactly one source on any given day.
- **Honest numbers.** A day with nothing logged is missing, not zero. Low-confidence estimates are flagged.
- **Plug and play.** A new user sets it up from Settings in about 5 minutes, with nothing hard-coded to one person.

### Who uses it
| User | Needs |
|---|---|
| The owner (primary) | Tick habits fast, see the day's progress, follow a cut, and get warned early about plateaus. |
| A coach or friend | Optional read access to the Excel export. |
| AI agents (Claude, Codex, Grok…) | Change habits, log food from photos and answer stats questions by editing the data repo under the rules in `AGENTS.md`. |
| Someone setting up their own copy | Fork, set two secrets, follow the in-app setup. |

## 2. Screens

The tab bar has six tabs: **Today · Food · Log · Habits · Stats · Settings**. A date strip at the top moves
between days.

The app has seven looks: **Bento** (default for new installs), **Pulse, Zen, Journey, Aura, Mono**, and **Classic** (what
existing devices keep until they choose). They differ in how Today is arranged and in colour and type; every feature
is in all of them. The descriptions below are of Classic. See [APPEARANCE.md](APPEARANCE.md).

### 2.1 Today
- **Rings:** one ring per category (outer to inner). Each fills with ticked ÷ scheduled habits for the day. The
  centre shows the day's %.
- **Routines:** the day's habits grouped Morning ☀️ · Afternoon 🌤️ · Evening 🌆 · Night 🌙 · Anytime ✨. The routine
  you're in now is highlighted.
- **Tick** a habit with one tap. **Snooze** one to a later routine for today only.
- **Due:** recurring tasks (monthly, quarterly…) whose window is open, with "due in N days" or "overdue".
- **Nice to have ⭐:** bonus habits. Every Sunday all habits move here (see 3.3). Ticks earn brownie points and never
  count as missed.
- **Streaks:** the current streak per habit. A **restore** can mark one missed day as kept (see 3.4).

### 2.2 Food
- Meals (breakfast, lunch, snacks, dinner) with each item's grams, kcal and protein/carbs/fat, the source (photo,
  text, app, MyFitnessPal, ticked habit) and how sure the estimate is.
- Totals against the **day's targets**. Targets can differ by weekday (for example a higher Sunday), and protein can
  follow body weight (g per kg).
- **Add food:** typed, a saved meal or recipe, or **✨ Estimate with AI**. With a Claude API key, **📷 Photo of my food**
  shows the numbers in the app, ready to add. Without a key, Claude and ChatGPT open directly with the photo copied, to paste
  there: in the chat saved under "Always open the same chat", or in a new one with the question. Gemini does so once a chat is
  saved. Google and other apps use the share list, with the question copied; a typed dish opens Claude, ChatGPT, Gemini or Google's AI Mode with the
  question and answer format. You paste the JSON reply back. Either way the app checks it, and nothing is saved until you tap Add.
- **MyFitnessPal days:** when Apple Health has food for a day, that day's total is MyFitnessPal's plus anything logged
  in the app (a photo of something MyFitnessPal doesn't have). Habit food (ticked shakes, supplements) doesn't count
  that day, since it is logged in MyFitnessPal too.
- The MyFitnessPal card lists each food by name (meal, portion, kcal, protein, carbs, fat) once MyFitnessPal is
  turned on: run Habit Rings Health in Scriptable and sign in to MyFitnessPal there. Each sync then reads the
  MyFitnessPal diary page for today, yesterday and days missed since the last read (at most a week). Without it, the card lists the day meal by meal (time and numbers),
  because MyFitnessPal sends Apple Health numbers only.
- A **14-day calorie chart**, a **body-weight chart** with a 7-day average, and body fat and lean mass from a smart scale.
- **Progress:** trend (kg/week), plateau and too-fast-loss alerts, and the week's logging, protein, steps and
  training, as a short prioritised list of tips.
- **Cut:** day N of M, and a week-by-week table (mean weight, loss this week and in total, average kcal and protein,
  spend, notes).
- **Day tags:** Gym, Cardio, Rest, Work, Travel or Event, plus a note, to explain outliers.

### 2.3 Log
- **⌚ Apple Health:** steps, active and resting kcal, exercise minutes and resting heart rate for the day, with the
  time they were last updated.
- **🏋️ Workout:** exercises with sets (reps × kg), plus the session name, minutes and RPE. Comes from Trainerize sync,
  manual entry, or a screenshot read by any AI app (same copy-prompt, paste-JSON flow as food).
- **💼 Work:** type (Office, WFH, Travel, Leave…), hours, focus (1–5) and notes.

### 2.4 Habits
- Habits by category, plus recurring tasks and stopped habits (kept for history).
- Add or edit a habit: name, emoji, category, repeat rule, routine, time, reminder and calendar on/off, nice-to-have
  and points, food per tick, and an auto-tick Health goal.
- Habits are never deleted. **Stop** sets an end date so past percentages don't change.

### 2.5 Stats
- **Calories by month:** burned (Apple Watch) − eaten = used for weight loss, and that in kg (7,700 kcal ≈ 1 kg). Only finished
  days with both numbers count. A day is left out, with the reason shown, when there is no watch data, resting energy is under
  75% of the usual (watch off), no food is logged, or the food is under 40% of the target. The scale is compared over the same
  time: first week of weigh-ins against the last. From 14 days apart and 7 counted days on, a gap over 200 kcal a day is pointed out.
- Consistency over 7 and 30 days and all time, a 16-week heatmap, per-category and per-habit rates, weekly and
  monthly goals, recurring-task history, brownie points and the streak-restore ledger.

### 2.6 Settings
- **🎨 Appearance:** look, light/dark/system, 12 accent colours, density, illustrations, Bento tiles, presets. Preview first, then Apply. Kept on this device only.
- **✨ Ask Claude:** your own API key and a model choice (the key is stored on this device only).
- **Food targets** (base and per weekday, protein per kg), **saved meals**, **cut** (name, start date, days, start
  weight).
- **Routines and reminders** (times, on or off), **notifications on this device**.
- **Widget** setup (Scriptable), **calendar** subscription link, **ring style** (Vivid, Jewel, Champagne, Ocean).
- **⌚ Apple Health and Trainerize:** a 5-minute guided setup. Copy the script, tick what you own (smart scale, food
  app, cycling) to get the matching shortcut, then add an "app is opened" automation. Shows when the last sync ran.
- **Categories**, **Sync** (GitHub token and data repo), **Backup** (export or import JSON).

## 3. Features and rules

### 3.1 Habits and repeat rules
| Rule | Example | Counts toward the daily % |
|---|---|---|
| Every day | Water | yes |
| Weekdays chosen | Mon/Wed/Fri gym | yes, on those days |
| Every N days | Zinc on alternate days | yes, on its days |
| Dates of the month | Rent on the 5th, last day (-1) | yes, on those dates |
| N× a week / N× a month | Gym 3× a week, any day | no: shown as a goal |
| Recurring task | Car service every quarter | no: shown in **Due** |
| Nice to have (`bonus`) | Reading | no: earns ⭐ points |

- A habit counts from `start` to `end`. Adding one sets `start` to today, so history doesn't change.
- **Recurring tasks** open `lead` days before the due date and close `grace` days after it. Then they close on their
  own, and count as missed if not ticked. Defaults (lead/grace): week 1/1, 2 weeks 2/2, month 3/3, quarter 7/7,
  half-year 10/10, year 14/14.

### 3.2 Daily %, rings and routines
- Daily % = ticked ÷ habits scheduled that day. Goals, tasks and nice-to-have habits are left out.
- Each category ring uses the same formula within the category.
- Routine times are 06:30, 13:00, 18:30 and 21:30 by default and can be changed.

### 3.3 Sundays and holidays are rest days
On a Sunday, or a day marked with the **Holiday** switch on Today (past and coming days too), every habit is nice to have:
- not in the rings, the %, stats or reminders;
- never adds to a streak and never breaks one;
- ticks earn brownie points.

Food from habits still follows the habit's own schedule on rest days.

**Calories on a holiday** (not on Sundays): once the day is over it counts as 2,500 kcal eaten, or as the logged food when
that is more. A number typed under Food → "Holiday calories" always wins, also today. The estimate has no protein, so
those days are left out of protein averages and never count as a missed protein target.

### 3.4 Streaks and streak restores
- **Streak** = days in a row the habit was done, counting only days it was scheduled (Sundays and holidays skipped). Today being
  unticked doesn't break it, because the day isn't over.
- **Earn a restore** on any day a rule is met from that day's Apple Health numbers. Defaults: **15,000 steps** or
  **5 km cycling**. Rules can be configured, and every number in a rule must be reached.
- **Spend a restore** to mark ONE missed day of ONE habit as kept. It counts for the streak only, never for the daily %.
- The ledger shows earned, spent and left.

### 3.5 Food
- **Sources:** MyFitnessPal's day total (through Apple Health), entries logged in the app, by chat or by an agent,
  older log entries, and **habit food**. On a MyFitnessPal day habit food is left out; everything else adds up.
- **Habit food:** a habit can add fixed macros on each tick (for example a protein shake). A category can add macros
  when all its habits due that day are ticked, or a proportional share if only some are. Each can have an `until`
  date: later ticks add nothing (used once shakes are logged in MyFitnessPal instead).
- **Entry checks:** a photo or text estimate must give grams, kcal, protein, carbs, fat and a confidence. Physically
  impossible items are refused, and kcal far from 4P + 4C + 9F gives a warning.
- **A "logged" day** needs food besides ticked habits. Shakes alone don't make a day count, which avoids a fake
  2,000 kcal deficit.

### 3.6 Weight and body composition
- One weigh-in per date (a later one replaces it). Sources: smart scale through Apple Health, Trainerize, chat, or
  the app.
- Weights that MyFitnessPal writes to Health are ignored by default. This list can be set
  (`settings.health.ignoreWeightFrom`).
- The 7-day moving average drives everything. Single weigh-ins are never compared, because water moves the scale ±1 kg.

### 3.7 Progress engine (the same rules in the app, the Excel export and alerts)
| Signal | Rule |
|---|---|
| Plateau | 7-day average down less than 0.2 kg (and up no more than 0.3 kg) over 14 days, with 4+ weigh-ins in those 14 days |
| Gaining | 7-day average up more than 0.3 kg in 14 days |
| Too fast | losing more than 1% of body weight a week |
| On track | losing 0.2 kg a week or more |
| Coaching tips | logging under 5 of 7 days · protein met on fewer than 5 logged days · steps under 8,000 · fewer than 3 workouts · lean mass down more than 1 kg in 4 weeks |

A plateau with poor logging says "log first". A plateau while over target says "get back to target". A plateau
while on target suggests more steps (if calories are already ≤ 1,900) or 150 kcal less.

### 3.8 Automatic sync
| From | How | Writes |
|---|---|---|
| Apple Health (steps, energy, exercise, resting heart rate, distance, cycling) | "Habit Rings Sync" iPhone Shortcut → Scriptable script, run when a chosen app is opened (at most every 30 min) | `days[date].health` for the last 3 days |
| MyFitnessPal (kcal, protein, carbs, fat) | same, through Apple Health | `days[date].nutrition` for the last 7 days |
| MyFitnessPal food names (optional) | every sync reads the MyFitnessPal diary page, also when Apple Health has no food, after a one-time sign-in in Scriptable | `days[date].mfp.items` for today, yesterday and missed days (at most a week) |
| Smart scale (weight, body fat %, lean mass, BMI) | same, through Apple Health | `weight.json` on the weigh-in's own date |
| Trainerize (workouts, weigh-ins) | Scriptable script, nightly automation | `days[date].workout` + `session`, `weight.json` |

**After ⟳**, a panel in the app lists each source (Watch, scale, MyFitnessPal, Trainerize) with what it brought, or why not.

**⟳ Sync now** (header button, iPhone): runs Habit Rings Sync without the 30-minute wait, then Trainerize Sync if
Trainerize is in use, and reloads the data on return. iOS opens the Shortcuts app while it runs (a web app can't run
shortcuts in the background). On other devices ⟳ just reloads the latest data.

Habits with a Health goal (for example `{"steps": 10000}`) tick themselves once the day's numbers reach it. Missed
runs catch up on their own, because every value carries its date.

### 3.8a Reliability and recovery
- **Nothing is lost silently.** Every change is saved on the device first and uploads when it can; Settings shows each
  part's sync state, what failed and why, and how many changes wait. ⟳ says "Up to date" only when that's true.
- **Edits made at the same time merge field by field** (a work-hours edit never removes a Trainerize workout; a typed
  weight keeps the scale's body fat). When the same field changed in two places, the later edit wins and the other
  value is kept in **Settings → Recovery**.
- **First sync on a new device** merges its data with the repo's; a snapshot is taken first.
- **Backups** contain everything (habits, ticks, food, weight, workouts, restores, snoozes, waiting changes) and never
  tokens, keys or calendar links. Import previews the contents and merges by default; replace is offered after a
  snapshot. Importing twice adds nothing.
- **Changing a habit's schedule keeps its past** (old days, streaks, goals and food totals use the rules of that time).

### 3.9 Reminders, calendar and widget
- **Push reminders:** one per routine (listing its habits), one per habit with its own time, and open recurring tasks
  3× a day as one combined notification until done.
- **Calendar feed:** a private ICS link of habits and tasks, rebuilt hourly. One-way: you tick in the app, not the
  calendar.
- **Widget (Scriptable):** Home Screen small, medium and large, and Lock Screen circular, rectangular and inline. It
  shows rings, the next routine's habits, Sunday rest status and food left. It keeps working offline from the last
  good copy.

### 3.10 ✨ Ask Claude (in-app chat)
Chat in plain words to add, change, stop or resume habits, create categories, tick or untick, log food (from text or
a photo), set a weigh-in and tag a day. It uses your own Anthropic API key, called from the browser. Every change is
committed to the data repo straight away.

### 3.11 Stats export
An Excel workbook and a SQLite database, rebuilt hourly in the private repo.
- **Sheets:** Progress, Food (a cut-sheet row per day), Workouts, Cut weekly, Workout sets, Food items, Weight,
  Health, Overview, Bonus, Daily, Habits, Categories, Streak restores, Tasks, Goals, Log, Work.
- **SQLite** has the same data as tables and views, for agents to query.

### 3.12 AI agents
`AGENTS.md` is the contract. Agents edit only the private data repo, pull first, never delete habits (they set
`end`), log food and weight only through the checked CLI (`scripts/log-entry.mjs`), and never publish secrets.

## 4. Non-functional requirements
- **Privacy:** personal data only in the private repo. The public site has code and demo habits only. The calendar URL
  carries a secret key. API keys and tokens stay on the device (localStorage or the iOS Keychain).
- **Offline:** the app and widget show the last good copy when offline.
- **Concurrency:** many writers (app, chat, Health, Trainerize, agents, export). Every write is read → change → commit
  with retry, so nothing is overwritten.
- **History:** git history is the audit log, and data is never rewritten silently.
- **Time zone:** days are local dates (Asia/Kolkata by default). Food is dated by when it was eaten.

## 5. Known limits (current state)
- **Slow first load on mobile:** several GitHub API reads happen before the first render, with no cache-first render.
  Fixes were proposed but not done.
- **iOS rules:** Health data is unavailable to shortcuts while the phone is locked, so sync runs on app open, not at
  night. A shortcut stops if a requested Health type has no data, hence the per-user shortcut variants.
- **⟳ opens the Shortcuts app:** a home-screen web app can't run shortcuts silently or be reopened by link; you
  switch back yourself.
- **Shortcut imports:** on some iPhones a freshly imported shortcut loses some Health types ("No Samples Found");
  re-pick them in the shortcut editor once.
- **MyFitnessPal food names** come from reading the diary web page with your own sign-in. MyFitnessPal has no public
  API and its terms don't allow automated access, so a site change can break it; totals then fall back to Apple Health.
- **GitHub is the database:** the hourly jobs can run a few minutes late, and the API has rate limits.
- **Single user per deployment.**
