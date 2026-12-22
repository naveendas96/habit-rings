// Builds an iCalendar feed from habits.json. Apple Calendar, Google Calendar and Outlook can all subscribe to it.
// Usage: node scripts/build-ics.mjs [habits.json] [calendar.ics]
//        import { buildICS } from './build-ics.mjs'  → {text, count}
// Privacy: the output path of the private feed contains the secret calendar key, and this repo's Actions logs are
// public, so nothing here ever prints a path, a URL or an event: only the event count.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kind, isGoal, isCycle, partOf, onInterval, routines, CYCLES, leadOf, graceOf, DAYS, addDays, keyOf } from '../core.js';

export function buildICS(data, TODAY = keyOf(new Date())){
const cats = Object.fromEntries((data.categories || []).map(c => [c.id, c]));
const BY = { mon: 'MO', tue: 'TU', wed: 'WE', thu: 'TH', fri: 'FR', sat: 'SA', sun: 'SU' };

const d8 = k => k.replace(/-/g, '');
const esc = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const label = h => `${h.icon ? h.icon + ' ' : ''}${h.name}`;
const live = h => h.name && (!h.end || h.end >= TODAY);
function fold(line) {                       // RFC 5545: max 75 octets per line
  const parts = []; let buf = '', bytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch), limit = parts.length ? 74 : 75;
    if (bytes + b > limit) { parts.push(buf); buf = ''; bytes = 0; }
    buf += ch; bytes += b;
  }
  parts.push(buf);
  return parts.join('\r\n ');
}
function matches(h, k) {                     // first occurrence must match the rule
  const d = new Date(k + 'T12:00:00'), t = kind(h);
  if (t === 'days') return h.days.includes(DAYS[d.getDay()]);
  if (t === 'interval') return onInterval(h, k);
  if (t === 'monthDates') {
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    return h.monthDays.some(x => x === d.getDate() || (x === -1 && d.getDate() === last));
  }
  if (t === 'weekly') return d.getDay() === 1;
  if (t === 'monthlyGoal') return d.getDate() === 1;
  return true;
}
const alarm = (trigger, text) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(text)}`, `TRIGGER:${trigger}`, 'END:VALARM'];
// all-day alarms are relative to midnight: "-PT15H" = 09:00 the day before
const allDayAt = (daysBefore, hhmm) => {
  const [hh, mm] = hhmm.split(':').map(Number);
  const mins = daysBefore * 1440 - (hh * 60 + mm);
  return mins > 0 ? `-PT${mins}M` : `PT${-mins}M`;
};

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
const lines = [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Habit Rings//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
  'X-WR-CALNAME:Habit Rings', 'X-WR-CALDESC:Habits, routines and recurring tasks from Habit Rings',
  'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'
];
const event = (uid, fields) => { lines.push('BEGIN:VEVENT', `UID:${uid}@habit-rings`, `DTSTAMP:${stamp}`, ...fields, 'END:VEVENT'); count++; };
let count = 0;
const settings = data.settings || {};
const habits = (data.habits || []).filter(live);

/* 1. Routine events: one daily event per routine that has habits */
for (const r of routines(settings)) {
  if (!r.time || r.calendar === false) continue;
  const hs = habits.filter(h => !isGoal(h) && !isCycle(h) && !h.time && partOf(h) === r.id && h.calendar !== false);
  if (!hs.length) continue;
  // if every habit in it is weekday-limited, only repeat on those weekdays
  const weekdaysOnly = hs.every(h => kind(h) === 'days');
  const union = weekdaysOnly ? [...new Set(hs.flatMap(h => h.days))] : null;
  let start = hs.map(h => h.start || TODAY).sort()[0];
  if (union) for (let i = 0; i < 7 && !matches({days: union}, start); i++) start = addDays(start, 1);
  event(`routine-${r.id}`, [
    `SUMMARY:${esc(`${r.icon} ${r.name} routine`)}`,
    `DESCRIPTION:${esc(hs.map(h => `• ${label(h)}${kind(h) !== 'daily' ? ' (some days)' : ''}`).join('\n'))}`,
    `DTSTART:${d8(start)}T${r.time.replace(':', '')}00`, 'DURATION:PT30M',
    union ? 'RRULE:FREQ=WEEKLY;BYDAY=' + union.map(x => BY[x]).join(',') : 'RRULE:FREQ=DAILY',
    ...(r.remind === false ? [] : alarm('-PT0M', `${r.icon} ${r.name} routine`))
  ]);
}

/* 2. Recurring tasks: event on the due date, alert when the window opens and on the due day */
for (const h of habits.filter(isCycle)) {
  if (h.calendar === false || !h.due) continue;
  const c = CYCLES[h.every], t = h.time || settings.taskTime || '09:00';
  const rule = c.days ? `FREQ=WEEKLY;INTERVAL=${c.days / 7}` : c.months === 12 ? 'FREQ=YEARLY' : `FREQ=MONTHLY;INTERVAL=${c.months}`;
  const cat = cats[h.category];
  event(`task-${h.id}`, [
    `SUMMARY:${esc(`📌 ${label(h)} (${c.short})`)}`,
    `DESCRIPTION:${esc(`${c.name} task${cat ? ' · ' + cat.name : ''}. Appears ${leadOf(h)} day(s) early in Habit Rings and stays open ${graceOf(h)} day(s) after the due date.`)}`,
    `DTSTART;VALUE=DATE:${d8(h.due)}`, `DTEND;VALUE=DATE:${d8(addDays(h.due, 1))}`, 'TRANSP:TRANSPARENT',
    `RRULE:${rule}${h.end ? ';UNTIL=' + d8(h.end) : ''}`,
    ...(h.remind === false ? [] : [
      ...(leadOf(h) ? alarm(allDayAt(leadOf(h), t), `Coming up: ${label(h)}`) : []),
      ...alarm(allDayAt(0, t), `Due today: ${label(h)}`)
    ])
  ]);
}

/* 3. Timed habits, untimed habits not in a routine, and weekly/monthly goals */
for (const h of habits) {
  if (h.calendar === false || isCycle(h)) continue;
  const t = kind(h), goal = isGoal(h), timed = !goal && /^\d{2}:\d{2}$/.test(h.time || '');
  if (!goal && !timed && partOf(h) !== 'anytime') continue;       // covered by its routine event
  let start = h.start || TODAY;
  if (t === 'weekly') { const wd = (new Date(start + 'T12:00:00').getDay() + 6) % 7; start = addDays(start, -wd); }
  if (t === 'monthlyGoal') start = start.slice(0, 8) + '01';
  for (let i = 0; i < 62 && !matches(h, start); i++) start = addDays(start, 1);
  let rule = t === 'daily' ? 'FREQ=DAILY'
    : t === 'interval' ? `FREQ=DAILY;INTERVAL=${h.everyDays}`
    : t === 'days' ? 'FREQ=WEEKLY;BYDAY=' + h.days.map(x => BY[x]).filter(Boolean).join(',')
    : t === 'monthDates' ? 'FREQ=MONTHLY;BYMONTHDAY=' + h.monthDays.join(',')
    : t === 'weekly' ? 'FREQ=WEEKLY;BYDAY=MO' : 'FREQ=MONTHLY;BYMONTHDAY=1';
  if (h.end) rule += ';UNTIL=' + d8(h.end) + (timed ? 'T235959' : '');
  const summary = t === 'weekly' ? `🎯 ${label(h)} · ${h.perWeek}× this week` : t === 'monthlyGoal' ? `🎯 ${label(h)} · ${h.perMonth}× this month` : label(h);
  const cat = cats[h.category];
  event(h.id, [
    `SUMMARY:${esc(summary)}`,
    ...(cat ? [`CATEGORIES:${esc(cat.name)}`, `DESCRIPTION:${esc(`${cat.icon || ''} ${cat.name} · tick it in Habit Rings`.trim())}`] : []),
    ...(timed ? [`DTSTART:${d8(start)}T${h.time.replace(':', '')}00`, `DURATION:PT${Math.max(1, Number(h.duration) || 15)}M`]
              : [`DTSTART;VALUE=DATE:${d8(start)}`, `DTEND;VALUE=DATE:${d8(addDays(start, 1))}`, 'TRANSP:TRANSPARENT']),
    `RRULE:${rule}`,
    ...(timed && h.remind !== false ? alarm('-PT0M', label(h)) : [])
  ]);
}

lines.push('END:VCALENDAR');
return {text: lines.map(fold).join('\r\n') + '\r\n', count};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , src = 'habits.json', out = 'calendar.ics'] = process.argv;
  if (!out.endsWith('.ics') || out.includes('..')) { console.error('build-ics: the output must be a .ics path inside this folder'); process.exit(2); }
  const {text, count} = buildICS(JSON.parse(fs.readFileSync(src, 'utf8')));
  fs.mkdirSync(path.dirname(out), {recursive: true});
  fs.writeFileSync(out, text);
  console.log(`calendar: ${count} recurring events written`);   // never the path: it can hold the secret key
}
