# UI parity report: six layouts

Branch `feat/ui-layouts`, compared with commit `0a03620`. All screenshots and tests use synthetic data. Not deployed.

**Result: no existing action was removed.** Every element id, `data-*` action and handler in the previous `index.html` is
still there, and `core.js`, `food.js`, `sync.js`, `chat.js`, `sw.js`, the widget, the Scriptable scripts and the shortcuts are unchanged.

## Pictures
- [Today before (Classic)](ui/today-before-classic.jpg) and [Today after, 6 layouts × light/dark](ui/today-after.jpg)
- [Food, Log, Habits](ui/food-log-habits.jpg), [Stats, Settings](ui/stats-settings.jpg), [the 12 palettes, half of them compact](ui/palettes.jpg)

## Feature parity
"Test" names what a browser test exercises. **All 7** = that test passes in Classic and in all six layouts.
**Shared, no test** = the same markup and handler as before, only restyled; no browser test operates it, before or now.

| Current action | Where it is in the new layouts | Shared handler | Test | Result |
|---|---|---|---|---|
| Six tabs, + , ✨, sync | Same places, new icons; 🎨 opens Appearance | `go`, `#addBtn`, `#chatBtn`, `#syncBtn` | tabs and sync | All 7 |
| Pick a day, future lock | Same strip | `.day` | future days; selected day survives a layout change | All 7 |
| Calendar picker, swipe, keyboard day change, day rollover | Same | existing listeners | none | Shared, no test |
| Tick / untick | Checkbox in every row; Journey also has Mark as done | `tickRow` → `Store.toggle` | tick, rapid double tap, keyboard, slow sync | All 7 |
| Undo a tick | New: Undo in the message. Rows still untick | same as above | undo in each layout | 6 layouts |
| Habit options, edit | ⋯ on every row | `data-more`, `data-edit` | add/edit/stop/resume | All 7 |
| Snooze, move back | ⋯; Journey also has a clock button | `openMore` | snooze and undo | All 7 |
| Tasks due and overdue | "Due" is always on top, whatever filter is chosen | `Store.toggleCycle` | recurring task; open task visible | All 7 |
| Weekly, monthly, nice-to-have | Folds under the routines, with counts | same | goals and bonus | All 7 |
| Routines, Night, Anytime | Menu (Bento, Pulse), timeline (Zen), Later (Journey), tabs + More (Aura), filters (Mono) | view only | every habit is on the page exactly once | 6 layouts |
| Finished habits | Completed drawer, folded routine, or Done filter | view only | same | 6 layouts |
| Rings and totals per category | On the page, or one tap away (`#ringSheet`) | `renderRings` | Mono sheet, six categories fit | 6 layouts |
| Streak, restore, earn, spend, undo | ⋯ → Restore; ledger in Stats | `openMore`, `Restores` | earn/spend/undo | All 7 |
| Rest day, past, future | Same rules | `todayModel` | rest, past and future day drawn | 6 layouts |
| Food: add, remove, totals, targets | Food tab, + | `Food.change` | add/remove, targets | All 7 |
| Photo/text estimate, ChatGPT/Google hand-off, API key | Add-food sheet | existing | 6 hand-off tests | All 7 |
| Habit food, MyFitnessPal once | Food tab | `food.js` | no double counting | All 7 |
| Saved meals, staples, repeat, correction, price, day tags, note | Food tab | existing | none | Shared, no test |
| Weight, body fat | Food tab | `Weight.change` | record/remove/invalid; body fat kept | All 7 |
| Cut weeks, 14-day trend, weekday targets | Food, Stats | `food.js` | rules in `npm test`, drawing in the audit | All 7 |
| Workout sets, work, focus | Log tab | `Log.change` | add/remove, hours, focus | All 7 |
| Copy last session, screenshot import, cycling | Log tab | existing | none | Shared, no test |
| Apple Health, Trainerize values | Log tab | existing | fields survive edits | All 7 |
| Categories, repeat rules, times, reminders | Habit sheet | existing | days history; rules in `npm test` | All 7 |
| Heatmap, rates, ledger, progress, body charts | Stats tab ("Consistency" in Classic) | existing | drawing in the audit | All 7 |
| Sync setup, status, retry, Recovery | Settings → Data | `sync.js` | bad token, 500, stale read, two tabs, first sync, other repo | All 7 |
| Backup export and import | Settings → Data | existing | round trip, v1, invalid | All 7 |
| Notifications, widget code, calendar, Health setup, ring style, routine times | Settings groups | existing | drawing in the audit | Shared, no test |
| CLI, agents, chat tools, Excel/SQLite, widget, push, calendar files | Not touched | unchanged files | `npm test` | Pass |

## Checks run
| Check | Result |
|---|---|
| `npm run lint`, `npm test` (now with `test-appearance.mjs`) | Pass |
| Shared browser suite (Chromium and iPhone WebKit) in Classic and each layout | 81 passed, 1 skipped, in each of the 7; one intermittent failure, below |
| Layout tests: 6 layouts × light/dark × 6 tabs (contrast, 44 px targets, overflow, errors), 320/375/390/430 px, landscape, compact, look settings, ticking | 100 passed over the two browsers |
| Classic against the previous version, pixel by pixel (24 screens) | 20 identical; the 4 Settings screens sit 16 px lower. The new button and Appearance section were hidden for this |
| Deploy file list, served from `/habit-rings/` | All files present, no 404 |
| Time until the list shows (median of 7, slowed phone profile) | Before 400 ms; Classic 412, Bento 428, Journey 408 |
| Download on first open | Before 88 KB; Classic 116, Bento 152, Journey 217 |
| Content enlarged to 140% | The six layouts fit; Classic scrolls sideways on some tabs (not compared with the previous version) |

**Intermittent, not caused by this branch:** "two tabs tick while GitHub is down" fails about 1 time in 70 on iPhone WebKit,
at the same rate on the previous commit and on this one (70 runs each). Two tabs saving at almost the same moment can probably overwrite each
other's entry in the upload queue (`makeQueue` in `sync.js` reads, then writes, without a lock). Left alone here: it is a data
defect, not a presentation one.

## Problems found and fixed on the way
- In the six layouts a tick did nothing: the layout controls and the page itself both used `data-ui`. They now use `data-lay`.
- Muted text was below 4.5:1 on some surfaces. iPhone drew selects 24 px high. "Show numbers" was an 18 px target.
- The new 🎨 button pushed Classic's Stats header off a 320 px screen. It is hidden there; Settings still has Appearance.
- The Add-food rows overflowed at 320 px in the layouts.

## Differences you may notice
- Classic has the 🎨 button and an Appearance section at the top of Settings; the rest of Settings sits 16 px lower.
- The optional custom accent colour is not built. The brief made it optional.
- On Journey the text on the picture was checked by eye, not by the contrast test.

## Not verified: needs a real iPhone or a live service
Home Screen install and safe areas, the keyboard over open sheets, VoiceOver, iOS text size and overscroll, Apple Health and
Scriptable, the Home Screen widget, push notifications, live Claude, Trainerize, MyFitnessPal and GitHub.
Opening the app with no connection depends on the browser's own cache, as before: `sw.js` does not store pages.

## Going back
- One device: Settings → Appearance → **Go back to Classic** → Apply.
- Everyone: revert the commit. No data format changed, so nothing needs migrating; the unused `ht.ui.v1:*` record is ignored.

## Files
New: `appearance.js`, `layouts.js`, `themes.css`, `art/`, `fonts/`, `scripts/test-appearance.mjs`, `tests/e2e/looks.spec.mjs`, `docs/APPEARANCE.md`, `docs/ui/`.
Changed: `index.html`, `package.json`, `.github/workflows/deploy.yml` (copies the new files), `scripts/check-site.mjs`, `scripts/lint.mjs`, `scripts/serve.mjs`, the shared e2e helpers and tests, README and the specs.
