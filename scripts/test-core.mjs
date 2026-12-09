// Quick checks for the scheduling logic: node scripts/test-core.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../core.js';

const wk = {id:'w', name:'Laundry', every:'week', due:'2026-12-05'};
assert.equal(C.cycleAt(wk, '2026-12-03'), null);                         // before window
assert.equal(C.cycleAt(wk, '2026-12-04').due, '2026-12-05');            // opens 1 day early
assert.equal(C.cycleAt(wk, '2026-12-06').due, '2026-12-05');            // open 1 day late
assert.equal(C.cycleAt(wk, '2026-12-07'), null);                         // auto-closed
assert.equal(C.cycleAt(wk, '2026-12-11').due, '2026-12-12');            // next week's window

const bi = {id:'b', name:'Groceries', every:'2weeks', due:'2026-12-12'};
assert.equal(C.cycleAt(bi, '2026-12-10').open, '2026-12-10');
assert.equal(C.cycleAt(bi, '2026-12-14').close, '2026-12-14');
assert.equal(C.cycleAt(bi, '2026-12-15'), null);

const mo = {id:'m', name:'Card', every:'month', due:'2027-01-31'};
assert.equal(C.nthDue(mo, 1), '2027-02-28');                             // clamps to month end
assert.equal(C.nthDue(mo, 2), '2027-03-31');                             // no drift
const q = {id:'q', name:'Car', every:'quarter', due:'2027-01-15'};
assert.equal(C.cycleAt(q, '2027-01-08').due, '2027-01-15');              // 7 days early
assert.equal(C.cycleAt(q, '2027-01-23'), null);                          // closed after 7 days
assert.equal(C.nthDue(q, 1), '2027-04-15');
const y = {id:'y', name:'Checkup', every:'year', due:'2027-06-01'};
assert.equal(C.cycleAt(y, '2027-05-18').due, '2027-06-01');              // 14 days early
assert.equal(C.nthDue(y, 3), '2030-06-01');
assert.equal(C.nextCycle(wk, '2026-12-07').due, '2026-12-12');
assert.deepEqual(C.cyclesBetween(wk, '2026-12-01', '2026-12-20').map(c => c.due), ['2026-12-05','2026-12-12','2026-12-19']);

const data = {settings:{taskTime:'09:00'}, habits:[
  {id:'v', name:'Vitamin D', days:'daily', part:'morning'},
  {id:'mg', name:'Magnesium', days:'daily', part:'night'},
  wk, {...bi, done:['2026-12-12']}
]};
const r4 = C.remindersFor(data, '2026-12-04');
assert.deepEqual(r4.map(r => r.time + ' ' + r.title), ['06:30 ☀️ Morning routine · 1', '06:30 📌 Coming up: Laundry', '13:00 📌 Coming up: Laundry', '18:30 📌 Coming up: Laundry', '21:30 🌙 Night routine · 1']);
assert.equal(r4[1].body, 'weekly task · due tomorrow');
assert.equal(C.remindersFor(data, '2026-12-05').filter(r => r.tag.startsWith('tasks-')).length, 3);   // due day: 3 nudges
assert.ok(!C.remindersFor({...data, habits:[{...wk, done:['2026-12-05']}]}, '2026-12-05').some(r => r.tag.startsWith('tasks-')));   // ticked → silent
const two = C.remindersFor({...data, habits:[wk, {...bi, due:'2026-12-06'}]}, '2026-12-05').find(r => r.tag.startsWith('tasks-'));
assert.equal(two.title, '📌 2 tasks open');
assert.ok(C.remindersFor({...data, settings:{taskNudges:['night']}}, '2026-12-04').some(r => r.time === '21:30' && r.title.includes('Laundry')));
assert.ok(!C.remindersFor(data, '2026-12-10').some(r => r.title.includes('Groceries')));   // already done → no nag
assert.ok(C.remindersFor(data, '2026-12-06').some(r => r.title.startsWith('⏳ Last day: Laundry')));

// widget summary
const sdata = {categories:[{id:'s', name:'Supps', icon:'💊', color:'#30d158'}], settings:{}, habits:[
  {id:'v', name:'Vitamin D', category:'s', days:'daily', part:'morning'},
  {id:'mg', name:'Magnesium', category:'s', days:'daily', part:'night'},
  {id:'x', name:'Stretch', days:'daily'}, wk
]};
const sum = C.daySummary(sdata, {'2026-12-04': ['v']}, '2026-12-04', '10:00');
assert.equal(sum.total, 3); assert.equal(sum.done, 1);
assert.deepEqual(sum.byCat.map(c => `${c.id}:${c.done}/${c.total}`), ['s:1/2', 'other:0/1']);
assert.deepEqual(sum.parts.map(p => `${p.id}:${p.left}`), ['morning:0', 'night:1', 'anytime:1']);   // finished routines stay listed
assert.equal(sum.next.id, 'night');                                   // morning done → next is night
assert.equal(C.daySummary(sdata, {}, '2026-12-04', '10:00').next.id, 'morning');    // morning unfinished → stay on it
assert.equal(C.daySummary(sdata, {}, '2026-12-04', '05:00').next.id, 'morning');    // before any routine → first one
assert.equal(sum.due[0].id, 'w'); assert.equal(sum.due[0].inDays, 1);

// snooze: move a habit to a later routine for one day
const sz = {'2026-12-04': {v: 'evening'}};
assert.deepEqual(C.laterParts({part:'morning'}), ['afternoon', 'evening', 'night']);
assert.deepEqual(C.laterParts({}), []);
assert.equal(C.partOn(sdata.habits[0], '2026-12-04', sz), 'evening');
assert.equal(C.partOn(sdata.habits[0], '2026-12-05', sz), 'morning');                  // next day: back to normal
assert.deepEqual(C.daySummary(sdata, {}, '2026-12-04', '10:00', sz).parts.map(p => p.id), ['evening', 'night', 'anytime']);
const rz = C.remindersFor(data, '2026-12-04', undefined, {'2026-12-04': {v: 'evening'}});
assert.ok(!rz.some(r => r.title.startsWith('☀️')) && rz.some(r => r.time === '18:30' && r.body.includes('Vitamin D')));

// alternate days
const alt = {id:'z', name:'Zinc', everyDays:2, anchor:'2026-12-08'};
assert.equal(C.kind(alt), 'interval');
assert.deepEqual(['2026-12-06','2026-12-07','2026-12-08','2026-12-09','2026-12-10'].map(k => C.scheduled(alt, k)), [true, false, true, false, true]);
assert.equal(C.repeatLabel(alt), 'Alternate days');
assert.equal(C.repeatLabel({...alt, everyDays:3}), 'Every 3 days');

// real file parses and every habit has a valid kind
const real = JSON.parse(fs.readFileSync(new URL(process.env.HABITS ? 'file://' + process.env.HABITS : '../habits.sample.json', import.meta.url)));
for (const h of real.habits) assert.ok(C.kind(h), h.id);
console.log('core tests passed ✓', `(${real.habits.length} habits in ${process.env.HABITS || 'habits.sample.json'})`);

// nice-to-have (bonus) habits: never in the rings or reminders, earn points when ticked
{
  const d = {settings: {}, categories: [{id: 'mind', name: 'Mind', color: '#000'}], habits: [
    {id: 'a', name: 'A', category: 'mind', days: 'daily', start: '2026-12-01'},
    {id: 'r', name: 'Read', category: 'mind', days: 'daily', part: 'night', bonus: true, start: '2026-12-01'},
    {id: 'm', name: 'Meditate', category: 'mind', days: 'daily', bonus: true, points: 2, start: '2026-12-01'}]};
  assert.equal(C.scheduled(d.habits[1], '2026-12-09'), false);
  assert.equal(C.bonusOn(d.habits[1], '2026-12-09'), true);
  assert.equal(C.bonusOn(d.habits[1], '2026-11-30'), false);
  const s = C.daySummary(d, {'2026-12-09': ['r', 'm']}, '2026-12-09');
  assert.equal(s.total, 1); assert.equal(s.bonus.items.length, 2); assert.equal(s.bonus.points, 3);
  assert.ok(C.remindersFor(d, '2026-12-09').every(x => !/Read|Meditate/.test(x.body || '')));
  assert.match(C.repeatLabel(d.habits[1]), /^⭐ Bonus/);
  console.log('bonus habits ✓');
}
