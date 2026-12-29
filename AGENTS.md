# Habit Rings: guide for AI agents (Claude, Codex, Grok, any other)

The user asks you in plain words to add, change or remove habits and categories.
You do it by editing **`habits.json` in the PRIVATE repo `naveendas96/habit-rings-data`** and nothing else.
This public repo (`habit-rings`) only holds the app code; it has no copy of the user's habits.

```bash
# from this repo's folder (data/ is gitignored here)
[ -d data ] || gh repo clone naveendas96/habit-rings-data data
git -C data pull
# (if gh can't clone: git clone https://github.com/naveendas96/habit-rings-data data)
# … edit data/habits.json …
HABITS="$PWD/data/habits.json" node scripts/test-core.mjs && node scripts/build-ics.mjs data/habits.json /tmp/test.ics
git -C data commit -am "Habits: <what changed>" && git -C data push
```

The app picks up the change on its next refresh. The calendar feed rebuilds every hour (or run
`gh workflow run deploy.yml -R naveendas96/habit-rings` to update it now). Food and weigh-ins have their own files and a checked way to add them: see **Food & body weight** below. Ticks live in `checks.json`, streak restores spent in `restores.json` (`{"YYYY-MM-DD": ["habit-id"]}`), one-day snoozes in `snoozes.json` (`{"YYYY-MM-DD": {"habit-id": "evening"}}`) in the same
private repo: the app writes both, never edit them.

**Stats questions** ("how consistent was I with supplements this month?"): query `data/reports/habit-rings.db`
with `sqlite3` (tables/views listed in README.md). It is rebuilt hourly; for up-to-the-minute numbers run `npm run export` first.

**Always pull first.** The app itself also commits to `habits.json` when the user adds habits on their phone.
Never copy `habits.json` into the public repo, and never print `settings.calendarKey` anywhere public.

## Schema

```jsonc
{
  "version": 2,
  "categories": [
    { "id": "health", "name": "Health & Fitness", "icon": "💪", "color": "#ff375f" }
  ],
  "habits": [
    {
      "id": "workout",           // unique, kebab-case, NEVER change it once created
      "name": "Workout",
      "icon": "🏋️",              // optional, one emoji
      "category": "health",      // must match a category id
      "start": "2026-12-01",     // YYYY-MM-DD, first day it counts
      "end": "2027-01-31",       // optional, last day it counts

      // REPEAT: use exactly ONE of these
      "days": "daily",           // every day, or a list: ["mon","tue","wed","thu","fri","sat","sun"]
      "everyDays": 2,            // every N days (2 = alternate days), counted from "anchor"
      "anchor": "2026-12-08",    //   a date it is due on (defaults to "start")
      "monthDays": [1, 15, -1],  // on these dates each month (-1 = last day of month)
      "perWeek": 3,              // flexible goal: any 3 days a week (does not affect the daily %)
      "perMonth": 2,             // flexible goal: any 2 days a month (does not affect the daily %)
      "every": "quarter",        // RECURRING TASK: "week" | "2weeks" | "month" | "quarter" | "half" | "year"
      "due": "2027-01-15",       //   with every: the next (or any past) due date; later ones repeat from it
      "lead": 7, "grace": 7,     //   optional: days it appears early / stays open late (defaults below)
      "done": ["2026-10-15"],    //   due dates already completed (the app writes this; keep it, all of it)
      "history": [               // OLD RULES, written by the app and scripts/edit-habit.mjs: never edit by hand, never delete
        {"until": "2026-12-14", "days": ["mon","wed","fri"], "category": "health", "...": null}
      ],                         //   each entry = every schedule field as it was up to and including "until"

      // NICE TO HAVE (optional, daily-type habits): never counts as missed and stays out of the rings/daily %;
      // each tick earns brownie points shown as ⭐ on Today, Stats, widgets and the export ("bonus" table).
      "bonus": true,
      "points": 1,               //   optional, points per tick (default 1)

      // FOOD FROM A TICK (optional): each tick adds this to the day's food totals (Food tab, widget, export)
      "food": { "kcal": 130, "protein": 23 },   // e.g. a protein shake; also carbs, fat
      // on a CATEGORY instead: "food": { "kcal": 60 } is added when every habit due in it that day is ticked,
      // a share when only some are (habits with their own "food" don't count toward it)

      // AUTO-TICK FROM APPLE HEALTH (optional): ticked by the Health shortcut once every number is reached
      "health": { "steps": 10000 },     // fields: steps, activeKcal, restingKcal, exerciseMin, restingHR

      // ROUTINE (daily-type habits only, optional): "morning" | "afternoon" | "evening" | "night"
      "part": "morning",

      // CALENDAR & REMINDERS (optional)
      "time": "07:00",           // own reminder/event time; for tasks, the reminder time
      "duration": 45,            // minutes, default 15
      "calendar": false,         // leave it out to show it in the calendar; false keeps it off
      "remind": false            // leave it out to get push reminders; false turns them off
    }
  ],
  "settings": {
    "timezone": "Asia/Kolkata",  // reminders are sent in this timezone
    "calendarKey": "…",          // secret part of the calendar URL; never change or publish it
    "taskNudges": ["morning", "afternoon", "evening"],  // open recurring tasks nudge at these routine times
    "taskTime": "09:00",         // time of recurring-task alerts in the calendar feed
    "routines": { "morning": { "time": "06:30", "remind": true } }  // also afternoon, evening, night
    // HOLIDAYS (optional): days that work like a Sunday (streaks, %, reminders skip them). false = taken back
    "holidays": { "2026-12-25": true },
    // STREAK RESTORES (optional): earn 1 a day by meeting ANY rule (every number in a rule must be reached,
    // from that day's Apple Health numbers in log.json); default = 15k steps or 5 km cycling. Fields:
    // steps, cyclingKm, distanceKm, activeKcal, exerciseMin. Add more rules when the user asks.
    "streakRestore": { "earn": [ { "name": "15k steps", "steps": 15000 }, { "name": "5 km cycling", "cyclingKm": 5 } ] }
  }
}
```

Recurring-task defaults (lead/grace days): week 1/1, 2weeks 2/2, month 3/3, quarter 7/7, half 10/10, year 14/14.
A task shows in the app's **Due** section from `due - lead` to `due + grace`, then closes automatically (missed if not ticked).
While it is open and not ticked, it sends a push nudge 3 times a day (morning, afternoon and evening routine times).

## Food & body weight (`data/food.json`, `data/weight.json`)

Food and weigh-ins have their own files next to `habits.json`. The app's **Food** tab shows them (today's meals, totals vs. targets,
a 14-day trend, a weight chart) and the hourly export turns them into the `food_entries`, `food_items`, `nutrition_daily` and `weight` tables.
A file that isn't there yet is created by the first entry. Older food and weight in `log.json` (`days[date].food`, `days[date].weight`)
are still shown and exported but are **read-only history: never add new food or weight to `log.json`.**

```jsonc
// food.json
{
  "version": 1,
  "targets": { "kcal": 2200, "protein": 160, "carbs": 230, "fat": 70, "proteinPerKg": 1.8 },   // set in Settings; don't change unless asked.
                                         // proteinPerKg (optional) overrides protein: goal = proteinPerKg × 7-day average weight
  "currency": "₹",                       // for item prices
  // targets.byDay (optional): different targets on a weekday, same weekly total, e.g.
  //   "byDay": { "sun": { "kcal": 2450, "carbs": 270, "fat": 75 } }   → Sunday uses these, other days the base numbers
  "cut": { "name": "100-day cut", "start": "2026-11-09", "days": 100, "startKg": 88.4 },   // optional diet phase: day counter + weekly table
  "days": { "2026-12-15": { "label": "Gym day", "note": "Leg day" } },   // optional per-day tag and note (Gym/Cardio/Rest/Work/Travel day, Event); "kcal": 2300 = the user's own total for a holiday (else it counts as 2,500)
  "meals": [ { "id": "m1", "name": "Daily staples", "staple": true, "items": [ … ] } ],   // saved meals / recipes, one tap to add
  "entries": [
    {
      "id": "2026-12-15T1310-k3f9",      // unique; the CLI makes it from date + time
      "date": "2026-12-15",              // when it was EATEN (Asia/Kolkata), not when it was logged
      "time": "13:10",                   // 24 h
      "meal": "lunch",                   // breakfast | lunch | snack | dinner (the CLI picks it from the time if left out)
      "source": "photo",                 // photo (the user sent a picture) | text (described in words) | app (typed in the app)
      "confidence": "medium",            // high: weighed or packet label · medium: clear photo/exact words · low: portion or oil guessed
      "note": "rice from plate size, ~2 tsp oil in the curry",   // what the estimate assumed
      "items": [                         // numbers are for the amount EATEN, not per 100 g and not per portion
        { "name": "Rice, cooked", "grams": 180, "kcal": 234, "protein": 4.9, "carbs": 51, "fat": 0.5 },
        { "name": "Chicken curry", "grams": 200, "portion": "1 katori", "kcal": 330, "protein": 28, "carbs": 9, "fat": 20, "price": 180 }   // price optional
      ]
    }
  ]
}
// weight.json: one entry per date (a second weigh-in the same day replaces the first)
{ "version": 1, "entries": [ { "date": "2026-12-15", "kg": 87.2, "time": "07:10", "source": "scale", "note": "after waking" } ] }
```

For `photo` and `text` entries every item needs `grams`, `kcal`, `protein`, `carbs` and `fat`, and the entry needs `confidence`.
The checks also refuse physically impossible items (protein + carbs + fat heavier than the food) and warn when kcal is far from
4·protein + 4·carbs + 9·fat.

**Adding an entry safely, every time:**
```bash
# from the habit-rings folder; the private repo is cloned in data/
git -C data pull --rebase
node scripts/log-entry.mjs food data/food.json '{"date":"2026-12-15","time":"13:10","source":"photo","confidence":"medium","note":"…","items":[…]}'
node scripts/log-entry.mjs weight data/weight.json '{"date":"2026-12-15","kg":87.2,"time":"07:10","source":"chat"}'
node scripts/log-entry.mjs day data/food.json '{"date":"2026-12-15","label":"Event","note":"Wedding, ate out"}'   # "" clears a field
node scripts/log-entry.mjs check data            # validates both files; exit code 1 = something is wrong
git -C data add food.json weight.json && git -C data commit -m "Food: 2026-12-15 lunch – rice, chicken curry (photo, medium)" && git -C data push
```
- **Use the CLI, not a hand edit.** It checks the entry with the same rules as the app (`food.js`), writes 2-space JSON and
  leaves the file untouched if anything is wrong. Pass `-` instead of the JSON to read it from stdin (handy for long entries).
- **Never hand-merge a conflict in these files.** If `git push` is rejected (the app or the Health shortcut committed meanwhile):
  `git -C data pull --rebase`. If that reports a conflict: `git -C data rebase --abort && git -C data reset --hard origin/main`, run the same
  `log-entry` command again (it re-reads the fresh file), commit and push. The CLI refuses an id that's already there, so re-running is safe.
- **Commit messages:** `Food: <date> <meal> – <items> (<source>, <confidence>)` and `Weight: <date> <kg> kg`,
  e.g. `Food: 2026-12-15 lunch – rice, chicken curry (photo, medium)`. The app writes the same format with `(app)`.
- **Never** delete or rewrite entries you didn't just add, unless the user asks. To fix your own mistake, remove that entry by `id` and add a corrected one.

**Logging food from a photo or description** (the user sends a picture of the plate or says "had 2 dosas and chutney"):
1. Identify each item and estimate its weight in grams (use the plate, katori ≈ 150 g, hand or spoon for scale). Use typical Indian home or restaurant values.
2. If a guess would move the total by more than ~100 kcal (portion size, oil/ghee, rice vs. extra rice, sugar in tea, fried vs. grilled, which curry), **ask 1–3 short questions first** with likely options, then log.
3. Write one entry per meal with all its items. Set `confidence` honestly and say in `note` what you assumed: a low-confidence entry is flagged in the app and the export, so it can be corrected.
4. Reply with each item's kcal and protein, the day's totals vs. `targets`, and what's left. The CLI prints the day totals, kcal left, protein to go and the cut day for you.
5. If the user mentions what kind of day it is or something unusual (binge, wedding, sick, travel), tag it with `log-entry day`: it shows in the weekly cut table and explains outliers.

The app also has a no-API-key path: "Add food → ✨ Estimate with AI" copies a prompt (`aiPrompt` in `food.js`) and opens Claude/ChatGPT/Gemini;
the user pastes the AI's JSON reply back and `parseAIReply` validates it with the same rules before saving.

**Weigh-ins** ("87.2 this morning"): `log-entry weight` with `"source": "chat"` (or `"scale"`, `"trainerize"`). The Apple Health shortcut adds
`"source": "apple-health"` only on days that don't have a weigh-in yet.

**Stats questions** ("how many calories did I average this week?", "how's my weight trending?"): `nutrition_daily`, `nutrition_weekly`,
`food_items` (filter `confidence = 'low'` to see shaky estimates; `price`), `weight` (with `avg_7d`), `weight_weekly`,
`cut_weekly` (week, mean weight, loss — negative = gained, avg kcal/protein, spend, notes). `nutrition_daily` also has `cut_day`, `label`, `note`,
`kcal_remaining`, `protein_met` and `spend`. Days with nothing logged are
missing from `nutrition_daily`, not zero: say how many days an average covers.

## Daily log: workout, work, Apple Health (`data/log.json`)

The app's **Log** tab writes this file; agents may add workouts and work to it too (pull first, then commit and push inside `data`).
Food and weight **no longer go here** (see above); the old `goals`, `foods`, `food` and `weight` fields stay as history.

```jsonc
{
  "goals": { "kcal": 1800, "protein": 120 },          // OLD daily targets: still used when food.json has no target for that macro
  "workTypes": ["Office", "WFH", "Travel", "Leave", "Weekend"],
  "foods": [                                            // saved foods for one-tap adding in the app (values per portion). The app keeps this list.
    { "id": "idli", "name": "Idli", "kcal": 40, "protein": 2, "unit": "1 piece", "est": true }
  ],
  "days": {
    "2026-12-09": {
      "workout": [ { "name": "Bench press", "sets": [ { "reps": 10, "kg": 40 } ] } ],
      "work":    { "type": "Office", "hours": 8.5, "focus": 4, "notes": "…" },                     // focus 1–5
      "health":  { "steps": 10234, "activeKcal": 620, "restingKcal": 1850, "exerciseMin": 48, "restingHR": 61, "updated": "23:30" },
                 // written by the "Habit Rings Health" iPhone Shortcut + Scriptable (health-sync.js); don't edit by hand
      "food": [ … ], "weight": 72.4                     // OLD: read-only history, don't add new ones
    }
  }
}
```

**Trainerize without a browser:** the app's Log tab has "📸 Import from Trainerize screenshot" (copy a prompt, the user's AI app reads the screenshot, paste the JSON back; `parseWorkoutReply` in `food.js` validates it and writes `workout` + `session`). If the user sends you a Trainerize screenshot directly, write the same shape to `days[<date>]` in `log.json`.

**Trainerize sync** (user says "sync Trainerize"): the coach's app is the source of truth for workouts and weigh-ins. The user stays signed in in the side browser (never type their password). Read completed workouts from the dashboard (open the "Completed" workout: exercises with sets as reps × kg) and weigh-ins from Progress → Biometrics → Body Weight. Write them to `days[<date>].workout` plus `"session": {"name", "source": "trainerize", "start", "minutes", "rpe"}`, and weigh-ins to `data/weight.json` with `scripts/log-entry.mjs weight` and `"source": "trainerize"` (commit `Weight: <date> <kg> kg`). Replace a day's workout only if it came from Trainerize or is empty.

## Rules

0. **Never** put tokens, API keys, `settings.calendarKey` / `calendarUrl` or push keys in a commit message, log, issue or
   the public repo. Commit to the data repo only what the user asked for; never rewrite or force-push its history.

1. **Adding a habit:** create a new unique `id` and set `start` to today's date, so past days keep their percentage.
2. **Removing a habit:** never delete it. Set `"end"` to yesterday's date. Deleting it would rewrite the user's consistency history.
3. **Changing a habit:** keep its `id`. Changes to how or when it counts — `days`, `everyDays`, `anchor`, `monthDays`,
   `perWeek`, `perMonth`, `every`, `due`, `lead`, `grace`, `bonus`, `points`, `category`, `food`, `start`, `end` — must
   go through the script, so past days keep the old rules (streaks, %, goals and food totals don't change after the fact):
   ```bash
   node scripts/edit-habit.mjs data/habits.json <id> '{"days": ["tue","thu"], "everyDays": null}'   # null removes a field
   node scripts/edit-habit.mjs data/habits.json <id> '{"perWeek": 4}' --from 2026-12-21               # default: today
   ```
   Renames, icons, `part`, `time`, `remind` and `calendar` can be edited directly. Keep `history` as it is.
4. **New category:** unique `id`, a `name`, one emoji `icon` and a hex `color`. Pick an unused color from
   `#ff375f #30d158 #bf5af2 #0a84ff #ff9f0a #ffd60a #64d2ff #5e5ce6 #ff6482 #ac8e68`.
5. Small daily ticks (water, vitamins) are best kept off the calendar with `"calendar": false`, so the calendar isn't cluttered.
6. Keep the file valid JSON. Check it with the commands at the top of this guide.
7. Daily habits should get a `part` (morning/afternoon/evening/night) when the user mentions a time of day.
8. If the user's wording is vague ("add gym"), pick sensible defaults and tell them what you picked.

## Examples of requests
- "📷 (photo) lunch" / "had 2 chapati, dal and curd" → estimate grams and macros, ask if unsure, `scripts/log-entry.mjs food data/food.json …`, commit `Food: …`, reply with totals vs. targets.
- "weighed 87.2 today" → `scripts/log-entry.mjs weight data/weight.json '{"date":"<today>","kg":87.2,"source":"chat"}'`, commit `Weight: <today> 87.2 kg`.
- "how many calories did I average this week?" → query `data/reports/habit-rings.db` (`nutrition_daily`, `nutrition_weekly`, `food_items`; `weight`, `weight_weekly`; workouts in `workout_sets`/`exercise_best`; `work_log`).

- "Add creatine every day under supplements" → `"days": "daily"`, `"calendar": false`.
- "Gym 3 times a week, any day" → `"perWeek": 3`.
- "Pay rent on the 5th every month at 9am" → `"monthDays": [5], "time": "09:00"`.
- "Stop tracking journal" → set `end` on `journal` to yesterday.
- "Service the car every 3 months, next one 15 Jan" → `"every": "quarter", "due": "2027-01-15"`.
- "Take magnesium at night" → `"days": "daily", "part": "night"`.
- "Reading is nice to have, gives bonus points" → `"bonus": true` on a daily habit (no rings, no misses, ⭐ per tick).
- "Zinc on alternate days in the morning" → `"everyDays": 2, "anchor": "<first day to take it>", "part": "morning"`. Use this for habits (daily %), not `every`, which is for recurring tasks with reminder windows.
