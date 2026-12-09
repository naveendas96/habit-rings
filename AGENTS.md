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
`gh workflow run deploy.yml -R naveendas96/habit-rings` to update it now). Ticks live in `checks.json` and one-day snoozes in `snoozes.json` (`{"YYYY-MM-DD": {"habit-id": "evening"}}`) in the same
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

- "Add creatine every day under supplements" → `"days": "daily"`, `"calendar": false`.
- "Gym 3 times a week, any day" → `"perWeek": 3`.
- "Pay rent on the 5th every month at 9am" → `"monthDays": [5], "time": "09:00"`.
- "Stop tracking journal" → set `end` on `journal` to yesterday.
- "Service the car every 3 months, next one 15 Jan" → `"every": "quarter", "due": "2027-01-15"`.
- "Take magnesium at night" → `"days": "daily", "part": "night"`.
- "Reading is nice to have, gives bonus points" → `"bonus": true` on a daily habit (no rings, no misses, ⭐ per tick).
- "Zinc on alternate days in the morning" → `"everyDays": 2, "anchor": "<first day to take it>", "part": "morning"`. Use this for habits (daily %), not `every`, which is for recurring tasks with reminder windows.
