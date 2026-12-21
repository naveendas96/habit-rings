// Reminders: the real entry point in dry-run mode (never sends), and the planning rules. Synthetic data only.
// Run: node scripts/test-reminders.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planReminders, recordRun, localStamp } from './reminders-lib.mjs';

const TZ = 'Asia/Kolkata';
const at = (date, hm, tz = TZ) => {          // epoch ms of a local wall time in tz
  let t = Date.parse(`${date}T${hm}:00Z`);
  for (let i = 0; i < 3; i++) { const s = localStamp(t, tz); t += Date.parse(`${date}T${hm}:00Z`) - Date.parse(s + ':00Z'); }
  return t;
};
const habits = {settings: {timezone: TZ}, categories: [{id: 'h', name: 'Health', color: '#f00'}], habits: [
  {id: 'water', name: 'Water', category: 'h', part: 'morning', start: '2026-01-01'},
  {id: 'creatine', name: 'Creatine', category: 'h', part: 'morning', start: '2026-01-01', food: {kcal: 10}},
  {id: 'read', name: 'Read', category: 'h', part: 'night', time: '22:15', start: '2026-01-01'},
  {id: 'old', name: 'Old', category: 'h', part: 'morning', start: '2026-01-01', end: '2026-06-01'}]};

const RENT = {id: 'rent', name: 'Rent', category: 'h', every: 'month', due: '2026-12-15', start: '2026-01-01', done: ['2026-11-15']};
const tasks = {...habits, habits: [...habits.habits, RENT]};
// 1. the entry point runs end to end (the 09:00 progress path used to throw: plannedOn was not imported)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-rem-'));
fs.writeFileSync(path.join(tmp, 'habits.json'), JSON.stringify(tasks));
fs.writeFileSync(path.join(tmp, 'checks.json'), JSON.stringify({'2026-12-14': ['creatine']}));
const run = (now, extra = {}) => spawnSync(process.execPath, [path.resolve('scripts/send-reminders.mjs')],
  {cwd: tmp, encoding: 'utf8', env: {...process.env, DRY_RUN: 'true', NOW: String(now), VAPID_PRIVATE_KEY: '', ...extra}});
let r = run(at('2026-12-14', '09:05'));                 // Monday 09:05: progress check-in + morning tasks
assert.equal(r.status, 0, r.stderr); assert.doesNotMatch(r.stderr, /ReferenceError|TypeError/);
assert.match(r.stdout, /1 due/);                         // the weekly check-in (the 06:30 routine is before this window)
assert.ok(!fs.existsSync(path.join(tmp, '.reminder-state')), 'dry runs keep no state');
// missing optional files and no devices: still fine; a broken optional file is reported, not fatal
fs.writeFileSync(path.join(tmp, 'log.json'), '{oops');
r = run(at('2026-12-14', '06:40')); assert.equal(r.status, 1); assert.match(r.stderr, /log\.json is not valid JSON/); assert.match(r.stdout, /2 due/);  // routine + task nudge
fs.rmSync(path.join(tmp, 'log.json'));
assert.ok(!r.stdout.includes('Water'), 'no habit names in the public log');

// 2. planning rules
const plan = (hm, date, state = {}, data = habits, more = {}) => planReminders({data, state, now: at(date, hm), ...more});
const ids = p => p.due.map(x => x.tag);
let p = plan('06:35', '2026-12-16', {last: at('2026-12-16', '06:20')});
assert.deepEqual(ids(p), ['routine-morning-2026-12-16']);                  // routine reminder, stopped habit not in it
assert.match(p.due[0].title, /· 2$/);
p = plan('06:35', '2026-12-20', {last: at('2026-12-20', '06:20')});         // Sunday: rest day, no routine reminders
assert.deepEqual(ids(p), []);
p = plan('22:20', '2026-12-16', {last: at('2026-12-16', '22:10')});         // individually timed habit
assert.deepEqual(ids(p), ['habit-read-2026-12-16']);
p = plan('06:35', '2026-12-16', {last: at('2026-12-16', '06:20')}, habits, {snoozes: {'2026-12-16': {water: 'evening'}}});
assert.match(p.due[0].title, /· 1$/, 'a snoozed habit leaves the morning reminder');
const off = {...habits, settings: {...habits.settings, routines: {morning: {remind: false}}}};
assert.deepEqual(ids(plan('06:35', '2026-12-16', {last: at('2026-12-16', '06:20')}, off)), []);
// recurring task: open in its window and not done → nudged; done → quiet
p = plan('13:05', '2026-12-14', {last: at('2026-12-14', '12:50')}, tasks);
assert.deepEqual(ids(p), ['tasks-2026-12-14']);
const paid = {...tasks, habits: tasks.habits.map(h => h.id === 'rent' ? {...h, done: ['2026-12-15']} : h)};
assert.deepEqual(ids(plan('13:05', '2026-12-14', {last: at('2026-12-14', '12:50')}, paid)), []);
// midnight: a window across two days covers both
p = plan('00:10', '2026-12-17', {last: at('2026-12-16', '22:00')});
assert.deepEqual(ids(p), ['habit-read-2026-12-16']);
// a 6-hour scheduler delay: reminders more than 3 h late are listed as late, not sent; the recent ones still go
p = plan('13:05', '2026-12-16', {last: at('2026-12-16', '07:05')}, tasks);
assert.deepEqual(ids(p), ['tasks-2026-12-16']);                           // the 13:00 nudge, on time, sent once
p = plan('13:05', '2026-12-16', {last: at('2026-12-16', '05:00')}, tasks);
assert.ok(p.late.some(x => x.tag === 'routine-morning-2026-12-16'), 'the 06:30 routine reminder is 6.5 h late: not sent');
// at most 24 h back, even after a week without runs: no flood
p = plan('13:05', '2026-12-16', {last: at('2026-12-09', '13:00')}, tasks);
assert.ok(p.due.length <= 2 && p.from.startsWith('2026-12-15'));
// already sent (a re-run after a crash): not again
p = plan('06:35', '2026-12-16', {last: at('2026-12-16', '06:20'), sent: {'routine-morning-2026-12-16@2026-12-16T06:30': 1}});
assert.deepEqual(ids(p), []);
// time zones and daylight saving: New York on the day clocks go back still plans its 06:30 routine once
const ny = {...habits, settings: {timezone: 'America/New_York'}};
// (US clocks change on Sundays, which are rest days: quiet, no crash; Monday's 06:30 is still 06:30 local)
p = plan('06:35', '2026-11-01', {}, ny, {now: at('2026-11-01', '06:35', 'America/New_York'), state: {last: at('2026-11-01', '00:30', 'America/New_York')}});
assert.deepEqual(ids(p), []);
p = plan('06:35', '2026-11-02', {}, ny, {now: at('2026-11-02', '06:35', 'America/New_York'), state: {last: at('2026-11-02', '06:20', 'America/New_York')}});
assert.deepEqual(ids(p), ['routine-morning-2026-11-02']);
// a progress calculation that throws skips only itself
const bad = planReminders({data: habits, food: {entries: 'not a list'}, weight: 42, state: {last: at('2026-12-14', '06:20')}, now: at('2026-12-14', '09:05')});
assert.ok(Array.isArray(bad.due));

// 3. after sending: accepted ones are remembered, temporary failures stay unsent and are retried
const due = plan('06:35', '2026-12-16', {last: at('2026-12-16', '06:20')}).due;
let st = recordRun({last: at('2026-12-16', '06:20')}, {due, results: [{id: due[0].id, ok: false, retry: true}], now: at('2026-12-16', '06:35')});
assert.deepEqual(st.retrying, [due[0].id]); assert.equal(st.last, at('2026-12-16', '06:20'));
assert.deepEqual(ids(plan('06:50', '2026-12-16', st)), ['routine-morning-2026-12-16'], 'retried on the next run');
st = recordRun(st, {due, results: [{id: due[0].id, ok: true}], now: at('2026-12-16', '06:50')});
assert.deepEqual(ids(plan('07:05', '2026-12-16', st)), [], 'not sent twice');
// no devices at all: still marked handled (nothing to retry)
st = recordRun({}, {due, results: [], now: at('2026-12-16', '06:35')});
assert.ok(st.sent[due[0].id]);
fs.rmSync(tmp, {recursive: true});
console.log('reminder tests passed');
