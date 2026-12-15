# Habit Rings: guide for AI agents (Claude, Codex, Grok, any other)

The user asks you in plain words to add, change or remove habits and categories.
You do it by editing **`habits.json` in the PRIVATE repo `naveendas96/habit-rings-data`** and nothing else.
This public repo (`habit-rings`) only holds the app code; it has no copy of the user's habits.

```bash
# from this repo's folder (data/ is gitignored here)
[ -d data ] || gh repo clone naveendas96/habit-rings-data data
git -C data pull
# … edit data/habits.json …
HABITS="$PWD/data/habits.json" node scripts/test-core.mjs && node scripts/build-ics.mjs data/habits.json /tmp/test.ics
git -C data commit -am "Habits: <what changed>" && git -C data push
```

The app picks up the change on its next refresh. The calendar feed rebuilds every hour (or run
`gh workflow run deploy.yml -R naveendas96/habit-rings` to update it now). Food, reference foods and body weight live in `food-log.json`, `foods.json` and `weight.json` (section below). Ticks live in `checks.json` and one-day snoozes in `snoozes.json` (`{"YYYY-MM-DD": {"habit-id": "evening"}}`) in the same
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
      "done": ["2026-10-15"],    //   due dates already completed (the app writes this; keep it)

      // NICE TO HAVE (optional, daily-type habits): never counts as missed and stays out of the rings/daily %;
      // each tick earns brownie points shown as ⭐ on Today, Stats, widgets and the export ("bonus" table).
      "bonus": true,
      "points": 1,               //   optional, points per tick (default 1)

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
  }
}
```

Recurring-task defaults (lead/grace days): week 1/1, 2weeks 2/2, month 3/3, quarter 7/7, half 10/10, year 14/14.
A task shows in the app's **Due** section from `due - lead` to `due + grace`, then closes automatically (missed if not ticked).
While it is open and not ticked, it sends a push nudge 3 times a day (morning, afternoon and evening routine times).

## Food & body weight (`data/food-log.json`, `data/foods.json`, `data/weight.json`)

These files live in the private data repo, next to `habits.json` (paths below are relative to it; from this repo they are under `data/`).

The user sends a photo of a plate, a photo of a nutrition label, or words ("had 2 chapati and dal at 1"),
or says "weighed 86.4 this morning". You look up the nutrition, append an entry, commit and push. The app's
**Log → Food & weight** view shows the meals, the day's totals against the targets, a 14-day trend and the weight chart.

### Looking up nutrition: in this order, stop at the first that fits
1. **`foods.json` first.** Search `name` and `aliases`, case-insensitive (`node -e` or `grep -i`). If the food is
   there, `value = per100g × grams / 100` for each of kcal, protein, carbs, fat, set the item's `food` to its id and
   `source` to its `source.db`. Don't look it up again: this keeps repeat meals consistent from day to day.
2. **A trusted database**, then save the result to `foods.json` (below) so step 1 finds it next time:
   - **Indian foods: IFCT 2017** (Indian Food Composition Tables, National Institute of Nutrition, Hyderabad).
     Cite the food's code in the tables. IFCT is mostly raw ingredients: for a cooked dish (dal, sabzi, curry) build it
     from the recipe's ingredients with IFCT values and say so in `note`, or use step 3.
   - **Everything else, and raw ingredients: USDA FoodData Central** (prefer *Foundation* or *SR Legacy* records over
     *Branded*). API: `https://api.nal.usda.gov/fdc/v1/foods/search?query=<food>&api_key=DEMO_KEY`; energy is nutrient
     1008 (kcal), protein 1003, fat 1004, carbohydrate 1005, all per 100 g. Cite the `fdcId`.
   - **Packaged items: the label in the photo** wins (it is the exact product; read "per 100 g", not "per serving").
     No label? **Open Food Facts** by barcode: `https://world.openfoodfacts.org/api/v2/product/<barcode>.json` →
     `nutriments["energy-kcal_100g"]`, `proteins_100g`, `carbohydrates_100g`, `fat_100g`. Cite the barcode.
3. **Web search**, last: the brand's or restaurant's own nutrition page first. `source.db` = `"web: <site>"`,
   confidence at most medium.
If your session can't reach a site (sandboxed network), say so and use the next step; never present a remembered
value as a looked-up one. Use `"estimate"` as the source when nothing was looked up, and `low` confidence.

**Raw vs cooked is the biggest error source.** 100 g raw rice ≈ 300 g cooked; 100 g raw dal ≈ 250 g cooked; raw
chicken loses about a quarter of its weight. Match the reference's state to what was eaten, or convert and say so in `note`.
**Hidden fat is the second:** 1 tsp oil or ghee ≈ 5 g ≈ 45 kcal; restaurant curries often carry 2–4 tsp per serving.

### Logging a meal
1. Identify each item and its grams. Photo: use the plate, katori (≈150 ml), spoon or hand for scale. Words: typical
   portions (chapati ≈ 40 g, katori dal ≈ 150 g, cup cooked rice ≈ 160 g, one egg ≈ 50 g).
2. If one guess would move the meal by more than ~100 kcal (portion, oil or ghee, fried vs grilled, sugar in tea,
   how much rice), **ask 1–3 short questions first**, with likely options. Then log.
3. Append **one entry per meal** to `food-log.json → entries` (never edit or reorder other entries):
   date and time when it was eaten (Asia/Kolkata), `meal`, `method` (`photo` / `label` / `text`), and `confidence`.
4. Run `node scripts/check-data.mjs`, commit, push (below).
5. Reply: each item's grams, kcal and protein; the day's totals against `targets` (kcal, protein, carbs, fat); what is left.

**Confidence** starts with `high`, `medium` or `low`, then a few words on why:
- `high`: label or weighed food, values from a database or `foods.json`.
- `medium`: database values, portion estimated from words or a clear photo.
- `low`: mixed dish from a photo, unknown oil or recipe, or an estimate without a database.

### `food-log.json`
```jsonc
{
  "version": 1,
  "targets": { "kcal": 2200, "protein": 160, "carbs": 220, "fat": 70 },   // daily; the user sets them in the app's Settings. null = no target
  "entries": [
    {
      "id": "2026-12-15-1310-lunch",          // unique: date-HHMM-meal, add -2 if taken
      "date": "2026-12-15", "time": "13:10",   // when it was eaten, Asia/Kolkata
      "meal": "lunch",                          // breakfast | lunch | snack | dinner
      "method": "photo",                        // photo | label | text (app = typed in the app)
      "confidence": "medium: portion from photo, ghee in dal unknown",
      "by": "claude",                           // who logged it
      "note": "dal built from IFCT raw toor dal ×0.4 + 1 tsp ghee",   // optional
      "items": [                                // values for the grams eaten, not per 100 g
        { "name": "Chapati", "food": "chapati-whole-wheat", "grams": 80, "kcal": 240, "protein": 7.6, "carbs": 41.6, "fat": 4.4, "source": "IFCT 2017" },
        { "name": "Toor dal", "grams": 150, "kcal": 165, "protein": 9.1, "carbs": 22.5, "fat": 4.6, "source": "IFCT 2017" }
      ]
    }
  ]
}
```
Round kcal to whole numbers and grams of protein, carbs and fat to one decimal. `food` (the `foods.json` id) is
optional. To fix an entry, edit only that entry; to remove one, delete only that entry. Entries typed in the app may lack
`grams`, `carbs` or `fat`; leave them.

### `foods.json`: reference values per 100 g, reused for repeat meals
```jsonc
{
  "version": 1,
  "foods": [
    {
      "id": "chapati-whole-wheat",              // kebab-case, never change it once used
      "name": "Chapati (whole wheat)",
      "aliases": ["roti", "phulka"],
      "per100g": { "kcal": 300, "protein": 9.5, "carbs": 52, "fat": 5.5, "fiber": 9 },   // fiber optional
      "portions": [ { "label": "1 medium", "g": 40 } ],   // optional, typical servings
      "source": { "db": "IFCT 2017", "code": "<IFCT code>", "url": "…" },   // db: IFCT 2017 | USDA FDC | Open Food Facts | label | web: <site> | estimate
      "added": "2026-12-15", "by": "claude",
      "note": "cooked, without ghee"           // say raw or cooked
    }
  ]
}
```
(The numbers above show the format; look up real ones.) Save only values you looked up, with their source.
Don't overwrite a food with a different source's numbers; add a second one (e.g. `-usda`) and say so.

### `weight.json`
```jsonc
{ "version": 1, "entries": [ { "date": "2026-12-15", "kg": 86.4, "time": "07:05", "source": "claude" } ] }
```
One entry per date, in kg with one decimal (convert pounds: lb × 0.4536). If the date already has one, replace it only
when the user says the new number is right. `source`: `claude`, `app`, `apple-health`, `trainerize`.
The app's chart shows each weigh-in and a smoothed trend (water swings the scale ±1 kg day to day).

### Saving safely
```bash
[ -d data ] || gh repo clone naveendas96/habit-rings-data data
git -C data pull --rebase               # always first: the app and the Apple Health job commit too
# … append the entry to data/food-log.json (and any new foods to data/foods.json) …
node data/scripts/check-data.mjs        # must print ok; check warnings (kcal far from 4·P + 4·C + 9·F means a wrong portion or per-serving value)
git -C data add food-log.json foods.json weight.json
git -C data commit -m "Food: lunch 2026-12-15, chapati 80 g + toor dal 150 g (405 kcal)"
git -C data push || { git -C data pull --rebase && node data/scripts/check-data.mjs && git -C data push; }
```
If the rebase stops on a conflict: `git -C data rebase --abort && git -C data reset --hard origin/main`, then make your edit again
on the fresh files. Never commit conflict markers or hand-merge JSON.

Commit messages, one change per commit:
- `Food: <meal> <date>, <items with grams> (<kcal> kcal)`
- `Food: fix <item> in <meal> <date> (<what changed>)` · `Food: remove <item> from <meal> <date>`
- `Foods: add <name> (<db> <code>)`
- `Weight: <kg> kg on <date>`
- `Food targets: <what changed>` (only when the user asks)

## Workouts, work, Apple Health (`data/log.json`)

The app's **Log → Training & work** view writes this file; agents may add to it too (pull first, then commit and push).

```jsonc
{
  "workTypes": ["Office", "WFH", "Travel", "Leave", "Weekend"],
  "days": {
    "2026-12-09": {
      "workout": [ { "name": "Bench press", "sets": [ { "reps": 10, "kg": 40 } ] } ],
      "work":    { "type": "Office", "hours": 8.5, "focus": 4, "notes": "…" },                     // focus 1–5
      "health":  { "steps": 10234, "activeKcal": 620, "restingKcal": 1850, "exerciseMin": 48, "restingHR": 61, "updated": "23:30" }
                 // written by the "Habit Rings Health" iPhone Shortcut; don't edit by hand
    }
  }
}
```
Older days also hold `food`, `weight`, and top-level `goals` / `foods`: the app still shows them, read-only. Don't add new ones there.

**Trainerize sync** (user says "sync Trainerize"): the coach's app is the source of truth for workouts and weigh-ins. The user stays signed in in the side browser (never type their password). Read completed workouts from the dashboard (open the "Completed" workout: exercises with sets as reps × kg) and weigh-ins from Progress → Biometrics → Body Weight. Write workouts to `log.json → days[<date>].workout` plus `"session": {"name", "source": "trainerize", "start", "minutes", "rpe"}`, and weigh-ins to `weight.json` with `"source": "trainerize"` (replacing that date's entry). Replace a day's workout only if it came from Trainerize or is empty.

## Rules

1. **Adding a habit:** create a new unique `id` and set `start` to today's date, so past days keep their percentage.
2. **Removing a habit:** never delete it. Set `"end"` to yesterday's date. Deleting it would rewrite the user's consistency history.
3. **Changing a habit:** keep its `id`. To change how it repeats, remove the old repeat field and add the new one.
4. **New category:** unique `id`, a `name`, one emoji `icon` and a hex `color`. Pick an unused color from
   `#ff375f #30d158 #bf5af2 #0a84ff #ff9f0a #ffd60a #64d2ff #5e5ce6 #ff6482 #ac8e68`.
5. Small daily ticks (water, vitamins) are best kept off the calendar with `"calendar": false`, so the calendar isn't cluttered.
6. Keep the file valid JSON. Check it with the commands at the top of this guide.
7. Daily habits should get a `part` (morning/afternoon/evening/night) when the user mentions a time of day.
8. If the user's wording is vague ("add gym"), pick sensible defaults and tell them what you picked.

## Examples of requests
- "📷 (photo) lunch" / "had 2 chapati, dal and curd" → `data/foods.json`, then IFCT/USDA, ask if unsure, append one entry to `data/food-log.json`, reply with totals vs. targets.
- "📷 (label photo) protein bar, ate half" → read per 100 g off the label, add to `data/foods.json` (`db: "label"`), log grams eaten with `method: "label"`, `high` confidence.
- "86.4 this morning" → `data/weight.json` entry for today, `source: "claude"`; reply with the change since the last weigh-in.
- "how many calories did I average this week?" → query `data/reports/habit-rings.db` (`nutrition_daily` with carbs, fat and targets, `nutrition_weekly`, `meal_daily`, items in `food_log`, meals in `food_entries`, reference `foods`; `weight` with `trend_kg`, `weight_weekly`; workouts in `workout_sets`/`exercise_best`; `work_log`).

- "Add creatine every day under supplements" → `"days": "daily"`, `"calendar": false`.
- "Gym 3 times a week, any day" → `"perWeek": 3`.
- "Pay rent on the 5th every month at 9am" → `"monthDays": [5], "time": "09:00"`.
- "Stop tracking journal" → set `end` on `journal` to yesterday.
- "Service the car every 3 months, next one 15 Jan" → `"every": "quarter", "due": "2027-01-15"`.
- "Take magnesium at night" → `"days": "daily", "part": "night"`.
- "Reading is nice to have, gives bonus points" → `"bonus": true` on a daily habit (no rings, no misses, ⭐ per tick).
- "Zinc on alternate days in the morning" → `"everyDays": 2, "anchor": "<first day to take it>", "part": "morning"`. Use this for habits (daily %), not `every`, which is for recurring tasks with reminder windows.
