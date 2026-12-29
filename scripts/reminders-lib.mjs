// Reminder planning, separate from sending so it can be tested without a network (scripts/test-reminders.mjs).
// GitHub Actions runs the sender every 15 minutes but may start late (minutes, sometimes hours) or skip runs.
// Rules (docs/SYNC_ARCHITECTURE.md → Reminders):
//   - each run covers (last successful run, now]; the first run ever, or after a lost state, covers 15 minutes
//   - the window looks back at most LOOKBACK (24 h); a reminder more than maxLateMin late (default 180) is not sent:
//     it is listed in `late` (a 9 am routine reminder at 3 pm is noise), the newest one per tag at most
//   - every reminder has a stable id (its tag); an id already in state.sent is never sent again (safe re-runs)
//   - a progress check that throws skips only itself, never the other reminders
import { remindersFor, addDays, parseKey, plannedOn, habitOn } from '../core.js';
import { progressReport, habitFoodEntries, holidayEntries } from '../food.js';

export const LOOKBACK_MS = 24 * 3600e3;
export const DEFAULT_MAX_LATE_MIN = 180;

// "YYYY-MM-DDTHH:MM" in time zone tz
export function localStamp(ms, tz){
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
// minutes from local stamp a to local stamp b (same time zone; DST shifts are ignored: at most an hour off)
const minutesBetween = (a, b) => Math.round((Date.parse(b + ':00Z') - Date.parse(a + ':00Z')) / 60e3);

export function planReminders({data, snoozes = {}, checks = {}, log = {}, food = null, weight = null, state = {}, now = Date.now(), test = false}){
  const tz = data.settings?.timezone || 'UTC';
  const maxLate = Number(data.settings?.reminderMaxLateMin) > 0 ? Number(data.settings.reminderMaxLateMin) : DEFAULT_MAX_LATE_MIN;
  const last = Math.max(Number.isFinite(state.last) ? state.last : now - 15 * 60e3, now - LOOKBACK_MS);
  const from = localStamp(last, tz), to = localStamp(now, tz);
  const sent = {...(state.sent || {})}, next = {...state};
  const errors = [], candidates = [];
  if (test) return {from, to, tz, due: [{id: 'test-' + now, title: '✅ Habit Rings', body: 'Test notification: reminders are working.', tag: 'test-' + now}], late: [], errors, state: next};

  for (let k = from.slice(0, 10); k <= to.slice(0, 10); k = addDays(k, 1)) {
    let list = [];
    try { list = remindersFor(data, k, undefined, snoozes); } catch (e) { errors.push(`reminders ${k}: ${e.message}`); }
    for (const r of list) { const at = `${k}T${r.time}`; if (at > from && at <= to) candidates.push({...r, at}); }
  }
  // progress: a plateau alert (at most weekly while it lasts) and a Monday check-in. settings.progressAlerts: false = off
  const pAt = data.settings?.progressTime || '09:00';
  if (data.settings?.progressAlerts !== false)
    for (let k = from.slice(0, 10); k <= to.slice(0, 10); k = addDays(k, 1)) {
      const at = `${k}T${pAt}`; if (!(at > from && at <= to)) continue;
      try {
        const ticked = habitFoodEntries(data, checks, plannedOn, k, habitOn);
        const P = progressReport({food, log, weight, extra: [...ticked, ...holidayEntries(food, log, ticked, data.settings?.holidays, k)], today: k});
        const warn = P.tips.find(x => x.level === 'warn') || P.tips[0];
        if (P.trend.plateau && !(next.plateauAt && next.plateauAt > addDays(k, -7))) {
          candidates.push({at, title: '⚠️ Weight plateau', body: P.tips[0]?.text || 'Your 7-day average has not dropped in 2 weeks.', tag: 'plateau-' + k});
          next.plateauAt = k;
        }
        if (parseKey(k).getDay() === 1) {
          const w = P.week, tr = P.trend;
          const line = [tr.avg != null ? `${tr.avg} kg avg${tr.change14 != null ? ` (${tr.change14 > 0 ? '+' : ''}${tr.change14} in 14d)` : ''}` : null,
            `food ${w.logged}/7`, w.proteinGoal ? `protein ${w.proteinDays}/${w.logged}` : null, w.steps != null ? `${(w.steps / 1000).toFixed(1)}k steps` : null,
            `${w.workouts} workouts`].filter(Boolean).join(' · ');
          candidates.push({at, title: '📊 Weekly check-in', body: `${line}${warn ? `\n${warn.text}` : ''}`, tag: 'week-' + k});
        }
      } catch (e) { errors.push(`progress ${k}: ${e.message}`); }
    }
  // one notification per id; ids sent before are skipped; too-late ones are reported, not sent
  const byId = new Map();
  for (const c of candidates) { const id = `${c.tag}@${c.at}`; if (!sent[id]) byId.set(id, {...c, id}); }
  const due = [], late = [];
  for (const c of byId.values()) (minutesBetween(c.at, to) > maxLate ? late : due).push(c);
  // a recurring tag (tasks-<day>) fires several times a day: when several are due at once, send the newest only
  const newest = new Map();
  for (const c of due.sort((a, b) => a.at.localeCompare(b.at))) newest.set(c.tag, c);
  const send = [...newest.values()], superseded = due.filter(c => !send.includes(c));
  return {from, to, tz, due: send, late: [...late, ...superseded], errors, state: next, maxLate};
}

// After sending: remember what went out (ids sent to at least one device, or to none because there are none),
// keep ids for 3 days, move the window. A run where every device failed temporarily keeps the window where it was
// for those ids: they stay unsent and are retried next run (until they are maxLate late).
export function recordRun(state, {due, results, now}){
  const sent = {...(state.sent || {})};
  const failedIds = new Set(results.filter(r => r.retry).map(r => r.id));
  const okIds = new Set(results.filter(r => r.ok).map(r => r.id));
  for (const r of due) if (okIds.has(r.id) || !failedIds.has(r.id)) sent[r.id] = now;
  for (const [id, t] of Object.entries(sent)) if (now - t > 3 * 864e5) delete sent[id];
  const retry = due.filter(r => failedIds.has(r.id) && !okIds.has(r.id));
  // keep the window open back to the oldest reminder still to retry
  return {...state, sent, last: retry.length ? Math.min(now, state.last ?? now) : now, lastOk: now,
    retrying: retry.map(r => r.id)};
}
