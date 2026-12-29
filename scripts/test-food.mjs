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

// ---- sheet-style tracker: per-kg protein, cut day/weeks, day status, price, AI relay (synthetic data only) ----
{
  const fd = {version: 1, targets: {kcal: 2000, proteinPerKg: 1.8}, cut: {start: '2026-12-01', days: 100, startKg: 90},
    days: {'2026-12-03': {label: 'Gym day', note: 'leg day'}}, meals: [], entries: []};
  for (let i = 0; i < 14; i++){ const k = `2026-12-${String(i + 1).padStart(2, '0')}`;
    F.addFoodEntry(fd, {id: 'e-' + i, date: k, time: '12:00', meal: 'lunch', source: 'app', items: [{name: 'Rice', kcal: 1500 + i * 10, protein: 100, price: 120}]}); }
  const wt = {version: 1, entries: [0, 2, 4, 6, 8, 10, 12].map(i => ({date: `2026-12-${String(i + 1).padStart(2, '0')}`, kg: r(90 - i * 0.1)}))};
  function r(x){ return Math.round(x * 10) / 10; }
  assert.deepEqual(F.checkFoodFile(fd).errors, []);
  assert.equal(F.targetsOf(fd, {}, 90).protein, 162);                       // 1.8 × 90
  assert.equal(F.targetsOf(fd, {}).protein, undefined);                     // no weight known → no protein goal
  assert.deepEqual(F.cutDay(fd, '2026-12-01'), {n: 1, of: 100, done: false, start: '2026-12-01', name: '100-day cut'});
  assert.equal(F.cutDay(fd, '2026-11-30'), null);
  assert.equal(F.cutDay(fd, '2027-03-11').done, true);                      // day 101
  const wk = F.cutWeeks(fd, {}, wt, '2026-12-14');
  assert.deepEqual(wk.map(w => [w.week, w.kg, w.loss]), [[0, 90, null], [1, 89.6, 0.4], [2, 89, 0.6]]);   // mean of each week's weigh-ins, start day excluded
  assert.equal(wk[1].kcal, 1530); assert.equal(wk[1].spend, 840); assert.deepEqual(wk[1].notes, ['leg day']);
  assert.deepEqual(F.dayStatus({kcal: 2100, protein: 170}, {kcal: 2000, protein: 160}), {kcalLeft: -100, proteinMet: true, proteinToGo: 0});
  assert.deepEqual(F.dayStatus({kcal: 900, protein: 40}, {}), {kcalLeft: null, proteinMet: null, proteinToGo: null});
  assert.equal(F.sumTotals(fd.entries.slice(0, 2)).price, 240);
  assert.ok(F.checkFoodFile({...fd, targets: {proteinPerKg: 9}}).errors.some(e => /proteinPerKg/.test(e)));
  assert.ok(F.checkFoodFile({...fd, cut: {start: 'soon'}}).errors.some(e => /cut.start/.test(e)));
  assert.ok(F.checkFoodFile({...fd, days: {'2026-12-3': {}}}).errors.some(e => /days/.test(e)));
  assert.ok(F.checkFoodFile({...fd, meals: [{name: '', items: []}]}).errors.some(e => /meals/.test(e)));
  assert.ok(F.checkFoodEntry({...lunch, items: [{...lunch.items[0], price: -1}]}).errors.some(e => /price/.test(e)));
  // AI relay
  const ai = F.parseAIReply('Sure:\n```json\n{"source":"photo","confidence":"low","note":"ghee guessed","items":[{"name":"Dal","grams":"150","kcal":180.4,"protein":9,"carbs":24,"fat":5,}]}\n```');
  assert.deepEqual(ai.errors, []); assert.equal(ai.items[0].grams, 150); assert.equal(ai.items[0].kcal, 180); assert.equal(ai.source, 'photo');
  assert.equal(F.parseAIReply('[{"name":"Egg","grams":50,"kcal":78,"protein":6,"carbs":0.6,"fat":5}]').items.length, 1);   // bare array
  assert.ok(F.parseAIReply('{"items":[{"name":"X","grams":10,"kcal":500,"protein":50,"carbs":50,"fat":50}]}').errors.some(e => /more than its weight/.test(e)));
  assert.match(F.parseAIReply('I think it is about 400 kcal').errors[0], /no JSON/);
  assert.match(F.parseAIReply('```json\n{"items":[{"name":"Dal"').errors[0], /cut off/);
  assert.match(F.parseAIReply(F.aiPrompt('dal')).errors[0], /question for the AI/, 'the prompt pasted back is not food');
  assert.match(F.aiPrompt('2 dosas', {kcalLeft: 600}), /"2 dosas"[\s\S]*600 kcal left[\s\S]*"items"/);
  assert.match(F.aiPrompt('2 dosas'), /ask me up to 3/);
  const auto = F.aiPrompt('2 dosas', {ask: false, photo: true});
  assert.match(auto, /"2 dosas" \(photo attached\)[\s\S]*do not ask[\s\S]*"items"/); assert.doesNotMatch(auto, /ask me/);
  console.log('sheet-tracker + AI relay tests passed');
}

// ---- workout screenshot relay
{
  const w = F.parseWorkoutReply('Sure!\n```json\n{"name":"Leg Day","start":"6:27","minutes":"73","rpe":5,"exercises":[{"name":"Leg Press","sets":[{"reps":12,"kg":"60"},{"reps":10,"kg":70}]},{"name":"Plank","sets":[{"reps":45,"kg":null}]},]}\n```');
  assert.deepEqual(w.errors, []);
  assert.deepEqual(w.session, {source: 'trainerize', name: 'Leg Day', start: '06:27', minutes: 73, rpe: 5});
  assert.deepEqual(w.exercises[0].sets, [{reps: 12, kg: 60}, {reps: 10, kg: 70}]);
  assert.equal(w.exercises[1].sets[0].kg, null);                                     // bodyweight / timed set
  assert.match(F.parseWorkoutReply('{"exercises":[{"name":"Squat","sets":[{"reps":5,"kg":900}]}]}').errors[0], /lb not converted/);
  assert.match(F.parseWorkoutReply('{"exercises":[{"name":"Squat","sets":[]}]}').errors[0], /no sets/);
  assert.match(F.parseWorkoutReply('{"name":"x"}').errors[0], /no exercises/);
  assert.match(F.parseWorkoutReply('nothing').errors[0], /no JSON/);
  assert.equal(F.parseWorkoutReply('[{"name":"Row","sets":[{"reps":10,"kg":30}]}]').exercises.length, 1);   // bare array
  assert.match(F.workoutPrompt(), /lb × 0\.4536[\s\S]*"exercises"/);
  console.log('workout relay tests passed');
}

/* ---------- food from ticked habits ---------- */
{
  const file = {categories: [{id: 'sup', name: 'Supplements', food: {kcal: 60}}],
    habits: [{id: 'shake-am', name: 'Shake AM', category: 'sup', food: {kcal: 130, protein: 23}},
             {id: 'shake-pm', name: 'Shake PM', category: 'sup', food: {kcal: 130, protein: 23}},
             {id: 'a', category: 'sup'}, {id: 'b', category: 'sup'}, {id: 'c', category: 'sup'}, {id: 'off', category: 'sup'}]};
  const due = h => h.id !== 'off';
  const [e] = F.habitFoodEntries(file, {'2026-12-16': ['shake-am', 'shake-pm', 'a', 'b', 'c']}, due);
  const t = F.sumTotals([e]);
  assert.equal(t.kcal, 320, '2 shakes + all supplements = 130*2 + 60');
  assert.equal(t.protein, 46);
  const [p] = F.habitFoodEntries(file, {'2026-12-17': ['shake-am', 'a']}, due);
  assert.equal(F.sumTotals([p]).kcal, 150, '1 shake + 1/3 of supplements');
  assert.equal(F.habitFoodEntries(file, {'2026-12-18': ['off']}, due).length, 0, 'not-due ticks add nothing');
  assert.equal(F.habitFoodEntries(file, {'2026-12-19': ['a']}, due, '2026-12-18').length, 0, 'upTo');
  assert.equal(F.dailyTotals(F.allFoodEntries(null, {}, [e]))['2026-12-16'].protein, 46);
  console.log('ok habit food');
}

/* ---------- smart-scale body composition on a weigh-in ---------- */
{
  assert.deepEqual(F.checkWeightEntry({date: '2026-12-17', kg: 87.2, bodyFat: 24.1, leanKg: 66.2, bmi: 27.5}).errors, []);
  assert.ok(F.checkWeightEntry({date: '2026-12-17', kg: 87.2, bodyFat: 0.24}).errors.length, 'body fat must be a %');
  assert.equal(F.fatKg({kg: 87.2, bodyFat: 24.1}), 21);
  assert.equal(F.fatKg({kg: 87.2}), null);
  console.log('ok body composition');
}

/* ---------- daily tracker, weight trend, plateau, progress tips ---------- */
{
  const day = (k, n) => F.addDaysKey(k, n), T = '2026-12-31';
  const series = (f) => ({version: 1, entries: Array.from({length: 22}, (_, i) => ({date: day(T, i - 21), kg: f(i)}))});
  // flat for 3 weeks with ±0.4 kg water noise → plateau
  const flat = F.weightTrend(series(i => 86 + (i % 3 - 1) * 0.4), {}, T);
  assert.ok(flat.enough && flat.plateau && !flat.gaining, 'flat weight = plateau');
  // losing 0.5 kg/week → not a plateau
  const down = F.weightTrend(series(i => 88 - i * 0.5 / 7), {}, T);
  assert.ok(down.enough && !down.plateau && down.ratePerWeek <= -0.4, 'steady loss is not a plateau');
  // gaining
  assert.ok(F.weightTrend(series(i => 85 + i * 0.06), {}, T).gaining);
  // too few weigh-ins: never call a plateau
  const few = F.weightTrend({version: 1, entries: [{date: day(T, -20), kg: 86}, {date: day(T, -1), kg: 86}, {date: T, kg: 86}]}, {}, T);
  assert.ok(!few.enough && !few.plateau, 'needs 4+ weigh-ins in 14 days');
  // body composition change over ~4 weeks
  const bc = F.weightTrend({version: 1, entries: [{date: day(T, -28), kg: 88, bodyFat: 25, leanKg: 66}, {date: T, kg: 86, bodyFat: 23, leanKg: 66.2}]}, {}, T);
  assert.equal(bc.fatChange28, -2.2); assert.equal(bc.leanChange28, 0.2);

  // tracker: a shakes-only day is not "logged" (no fake deficit), a real meal day is
  const habitsFile = {categories: [], habits: [{id: 'shake', name: 'Shake', category: 'x', food: {kcal: 130, protein: 23}}]};
  const extra = F.habitFoodEntries(habitsFile, {[day(T, -1)]: ['shake'], [T]: ['shake']}, () => true);
  const food = {version: 1, targets: {kcal: 2000, protein: 150}, entries: [{id: 'm1-x', date: T, time: '13:00', meal: 'lunch', source: 'app', items: [{name: 'Rice', kcal: 600, protein: 20}]}]};
  const log = {days: {[day(T, -1)]: {health: {steps: 9000, activeKcal: 600, restingKcal: 1800}}, [T]: {health: {steps: 4000, activeKcal: 300, restingKcal: 1700}}}};
  const rows = F.dailyTracker({food, log, weight: null, extra, today: T, from: day(T, -1)});
  assert.equal(rows[0].logged, true); assert.equal(rows[0].kcal, 730); assert.equal(rows[0].kcal_left, 1270); assert.equal(rows[0].deficit, 1270);
  assert.equal(rows[1].logged, false); assert.equal(rows[1].kcal, 130); assert.equal(rows[1].deficit, null, 'no deficit on a shakes-only day');
  assert.match(rows[1].note, /only shakes/);

  // progress tips: plateau with good adherence → cut calories; plateau with poor logging → log first
  const meals = Array.from({length: 7}, (_, i) => ({id: `d${i}-meal`, date: day(T, -i), time: '13:00', meal: 'lunch', source: 'app', items: [{name: 'Food', kcal: 1950, protein: 155}]}));
  const P = F.progressReport({food: {version: 1, targets: {kcal: 2000, protein: 150}, entries: meals}, log: {}, weight: series(i => 86 + (i % 2) * 0.2), today: T});
  assert.ok(P.trend.plateau); assert.match(P.tips[0].text, /Drop to 1850 kcal/);
  const P2 = F.progressReport({food: {version: 1, targets: {kcal: 2000}, entries: meals.slice(0, 2)}, log: {}, weight: series(() => 86), today: T});
  assert.match(P2.tips[0].text, /only 2\/7 days have food logged/);
  console.log('ok tracker, plateau, progress tips');
}
{ // MyFitnessPal (Apple Health) day totals + food logged in the app that day; ticked-habit food is left out
  const fd = {version: 1, entries: [{id: 'rice-1', date: '2026-12-21', time: '13:00', meal: 'lunch', source: 'app', items: [{name: 'Rice', kcal: 300, protein: 6}]},
                                    {id: 'e2', date: '2026-12-20', meal: 'lunch', source: 'app', items: [{name: 'Dal', kcal: 200, protein: 12}]}]};
  const log = {days: {'2026-12-21': {nutrition: {kcal: 1700, protein: 170, carbs: 140, fat: 55, source: 'apple-health'}}}};
  const shake = [{id: 'habit-2026-12-21', date: '2026-12-21', source: 'habit', legacy: true, fromHabit: true, items: [{name: 'Shake', kcal: 130, protein: 23}]}];
  const all = F.allFoodEntries(fd, log, shake);
  const t = F.sumTotals(all.filter(e => e.date === '2026-12-21'));
  assert.equal(t.kcal, 2000, 'MyFitnessPal 1700 + rice 300, no shake'); assert.equal(t.protein, 176); assert.equal(t.carbs, 140);
  assert.equal(F.sumTotals(all.filter(e => e.date === '2026-12-20')).kcal, 200, 'other days unchanged');
  const row = F.dailyTracker({food: fd, log, weight: {entries: []}, extra: shake, today: '2026-12-21', max: 2}).find(r => r.date === '2026-12-21');
  assert.equal(row.kcal, 2000); assert.equal(row.logged, true);
  // meal by meal when the meals add up to the day's total; the day total alone when they don't
  const ml = {days: {'2026-12-21': {nutrition: {kcal: 1000, protein: 80, meals: [{time: '08:15', kcal: 400, protein: 30}, {time: '13:05', kcal: 600, protein: 50}]}},
                     '2026-12-20': {nutrition: {kcal: 1500, meals: [{time: '08:15', kcal: 400}]}}}};
  const he = F.healthFoodEntries(ml), d21 = he.find(e => e.date === '2026-12-21'), d20 = he.find(e => e.date === '2026-12-20');
  assert.deepEqual(d21.items.map(i => [i.name, i.kcal, i.protein]), [['Breakfast · 08:15', 400, 30], ['Lunch · 13:05', 600, 50]]);
  assert.equal(F.entryTotals(d21).kcal, 1000);
  assert.deepEqual(d20.items.map(i => i.kcal), [1500], 'meals that do not add up: day total');
  // food by name from the MyFitnessPal diary page, when it adds up; else meals
  ml.days['2026-12-21'].mfp = {items: [{meal: 'Breakfast', name: 'Eggs - Whole', portion: '2 large', kcal: 400, protein: 30},
    {meal: 'Lunch', name: 'Chicken rice', kcal: 600, protein: 50}]};
  const fd21 = F.healthFoodEntries(ml).find(e => e.date === '2026-12-21');
  assert.deepEqual(fd21.items.map(i => [i.name, i.portion, i.kcal]), [['Eggs - Whole', 'Breakfast · 2 large', 400], ['Chicken rice', 'Lunch', 600]]);
  assert.equal(F.entryTotals(fd21).kcal, 1000);
  ml.days['2026-12-21'].mfp.items.pop();
  assert.equal(F.entryTotals(F.healthFoodEntries(ml).find(e => e.date === '2026-12-21')).kcal, 400, 'the diary wins over an older Health copy');
  ml.days['2026-12-21'].mfp.items = [];
  assert.equal(F.healthFoodEntries(ml).find(e => e.date === '2026-12-21').items[0].name, 'Breakfast · 08:15', 'no diary items: meals');
  console.log('ok MyFitnessPal day totals');
}

{ // food.until: a habit's food stops counting after that day
  const file = {categories: [{id: 'sup', name: 'Supplements', food: {kcal: 60, until: '2026-12-20'}}], habits: [
    {id: 'sh', name: 'Shake', category: 'p', food: {kcal: 130, protein: 23, until: '2026-12-20'}}, {id: 'v', name: 'Vit', category: 'sup'}]};
  const e = F.habitFoodEntries(file, {'2026-12-20': ['sh', 'v'], '2026-12-21': ['sh', 'v']}, () => true);
  assert.deepEqual(e.map(x => [x.date, F.sumTotals([x]).kcal]), [['2026-12-20', 190]]);
  console.log('ok habit food until');
}

{ // weekday targets: a higher Sunday
  const fd = {version: 1, targets: {kcal: 1750, protein: 175, fat: 55, carbs: 140, byDay: {sun: {kcal: 2450, fat: 75, carbs: 270}}}};
  assert.deepEqual(F.targetsOf(fd, {}, 86, '2026-12-19'), {kcal: 1750, protein: 175, carbs: 140, fat: 55});   // Saturday
  assert.deepEqual(F.targetsOf(fd, {}, 86, '2026-12-20'), {kcal: 2450, protein: 175, carbs: 270, fat: 75});   // Sunday
  assert.equal(F.targetsOf(fd, {}, 86).kcal, 1750);                                                          // no date = base
  assert.deepEqual(F.checkFoodFile({...fd, entries: []}).errors, []);
  assert.equal(F.checkFoodFile({version: 1, entries: [], targets: {byDay: {sunday: {kcal: 1}}}}).errors.length, 1);
  console.log('ok weekday targets');
}

{ // holidays count as 2,500 kcal, or as the logged food when that is more; your own number wins; today waits
  const H = {'2026-12-20': true, '2026-12-21': true, '2026-12-22': true, '2026-12-23': true, '2026-12-24': false, '2026-12-25': true, '2026-12-28': true};
  const e = (date, kcal) => ({id: 'x-' + date, date, time: '13:00', meal: 'lunch', source: 'app', items: [{name: 'Food', kcal, protein: 40}]});
  const food = {version: 1, targets: {kcal: 2000, protein: 100}, entries: [e('2026-12-21', 1000), e('2026-12-22', 3000), e('2026-12-23', 2300), e('2026-12-25', 900)], days: {'2026-12-23': {kcal: 1800}}};
  const total = (today, f = food) => F.dailyTotals(F.allFoodEntries(f, {}, F.holidayEntries(f, {}, [], H, today)));
  const t = total('2026-12-25');
  assert.deepEqual(['20', '21', '22', '23', '24', '25', '28'].map(d => t['2026-12-' + d]?.kcal ?? null), [2500, 2500, 3000, 1800, null, 900, null]);
  assert.equal(total('2026-12-25', {...food, days: {'2026-12-25': {kcal: 2200}}})['2026-12-25'].kcal, 2200, 'a typed number counts today too');
  for (const bad of [null, undefined, [], 'x']) assert.deepEqual(F.holidayEntries(food, {}, [], bad, '2026-12-25'), []);
  const extra = F.holidayEntries(food, {}, [], H, '2026-12-25'), rows = F.dailyTracker({food, log: {}, weight: null, extra, today: '2026-12-25'});
  const r = rows.find(x => x.date === '2026-12-20');
  assert.equal(r.logged, true); assert.equal(r.protein_ok, null, 'unknown protein is not a missed target');
  const P = F.progressReport({food, log: {}, weight: null, extra, today: '2026-12-25'});
  assert.equal(P.week.logged, 5); assert.equal(P.week.proteinOf, 2); assert.equal(P.week.protein, 40);
  assert.deepEqual(F.checkFoodFile(food).errors, []);
  for (const kcal of [0, -5, 20000, '2000']) assert.equal(F.checkFoodFile({...food, days: {'2026-12-23': {kcal}}}).errors.length, 1);
  console.log('ok holiday calories');
}

{ // the month: only finished days with both numbers count, every other day says why not
  const days = {}, entries = [], w = [];
  for (let i = 1; i <= 30; i++){
    const k = `2026-11-${String(i).padStart(2, '0')}`;
    days[k] = {health: {activeKcal: 700, restingKcal: 2000}};
    entries.push({id: 'm-' + k, date: k, time: '13:00', meal: 'lunch', source: 'app', items: [{name: 'Food', kcal: 1930, protein: 100}]});
    w.push({date: k, kg: 90 - i * .1});                       // 0.1 kg a day = 770 kcal a day, exactly what the calories say
  }
  const base = {food: {version: 1, targets: {kcal: 2000}, entries}, log: {days}, weight: {version: 1, entries: w}, month: '2026-11'};
  const R = F.monthReport({...base, today: '2026-12-05'});
  assert.deepEqual([R.used, R.of, R.burned, R.eaten, R.deficit, R.kgFromCalories, R.partial], [30, 30, 81000, 57900, 23100, 3, false]);
  assert.equal(R.scale.change, R.scale.expected); assert.equal(R.scale.realBurn, 2700);
  const mid = F.monthReport({...base, today: '2026-11-11'});
  assert.deepEqual([mid.used, mid.of, mid.partial], [10, 10, true], 'today is not finished');
  assert.equal(F.monthReport({...base, today: '2026-11-01'}).of, 0);
  delete days['2026-11-02'].health; days['2026-11-03'].health.restingKcal = 900; entries.splice(3, 1); entries.find(e => e.date === '2026-11-05').items[0].kcal = 300;
  const S = F.monthReport({...base, today: '2026-12-05'}), why = Object.fromEntries(S.days.map(d => [d.date.slice(8), d.skip]));
  assert.deepEqual([why['02'], why['03'], why['04'], why['05'], why['06']], ['no watch data', 'watch data incomplete', 'no food logged', 'food looks part logged', null]);
  assert.equal(S.used, 26); assert.equal(S.burned, 26 * 2700); assert.equal(S.eaten, 26 * 1930);
  console.log('ok month report');
}

{ // a whole day in one AI reply is sorted into its meals
  const it = (meal, name, kcal = 200) => ({...(meal ? {meal} : {}), name, grams: 150, kcal, protein: 10, carbs: 25, fat: 6});
  const r = F.parseAIReply('Here you go\n```json\n' + JSON.stringify({source: 'photo', confidence: 'medium', note: 'n', items: [it('Dinner', 'Roti'), it('breakfast', 'Dosa'), it('lunch', 'Rice'), it('snacks', 'Tea'), it('lunch', 'Dal')]}) + '\n```');
  assert.deepEqual(r.errors, []);
  assert.deepEqual(F.splitMeals(r.items, 'dinner').map(m => [m.meal, m.items.map(i => i.name)]), [['breakfast', ['Dosa']], ['lunch', ['Rice', 'Dal']], ['snack', ['Tea']], ['dinner', ['Roti']]]);
  assert.ok(F.splitMeals(r.items, 'dinner').every(m => m.items.every(i => !('meal' in i))), 'the meal is saved once, on the entry');
  const one = [it('lunch', 'Rice')];
  assert.equal(F.splitMeals(one, 'dinner')[0].meal, 'lunch'); assert.equal(F.splitMeals(one, 'dinner', true)[0].meal, 'dinner', 'a meal picked by hand wins');
  assert.equal(F.splitMeals([it('', 'Rice'), it('brunch', 'Eggs')].map(({meal, ...i}) => i), 'snack')[0].items.length, 2);
  const m = F.parseAIReply(JSON.stringify({source: 'photo', confidence: 'high', note: 'n', meals: [{meal: 'lunch', items: [it('', 'Rice')]}, {meal: 'dinner', items: [it('', 'Roti')]}]}));
  assert.deepEqual(m.errors, []); assert.equal(F.splitMeals(m.items, 'snack').length, 2);
  const intro = F.parseAIReply(F.photoChatIntro());
  assert.match(intro.errors.join(), /not its answer/, 'the prompt pasted back is not food');
  console.log('ok meals from one reply');
}
