// P1-04 schedule history: editing a habit's rules never rewrites past days. Synthetic habits only.
// Run: node scripts/test-history.mjs
import assert from 'node:assert/strict';
import * as C from '../core.js';
import * as F from '../food.js';

const CHANGE = '2026-12-15';                     // a Tuesday: edits saved this day apply from this day on
const mon = '2026-12-07', tue = '2026-12-08', wed = '2026-12-09', fri = '2026-12-11';
const nextTue = '2026-12-15', nextWed = '2026-12-16', nextThu = '2026-12-17';

// 1. days Mon/Wed/Fri → Tue/Thu: last week keeps Mon/Wed/Fri, this week uses Tue/Thu
{ const old = {id: 'gym', name: 'Gym', category: 'health', days: ['mon', 'wed', 'fri']};
  const h = C.withHistory(old, {...old, days: ['tue', 'thu']}, CHANGE);
  assert.deepEqual(h.history, [{until: '2026-12-14', ...Object.fromEntries(C.VERSIONED.map(f => [f, old[f] ?? null]))}]);
  assert.equal(C.scheduled(h, mon), true); assert.equal(C.scheduled(h, wed), true); assert.equal(C.scheduled(h, tue), false);
  assert.equal(C.scheduled(h, nextTue), true); assert.equal(C.scheduled(h, nextWed), false); assert.equal(C.scheduled(h, nextThu), true);
  // a streak over the change: 4 in a row; Thu/Sat under the old rules and Mon under the new are not misses
  const done = new Set([wed, fri, '2026-12-14', nextTue]);       // Wed, Fri, Mon (old rules), Tue (new rules)
  assert.equal(C.currentStreak(h, nextTue, k => done.has(k)), 4);
  // daySummary for a past day uses that day's rules
  assert.equal(C.daySummary({habits: [h], categories: []}, {}, mon).total, 1);
  assert.equal(C.daySummary({habits: [h], categories: []}, {}, nextWed).total, 0);
  console.log('ok 1 weekday change'); }

// 2. alternate days → every 3 days with a new anchor
{ const old = {id: 'run', name: 'Run', everyDays: 2, anchor: '2026-12-01'};
  const h = C.withHistory(old, {...old, everyDays: 3, anchor: CHANGE}, CHANGE);
  assert.equal(C.scheduled(h, '2026-12-03'), true, 'old: every 2 days from Dec 1');
  assert.equal(C.scheduled(h, '2026-12-04'), false);
  assert.equal(C.scheduled(h, '2026-12-18'), true, 'new: every 3 days from Dec 15');
  assert.equal(C.scheduled(h, '2026-12-17'), false);
  console.log('ok 2 interval change'); }

// 3. weekly goal 3× → 4×: earlier weeks are judged against 3
{ const old = {id: 'swim', name: 'Swim', perWeek: 3};
  const h = C.withHistory(old, {...old, perWeek: 4}, CHANGE);
  assert.equal(C.habitOn(h, wed).perWeek, 3); assert.equal(C.habitOn(h, nextWed).perWeek, 4);
  console.log('ok 3 goal change'); }

// 4. category move: past days stay in the old category (daySummary byCat)
{ const data = h => ({habits: [h], categories: [{id: 'health', name: 'Health'}, {id: 'mind', name: 'Mind'}]});
  const old = {id: 'read', name: 'Read', category: 'health'};
  const h = C.withHistory(old, {...old, category: 'mind'}, CHANGE);
  assert.equal(C.daySummary(data(h), {}, mon).byCat[0].id, 'health');
  assert.equal(C.daySummary(data(h), {}, nextWed).byCat[0].id, 'mind');
  console.log('ok 4 category change'); }

// 5. food per tick changed: past ticks keep the old amount; category food follows the old category
{ const old = {id: 'shake', name: 'Shake', food: {kcal: 130, protein: 23}};
  const h = C.withHistory(old, {...old, food: {kcal: 160, protein: 30}}, CHANGE);
  const e = F.habitFoodEntries({habits: [h]}, {[mon]: ['shake'], [nextWed]: ['shake']}, C.plannedOn, nextWed, C.habitOn);
  assert.deepEqual(e.map(x => x.items[0].kcal), [130, 160]);
  // food removed from today: earlier days still count it
  const h2 = C.withHistory(old, {...old, food: undefined}, CHANGE);
  assert.deepEqual(F.habitFoodEntries({habits: [h2]}, {[mon]: ['shake'], [nextWed]: ['shake']}, C.plannedOn, nextWed, C.habitOn).map(x => x.date), [mon]);
  console.log('ok 5 food change'); }

// 6. made nice-to-have: past days still count as scheduled (and missed when unticked); later days are bonus
{ const old = {id: 'stretch', name: 'Stretch'};
  const h = C.withHistory(old, {...old, bonus: true, points: 2}, CHANGE);
  assert.equal(C.scheduled(h, mon), true); assert.equal(C.bonusOn(h, mon), false);
  assert.equal(C.scheduled(h, nextWed), false); assert.equal(C.bonusOn(h, nextWed), true);
  assert.equal(C.bonusPoints(C.habitOn(h, nextWed)), 2);
  console.log('ok 6 bonus change'); }

// 7. habits without history behave as before; non-schedule edits add no history; edits on one day keep one entry;
//    a habit that starts later has no earlier rules to keep; reminders and cycles use the day's rules
{ const plain = {id: 'water', name: 'Water', days: ['mon']};
  assert.equal(C.habitOn(plain, mon), plain);
  const renamed = C.withHistory(plain, {...plain, name: 'Drink water'}, CHANGE);
  assert.equal(renamed.history, undefined);
  let h = C.withHistory(plain, {...plain, days: ['tue']}, CHANGE);
  h = C.withHistory(h, {...h, days: ['wed']}, CHANGE);
  assert.equal(h.history.length, 1); assert.deepEqual(h.history[0].days, ['mon']);
  assert.equal(C.scheduled(h, mon), true); assert.equal(C.scheduled(h, nextWed), true);
  const later = C.withHistory({...plain, start: '2026-12-20'}, {...plain, start: '2026-12-20', days: ['fri']}, CHANGE);
  assert.equal(later.history, undefined);
  // end date moved earlier: the habit stops from then, history keeps the past
  const ended = C.withHistory(plain, {...plain, end: '2026-12-14'}, CHANGE);
  assert.equal(C.scheduled(ended, mon), true); assert.equal(C.scheduled(ended, '2026-12-21'), false);
  // cycles: monthly task moved to a new due date
  const task = {id: 'rent', name: 'Rent', every: 'month', due: '2026-11-05'};
  const t2 = C.withHistory(task, {...task, due: '2026-12-20'}, CHANGE);
  assert.equal(C.cycleAt(t2, '2026-12-05')?.due, '2026-12-05', 'old cycle on Dec 5');
  assert.equal(C.cycleAt(t2, '2026-12-20')?.due, '2026-12-20');
  // reminders for a day use that day's rules
  const s = {routines: {morning: {time: '07:00'}}};
  const rh = C.withHistory({...plain, part: 'morning'}, {...plain, part: 'morning', days: ['tue']}, CHANGE);
  assert.equal(C.remindersFor({settings: s, habits: [rh]}, '2026-12-14').length > 0, true, 'Mon Dec 14: old rules, a reminder');
  assert.equal(C.remindersFor({settings: s, habits: [rh]}, '2026-12-21').length, 0, 'Mon Dec 21: new rules, none');
  // history survives JSON round trips (habits.json)
  assert.deepEqual(JSON.parse(JSON.stringify(h)), h);
  console.log('ok 7 compatibility'); }

// the agent CLI writes the same history the app does
{ const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs');
  const { spawnSync } = await import('node:child_process');
  const { join } = await import('node:path'); const { tmpdir } = await import('node:os');
  const f = join(mkdtempSync(join(tmpdir(), 'hist-')), 'habits.json');
  writeFileSync(f, JSON.stringify({settings: {timezone: 'Asia/Kolkata'}, habits: [{id: 'gym', name: 'Gym', days: ['mon', 'wed', 'fri']}]}));
  const r = spawnSync(process.execPath, ['scripts/edit-habit.mjs', f, 'gym', '{"days": ["tue", "thu"]}', '--from', '2026-12-15'], {encoding: 'utf8'});
  assert.equal(r.status, 0, r.stderr);
  const h = JSON.parse(readFileSync(f, 'utf8')).habits[0];
  assert.deepEqual(h.days, ['tue', 'thu']); assert.deepEqual(h.history[0].days, ['mon', 'wed', 'fri']); assert.equal(h.history[0].until, '2026-12-14');
  assert.notEqual(spawnSync(process.execPath, ['scripts/edit-habit.mjs', f, 'nope', '{}'], {encoding: 'utf8'}).status, 0);
  console.log('ok agent CLI'); }
console.log('history tests passed');
