// Sends push reminders that fell due since the last run. Runs every 15 min in GitHub Actions.
// Env: VAPID_PRIVATE_KEY (secret). Optional: TEST=true sends one test notification. DRY_RUN=true prints only.
import fs from 'node:fs';
import webpush from 'web-push';
import { VAPID_PUBLIC_KEY, remindersFor, addDays, parseKey, scheduled } from '../core.js';
import { progressReport, habitFoodEntries } from '../food.js';

const STATE = '.reminder-state/last-run.json';
const data = JSON.parse(fs.readFileSync('habits.json', 'utf8'));
const snoozes = fs.existsSync('snoozes.json') ? JSON.parse(fs.readFileSync('snoozes.json', 'utf8') || '{}') : {};
const subs = fs.existsSync('push/subscriptions.json') ? JSON.parse(fs.readFileSync('push/subscriptions.json', 'utf8')) : [];
const tz = data.settings?.timezone || 'UTC';
const readOpt = f => { try { return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8') || 'null') : null; } catch { return null; } };
const checks = readOpt('checks.json') || {}, log = readOpt('log.json') || {}, food = readOpt('food.json'), weight = readOpt('weight.json');
const dry = process.env.DRY_RUN === 'true';

// "YYYY-MM-DDTHH:MM" in the user's timezone
function localStamp(ms){
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone: tz, year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', hourCycle:'h23'}).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

const now = Date.now();
let last = now - 15 * 60e3, state = {};
try { state = JSON.parse(fs.readFileSync(STATE, 'utf8')); last = state.last ?? last; } catch {}
last = Math.max(last, now - 3 * 3600e3);               // after a long gap, don't flood old reminders
const from = localStamp(last), to = localStamp(now);

let due = [];
if (process.env.TEST === 'true') {
  due.push({title: '✅ Habit Rings', body: 'Test notification: reminders are working.', tag: 'test-' + now});
} else {
  for (let k = from.slice(0, 10); k <= to.slice(0, 10); k = addDays(k, 1))
    for (const r of remindersFor(data, k, undefined, snoozes)) {
      const at = `${k}T${r.time}`;
      if (at > from && at <= to) due.push(r);
    }
  // progress check (food.js progressReport, same as the app and Excel): a plateau alert when one shows up
  // (again at most weekly while it lasts), and a short check-in every Monday. settings.progressAlerts: false turns both off.
  const at = data.settings?.progressTime || '09:00';
  if (data.settings?.progressAlerts !== false)
    for (let k = from.slice(0, 10); k <= to.slice(0, 10); k = addDays(k, 1)) {
      const t = `${k}T${at}`; if (!(t > from && t <= to)) continue;
      const P = progressReport({food, log, weight, extra: habitFoodEntries(data, checks, scheduled, k), today: k});
      const warn = P.tips.find(x => x.level === 'warn') || P.tips[0];
      if (P.trend.plateau && !(state.plateauAt && state.plateauAt > addDays(k, -7))) {
        due.push({title: '⚠️ Weight plateau', body: P.tips[0]?.text || 'Your 7-day average has not dropped in 2 weeks.', tag: 'plateau-' + k});
        state.plateauAt = k;
      }
      if (parseKey(k).getDay() === 1) {
        const w = P.week, tr = P.trend;
        const line = [tr.avg != null ? `${tr.avg} kg avg${tr.change14 != null ? ` (${tr.change14 > 0 ? '+' : ''}${tr.change14} in 14d)` : ''}` : null,
          `food ${w.logged}/7`, w.proteinGoal ? `protein ${w.proteinDays}/${w.logged}` : null, w.steps != null ? `${(w.steps / 1000).toFixed(1)}k steps` : null,
          `${w.workouts} workouts`].filter(Boolean).join(' · ');
        due.push({title: '📊 Weekly check-in', body: `${line}${warn ? `\n${warn.text}` : ''}`, tag: 'week-' + k});
      }
    }
}
console.log(`window ${from} → ${to} (${tz}): ${due.length} reminder(s), ${subs.length} device(s)`);
// no titles in the log: this repo (and its Actions logs) are public
if (process.env.VERBOSE === 'true') due.forEach(r => console.log(' •', r.title, '—', r.body));

if (!dry && due.length && subs.length) {
  if (!process.env.VAPID_PRIVATE_KEY) { console.error('VAPID_PRIVATE_KEY secret is missing'); process.exit(1); }
  webpush.setVapidDetails('https://naveendas96.github.io/habit-rings/', VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  for (const s of subs) for (const r of due) {
    try {
      await webpush.sendNotification({endpoint: s.endpoint, keys: s.keys},
        JSON.stringify({title: r.title, body: r.body, tag: r.tag}), {TTL: 6 * 3600, urgency: 'high'});
    } catch (e) {
      console.error(`  ✗ device: ${e.statusCode || ''} ${e.body || e.message}`);
      if (e.statusCode === 404 || e.statusCode === 410) console.error('    (subscription expired: re-enable notifications in the app)');
    }
  }
}
if (!dry && process.env.TEST !== 'true') {
  fs.mkdirSync('.reminder-state', {recursive: true});
  fs.writeFileSync(STATE, JSON.stringify({...state, last: now}));
}
