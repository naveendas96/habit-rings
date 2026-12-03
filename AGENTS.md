# Habit Rings: guide for AI agents (Claude, Codex, Grok, any other)

The user asks you in plain words to add, change or remove habits and categories.
You do it by editing **`habits.json`** and nothing else. The app reads that file on every launch.
Check-ins (the ticks) live inside the app, never in this file.

## Schema

```jsonc
{
  "version": 1,
  "categories": [
    { "id": "health", "name": "Health & Fitness", "icon": "💪", "color": "#ff375f" }
  ],
  "habits": [
    {
      "id": "water-3l",            // unique, kebab-case, NEVER change it once created
      "name": "Drink 3L water",
      "icon": "💧",                // optional, one emoji
      "category": "health",        // must match a category id
      "days": "daily",             // "daily" or a list: ["mon","tue","wed","thu","fri","sat","sun"]
      "start": "2026-12-01",       // YYYY-MM-DD, first day it counts
      "end": "2027-01-31"          // optional, last day it counts
    }
  ]
}
```

## Rules

1. **Adding a habit:** create a new unique `id` and set `start` to today's date, so past days keep their percentage.
2. **Removing a habit:** never delete it. Set `"end"` to yesterday's date. Deleting it would rewrite the user's consistency history.
3. **Changing a habit:** edit `name`, `icon`, `days` or `category`, but keep its `id`.
4. **New category:** add it to `categories` with a unique `id`, a `name`, one emoji `icon` and a hex `color`.
   Colors already in use: `#ff375f #30d158 #bf5af2 #0a84ff #ff9f0a`. Free ones: `#ffd60a #64d2ff #5e5ce6 #ff6482 #ac8e68`.
5. Keep the file valid JSON (no comments, no trailing commas). After editing, check it with
   `python3 -m json.tool habits.json > /dev/null`.
6. If the user's wording is vague ("add gym"), pick sensible defaults (category, days) and tell them what you picked.

## Examples of requests

- "Add creatine every day under supplements" → new habit, `category: "supplements"`, `days: "daily"`.
- "Gym only Tue/Thu/Sat now" → change `days` of the existing workout habit.
- "Stop tracking journal" → set `end` on `journal` to yesterday.
- "New category Finance, add 'log expenses' daily" → add category + habit.
