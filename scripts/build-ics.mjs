// Builds an iCalendar feed (calendar.ics) from habits.json.
// Usage: node scripts/build-ics.mjs [habits.json] [calendar.ics]
// Apple Calendar, Google Calendar and Outlook can all subscribe to the resulting URL.
import fs from 'node:fs';

const [, , src = 'habits.json', out = 'calendar.ics'] = process.argv;
const data = JSON.parse(fs.readFileSync(src, 'utf8'));
const cats = Object.fromEntries((data.categories || []).map(c => [c.id, c]));
const BY = { mon: 'MO', tue: 'TU', wed: 'WE', thu: 'TH', fri: 'FR', sat: 'SA', sun: 'SU' };
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const pad = n => String(n).padStart(2, '0');
const keyOf = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const parse = k => new Date(k + 'T00:00:00Z');
const addDays = (k, n) => { const d = parse(k); d.setUTCDate(d.getUTCDate() + n); return keyOf(d); };
const d8 = k => k.replace(/-/g, '');
const esc = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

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

function kind(h) {
  if (h.perWeek) return 'weekly';
  if (h.perMonth) return 'monthlyGoal';
  if (Array.isArray(h.monthDays) && h.monthDays.length) return 'monthDates';
  if (Array.isArray(h.days)) return 'days';
  return 'daily';
}
function matches(h, k) {                     // first occurrence must match the rule
  const d = parse(k), t = kind(h);
  if (t === 'days') return h.days.includes(DAYS[d.getUTCDay()]);
  if (t === 'monthDates') {
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    return h.monthDays.some(x => x === d.getUTCDate() || (x === -1 && d.getUTCDate() === last));
  }
  if (t === 'weekly') return d.getUTCDay() === 1;
  if (t === 'monthlyGoal') return d.getUTCDate() === 1;
  return true;
}

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
const lines = [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Habit Rings//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
  'X-WR-CALNAME:Habit Rings', 'X-WR-CALDESC:Habits and routines from Habit Rings',
  'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'
];
let count = 0;

for (const h of data.habits || []) {
  if (h.calendar === false || !h.name) continue;
  const t = kind(h), goal = t === 'weekly' || t === 'monthlyGoal';
  let start = h.start || keyOf(new Date());
  if (t === 'weekly') { const wd = (parse(start).getUTCDay() + 6) % 7; start = addDays(start, -wd); }
  if (t === 'monthlyGoal') start = start.slice(0, 8) + '01';
  for (let i = 0; i < 62 && !matches(h, start); i++) start = addDays(start, 1);
  if (h.end && start > h.end) continue;

  let rule;
  if (t === 'daily') rule = 'FREQ=DAILY';
  else if (t === 'days') rule = 'FREQ=WEEKLY;BYDAY=' + h.days.map(x => BY[x]).filter(Boolean).join(',');
  else if (t === 'monthDates') rule = 'FREQ=MONTHLY;BYMONTHDAY=' + h.monthDays.join(',');
  else if (t === 'weekly') rule = 'FREQ=WEEKLY;BYDAY=MO';
  else rule = 'FREQ=MONTHLY;BYMONTHDAY=1';

  const timed = !goal && /^\d{2}:\d{2}$/.test(h.time || '');
  if (h.end) rule += ';UNTIL=' + d8(h.end) + (timed ? 'T235959' : '');

  const cat = cats[h.category];
  const label = `${h.icon ? h.icon + ' ' : ''}${h.name}`;
  const summary = t === 'weekly' ? `🎯 ${label} · ${h.perWeek}× this week`
    : t === 'monthlyGoal' ? `🎯 ${label} · ${h.perMonth}× this month` : label;

  lines.push('BEGIN:VEVENT', `UID:${h.id}@habit-rings`, `DTSTAMP:${stamp}`, `SUMMARY:${esc(summary)}`);
  if (cat) lines.push(`CATEGORIES:${esc(cat.name)}`, `DESCRIPTION:${esc(`${cat.icon || ''} ${cat.name} · tick it in Habit Rings`.trim())}`);
  if (timed) {
    const hhmm = h.time.replace(':', '');
    lines.push(`DTSTART:${d8(start)}T${hhmm}00`, `DURATION:PT${Math.max(1, Number(h.duration) || 15)}M`);
  } else {
    lines.push(`DTSTART;VALUE=DATE:${d8(start)}`, `DTEND;VALUE=DATE:${d8(addDays(start, 1))}`, 'TRANSP:TRANSPARENT');
  }
  lines.push(`RRULE:${rule}`);
  if (timed) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(label)}`, 'TRIGGER:-PT0M', 'END:VALARM');
  lines.push('END:VEVENT');
  count++;
}
lines.push('END:VCALENDAR');
fs.writeFileSync(out, lines.map(fold).join('\r\n') + '\r\n');
console.log(`calendar.ics: ${count} recurring events written to ${out}`);
