# Changelog

Versions are MAJOR.MINOR.PATCH: PATCH = fixes only, MINOR = something new, MAJOR = saved data changes shape.
The version is shown at the bottom of Settings.

## 1.3.0 (2026-12-29)
### New
- Holidays count as 2,500 kcal eaten once the day is over, or as the logged food when that is more. Food shows a
  "Holiday calories" box on those days to type another number. Protein of an estimated day is left out of the averages.
- Stats → Calories by month: burned, eaten and the difference in kg, next to what the scale did. "Check every day" lists
  each day, and why a day is not counted (no watch data, no food logged…). Also in the Excel ("Calories by month").
- Food photos: all meals of a day can go to the AI in one message. The pasted reply is sorted into breakfast, lunch,
  snacks and dinner, with a warning when a meal already has food. "Copy first message" has the new instructions.

## 1.2.2 (2026-12-29)
### Fixed
- Food photo: Claude and ChatGPT open directly, without the share list. The photo is copied, ready to paste.
- Food photo: a chat can be saved for Claude, ChatGPT and Gemini, so every photo opens that same chat.

## 1.2.1 (2026-12-29)
### Fixed
- MyFitnessPal: the diary is read on every sync, even when Apple Health has no food. Before, the sync then stopped
  without reading it. Days missed since the last read are caught up, at most a week.
- ⟳ says so when the MyFitnessPal diary did not open, instead of "Nothing logged for today there".

## 1.2.0 (2026-12-28)
### New
- Holiday switch on Today: that day works like a Sunday. Streaks, the %, stats and reminders skip it; ticks still earn ⭐.
  Past and coming days can be marked too, and it can be taken back. The widget and the Excel (Daily sheet) show it.

## 1.1.1 (2026-12-28)
### Fixed
- Food photo: the Claude, ChatGPT, Gemini and Google buttons now send the photo. Before, they sent only the question.
- Food photo: the question is copied before the share list opens, and the steps stay on screen.

## 1.1.0 (2026-12-24)
### New
- ⟳ syncs Apple Health, the scale, MyFitnessPal and Trainerize, then lists what each one brought, or why not.
- Cardio completed in Trainerize shows in Log, the widget and the Excel export.
- The app shows its version in Settings.
### Fixed
- Today: in five layouts, open habits without a time, or left from an earlier routine, were hidden behind the current one.
- Trainerize: a completed workout replaces an untouched "Repeat" copy on that day.
- Food moved to another day in the food app no longer counts on the old day too.
- Pasting the AI question instead of its answer no longer saves a 0 kcal food.

## 1.0.0 (2026-12-22)
- Everything up to pull request 31: habits, food, weight, workouts, sync, backups, six layouts, the Bento widget.
