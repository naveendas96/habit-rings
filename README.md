# Habit Rings

A personal habit tracker, built phone-first. One day at a time, checkboxes grouped by category, and Apple-style rings that fill as you tick.

## Files
| File | What it is |
|---|---|
| `index.html` | The whole app: UI and logic, no build step |
| `habits.json` | Your habits and categories. **AI agents edit this file.** |
| `AGENTS.md` | Rules for Codex, Grok or any agent (Claude reads them through `CLAUDE.md`) |
| `manifest.json`, `icon.svg` | Let you "Add to Home Screen" so it opens like an app |

## Run it on your Mac
```bash
python3 -m http.server 8765
```
Then open http://localhost:8765

## Calendar
Every push runs `.github/workflows/deploy.yml`, which builds `calendar.ics` from `habits.json`
(`scripts/build-ics.mjs`) and deploys the site. Subscribe from the app's Settings → Calendar
(Apple / Google / Outlook). The calendar is one-way: you tick habits in the app, not in the calendar.

## Reminders (push notifications)
`.github/workflows/reminders.yml` runs every 15 minutes and sends notifications that fell due
(`scripts/send-reminders.mjs`). Devices register from Settings → Notifications and are stored in `push/subscriptions.json`.
The private key is the repo secret `VAPID_PRIVATE_KEY`; the public key is in `core.js`.
Send a test: `gh workflow run reminders.yml -f test=true`.

## Code layout
- `core.js`: scheduling logic (cycles, routines, reminders), shared by the app and the scripts. Tests: `npm test`.

## Where data lives
- **Habits** come from `habits.json` (plus any you add in the app).
- **Ticks** are saved on the device. Use Manage → Export backup.
- All storage goes through one `Store` object in `index.html`. Replacing it with a sync backend later won't touch the UI.

## Roadmap: one app for every device
1. **Now:** a web app (PWA). Host it and use Add to Home Screen on iPhone. Mac, Windows and Android browsers work too.
2. **Sync:** move `Store` to a small backend (e.g. Supabase) so ticks sync across devices and agents can update habits from anywhere.
3. **Native apps from the same code:** Capacitor for the iOS and Android App Store builds, Tauri for Mac and Windows desktop apps.
