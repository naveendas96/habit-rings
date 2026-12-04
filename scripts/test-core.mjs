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
assert.deepEqual(r4.map(r => r.time + ' ' + r.title), ['06:30 ☀️ Morning routine · 1', '09:00 📌 Coming up: Laundry', '21:30 🌙 Night routine · 1']);
assert.ok(!C.remindersFor(data, '2026-12-10').some(r => r.title.includes('Groceries')));   // already done → no nag
assert.ok(C.remindersFor(data, '2026-12-06').some(r => r.title.startsWith('⏳ Last day: Laundry')));

// real file parses and every habit has a valid kind
const real = JSON.parse(fs.readFileSync(new URL('../habits.json', import.meta.url)));
for (const h of real.habits) assert.ok(C.kind(h), h.id);
console.log('core tests passed ✓', `(${real.habits.length} habits in habits.json)`);
