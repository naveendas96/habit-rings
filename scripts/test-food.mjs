// Checks for food.js, the agent CLI and the export's food/weight tables: node scripts/test-food.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import * as F from '../food.js';

const ok = e => assert.deepEqual(F.checkFoodEntry(e).errors, [], JSON.stringify(e));
const bad = (e, re) => assert.ok(F.checkFoodEntry(e).errors.some(x => re.test(x)), `expected ${re} for ${JSON.stringify(e)}`);
const lunch = {id: '2026-12-15T1310-ab12', date: '2026-12-15', time: '13:10', meal: 'lunch', source: 'photo', confidence: 'medium',
  note: 'rice portion from plate size',
  items: [{name: 'Rice, cooked', grams: 180, kcal: 234, protein: 4.9, carbs: 51, fat: 0.5},
          {name: 'Dal', grams: 150, kcal: 165, protein: 9, carbs: 22, fat: 4.5}]};
ok(lunch);
ok({id: 'app-1', date: '2026-12-15', time: '08:00', meal: 'breakfast', source: 'app', items: [{name: 'Idli', kcal: 40, protein: 2}]}); // app: carbs/fat optional
bad({...lunch, date: '2026-02-30'}, /date/);                       // impossible date
bad({...lunch, time: '25:00'}, /time/);
bad({...lunch, meal: 'brunch'}, /meal/);
bad({...lunch, source: 'guess'}, /source/);
bad({...lunch, confidence: undefined}, /confidence/);             // estimates must say how sure they are
bad({...lunch, items: []}, /items/);
bad({...lunch, items: [{...lunch.items[0], grams: undefined}]}, /grams/);   // estimates need grams
bad({...lunch, items: [{...lunch.items[0], carbs: undefined}]}, /carbs/);
bad({...lunch, items: [{...lunch.items[0], kcal: -5}]}, /kcal/);
bad({...lunch, items: [{name: 'Paneer', grams: 50, kcal: 300, protein: 40, carbs: 10, fat: 20}]}, /more than its weight/);   // 70 g macros in 50 g food
assert.ok(F.checkFoodEntry({...lunch, items: [{name: 'Mystery', grams: 100, kcal: 900, protein: 5, carbs: 5, fat: 5}]}).warnings.some(w => /macros give/.test(w)));
assert.deepEqual(F.checkFoodEntry(lunch).warnings, []);           // 4·4.9+4·51+9·0.5 = 228 ≈ 234: no warning

assert.equal(F.mealAt('07:30'), 'breakfast'); assert.equal(F.mealAt('13:00'), 'lunch');
assert.equal(F.mealAt('17:15'), 'snack'); assert.equal(F.mealAt('21:00'), 'dinner');

// totals: 234+165 kcal, 4.9+9 protein, 51+22 carbs, 0.5+4.5 fat
const t = F.entryTotals(lunch);
assert.equal(t.kcal, 399); assert.equal(F.r1(t.protein), 13.9); assert.equal(t.carbs, 73); assert.equal(t.fat, 5); assert.equal(t.grams, 330);

// adding: validated, sorted by date+time, same id twice is a no-op
let food = F.addFoodEntry(null, lunch);
const bfast = {...lunch, id: 'b-1', time: '08:05', meal: 'breakfast', items: [{name: 'Egg', grams: 50, kcal: 72, protein: 6.3, carbs: 0.4, fat: 4.8}]};
F.addFoodEntry(food, bfast); F.addFoodEntry(food, bfast);
assert.deepEqual(food.entries.map(e => e.id), ['b-1', lunch.id]);
assert.throws(() => F.addFoodEntry(food, {...lunch, id: 'x-1', meal: 'brunch'}), /meal/);

// legacy log.json food (per portion × qty) and goals are read underneath the new file
const log = {goals: {kcal: 2200, protein: 160}, days: {
  '2026-12-10': {food: [{name: 'Idli', kcal: 40, protein: 2, qty: 3, unit: '1 piece'}], weight: 87.5},
  '2026-12-15': {weight: 99, weightSource: 'trainerize'}}};
const all = F.allFoodEntries(food, log);
assert.equal(all.length, 3);
assert.equal(all[0].legacy, true); assert.equal(all[0].items[0].kcal, 120); assert.equal(all[0].items[0].portion, '3 × 1 piece');
const days = F.dailyTotals(all);
assert.equal(days['2026-12-10'].kcal, 120); assert.equal(days['2026-12-15'].kcal, 471);
assert.equal(days['2026-12-11'], undefined);                     // not logged = missing, not 0
assert.equal(days['2026-12-10'].partial, true);                  // legacy rows have no carbs/fat
assert.deepEqual(F.targetsOf(null, log), {kcal: 2200, protein: 160});
assert.deepEqual(F.targetsOf({targets: {kcal: 2000, carbs: 200}}, log), {kcal: 2000, protein: 160, carbs: 200});

// weight: one per date, weight.json wins over log.json
let w = F.setWeightEntry(null, {date: '2026-12-15', kg: 87.2});
F.setWeightEntry(w, {date: '2026-12-15', kg: 87.0, source: 'scale'});
assert.equal(w.entries.length, 1); assert.equal(w.entries[0].kg, 87.0);
assert.throws(() => F.setWeightEntry(w, {date: '2026-12-16', kg: 8.7}), /kg/);  // 8.7 is a typo for 87
const series = F.weightSeries(w, log);
assert.deepEqual(series.map(p => [p.date, p.kg]), [['2026-12-10', 87.5], ['2026-12-15', 87.0]]);
// moving average over a 7-calendar-day window: 3rd point averages days 1,4,7 but not one 8 days earlier
const ma = F.withMovingAvg([{date: '2026-12-01', kg: 90}, {date: '2026-12-02', kg: 88}, {date: '2026-12-05', kg: 89}, {date: '2026-12-08', kg: 86}]);
assert.equal(ma[2].avg, 89); assert.equal(ma[3].avg, 87.67); assert.equal(ma[3].n, 3);

assert.equal(F.checkFoodFile({entries: [lunch, lunch]}).errors.some(x => /twice/.test(x)), true);
assert.equal(F.checkWeightFile({entries: [{date: '2026-12-01', kg: 80}, {date: '2026-12-01', kg: 81}]}).errors.length, 1);

/* ---------- CLI, end to end in a temp folder ---------- */
const root = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-food-'));
fs.writeFileSync(path.join(tmp, 'log.json'), JSON.stringify(log));
const cli = (...a) => spawnSync('node', [path.join(root, 'scripts/log-entry.mjs'), ...a], {encoding: 'utf8'});
let r = cli('food', path.join(tmp, 'food.json'), JSON.stringify({...lunch, id: undefined, meal: undefined}));
assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /lunch/); assert.match(r.stdout, /399\/2200 kcal/);
const saved = JSON.parse(fs.readFileSync(path.join(tmp, 'food.json'), 'utf8'));
assert.equal(saved.entries.length, 1); assert.match(saved.entries[0].id, /^2026-12-15T1310-/);
assert.ok(fs.readFileSync(path.join(tmp, 'food.json'), 'utf8').startsWith('{\n  "version"'));   // 2-space JSON
r = cli('food', path.join(tmp, 'food.json'), JSON.stringify({...lunch, items: [{name: 'x', kcal: 1}]}));
assert.equal(r.status, 1); assert.match(r.stderr, /not saved/);
assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'food.json'), 'utf8')).entries.length, 1);  // rejected = file untouched
r = cli('food', path.join(tmp, 'food.json'), '{not json'); assert.equal(r.status, 1);
r = cli('weight', path.join(tmp, 'weight.json'), '{"date":"2026-12-15","kg":87.24}');
assert.equal(r.status, 0, r.stderr); assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'weight.json'), 'utf8')).entries[0].kg, 87.2);
r = cli('check', tmp); assert.equal(r.status, 0, r.stderr + r.stdout);
fs.writeFileSync(path.join(tmp, 'weight.json'), '{"entries":[{"date":"2026-12-15","kg":870}]}');
r = cli('check', tmp); assert.equal(r.status, 1);

/* ---------- export: food and weight tables ---------- */
fs.writeFileSync(path.join(tmp, 'weight.json'), JSON.stringify({version: 1, entries: [{date: '2026-12-14', kg: 88}, {date: '2026-12-15', kg: 87}]}));
const fj = JSON.parse(fs.readFileSync(path.join(tmp, 'food.json'), 'utf8'));
fj.targets = {kcal: 2000, protein: 150, carbs: 220, fat: 60};
fj.entries.push({id: 'broken-1', date: '2026-12-15', time: '20:00', meal: 'dinner', source: 'text', items: []});   // invalid: skipped, not fatal
fs.writeFileSync(path.join(tmp, 'food.json'), JSON.stringify(fj));
fs.writeFileSync(path.join(tmp, 'habits.json'), JSON.stringify({categories: [], habits: [], settings: {timezone: 'Asia/Kolkata'}}));
fs.writeFileSync(path.join(tmp, 'checks.json'), '{}');
const out = execFileSync('node', ['--no-warnings', path.join(root, 'scripts/export.mjs'), path.join(tmp, 'habits.json'), path.join(tmp, 'checks.json'), path.join(tmp, 'out')],
  {encoding: 'utf8', env: {...process.env, TODAY: '2026-12-15'}});
assert.match(out, /1 invalid skipped/);
const db = new DatabaseSync(path.join(tmp, 'out/habit-rings.db'));
const day = db.prepare("SELECT * FROM nutrition_daily WHERE date = '2026-12-15'").get();
assert.equal(day.kcal, 399); assert.equal(day.carbs, 73); assert.equal(day.fat, 5); assert.equal(day.kcal_goal, 2000); assert.equal(day.fat_goal, 60);
assert.equal(day.kcal_pct, 0.2);                                  // 399 / 2000
const old = db.prepare("SELECT * FROM nutrition_daily WHERE date = '2026-12-10'").get();
assert.equal(old.kcal, 120); assert.equal(old.carbs, null);       // legacy day kept; carbs unknown, not 0
assert.equal(db.prepare('SELECT COUNT(*) n FROM food_items').get().n, 3);
assert.equal(db.prepare("SELECT confidence FROM food_entries WHERE meal = 'lunch'").get().confidence, 'medium');
assert.equal(db.prepare('SELECT COUNT(*) n FROM food_log').get().n, 3);   // old query name still works
const wts = db.prepare('SELECT date, kg, avg_7d FROM weight ORDER BY date').all().map(x => ({...x}));
assert.deepEqual(wts.map(x => [x.date, x.kg, x.avg_7d]), [['2026-12-10', 87.5, 87.5], ['2026-12-14', 88, 87.75], ['2026-12-15', 87, 87.5]]);
db.close();
fs.rmSync(tmp, {recursive: true, force: true});
console.log('food tests passed');
