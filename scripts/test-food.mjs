// Checks for food & weight logic and the export's food/weight tables: node scripts/test-food.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import * as F from '../food.js';

// per-100 g scaling: IFCT-style chapati 100 g = 300 kcal → 40 g = 120 kcal
const chapati = {id: 'chapati', name: 'Chapati', per100g: {kcal: 300, protein: 9.5, carbs: 52, fat: 5.5}, source: {db: 'IFCT 2017'}};
assert.deepEqual(F.fromPer100g(chapati, 40), {name: 'Chapati', food: 'chapati', grams: 40, kcal: 120, protein: 3.8, carbs: 20.8, fat: 2.2, source: 'IFCT 2017'});

assert.equal(F.mealAt('07:30'), 'breakfast');
assert.equal(F.mealAt('13:10'), 'lunch');
assert.equal(F.mealAt('17:00'), 'snack');
assert.equal(F.mealAt('21:45'), 'dinner');

// sums; carbs/fat stay null when only old kcal+protein items exist
assert.deepEqual(F.sum([{kcal: 120, protein: 3.8, carbs: 20.8, fat: 2.2}, {kcal: 150, protein: 9, carbs: 20, fat: 4}]), {kcal: 270, protein: 12.8, carbs: 40.8, fat: 6.2});
assert.deepEqual(F.sum([{kcal: 80, protein: 4}]), {kcal: 80, protein: 4, carbs: null, fat: null});

// validation
const good = {id: 'a', date: '2026-12-15', time: '13:10', meal: 'lunch', method: 'photo', confidence: 'medium: portion from photo',
  items: [F.fromPer100g(chapati, 80), {name: 'Dal', grams: 150, kcal: 150, protein: 9, carbs: 20, fat: 4, source: 'IFCT 2017'}]};
assert.deepEqual(F.checkEntry(good), {err: [], warn: []});
const bad = F.checkEntry({...good, meal: 'brunch', confidence: 'pretty sure', time: '25:00',
  items: [{name: 'Ghee', grams: 10, kcal: 120, protein: 0, carbs: 0, fat: 10, source: 'x'}, {name: 'Whey', grams: 30, kcal: 120, protein: 25, carbs: 10, fat: 2}]});
assert.ok(bad.err.some(e => /meal/.test(e)) && bad.err.some(e => /confidence/.test(e)) && bad.err.some(e => /time/.test(e)));
assert.ok(bad.err.some(e => /more than pure fat/.test(e)), 'ghee at 1200 kcal/100 g is impossible');
assert.ok(bad.err.some(e => /Whey.*macros weigh more/.test(e)) && bad.err.some(e => /Whey.*source/.test(e)));
// Atwater: 500 kcal with 10 g P, 10 g C, 5 g F (≈125 kcal) is a typo-level gap → warning, not an error
assert.equal(F.checkEntry({...good, items: [{name: 'Odd', grams: 200, kcal: 500, protein: 10, carbs: 10, fat: 5, source: 'label'}]}).warn.length, 1);
// the app may log a quick item without grams/carbs/fat; agents may not
const quick = {...good, method: 'app', items: [{name: 'Tea', kcal: 60, protein: 2, source: 'entered by hand'}]};
assert.deepEqual(F.checkEntry(quick).err, []);
assert.ok(F.checkEntry({...quick, method: 'text'}).err.length >= 3);

// old log.json food is shown only after legacyImportedThrough; weight.json wins over log.json on the same date
const log = {goals: {kcal: 2200, protein: 160}, days: {
  '2026-12-10': {food: [{name: 'Idli', kcal: 40, protein: 2, qty: 2}], weight: 87.5},
  '2026-12-16': {food: [{name: 'Upma', kcal: 250, protein: 6}], weight: 86.8, weightSource: 'apple-health'}}};
const fl = {targets: {kcal: 2100, fat: null}, legacyImportedThrough: '2026-12-15', entries: [good, {...good, id: 'b', date: '2026-12-10', meal: 'breakfast', items: [{name: 'Idli', grams: 120, kcal: 80, protein: 4, carbs: 16, fat: 0.4, source: 'migrated'}]}]};
assert.deepEqual(F.allEntries(fl, log).map(e => e.id), ['b', 'a', 'legacy-2026-12-16']);
assert.equal(F.allEntries({}, log).length, 2);                                   // nothing imported yet: both old days show
assert.deepEqual(F.dailyTotals(fl, log)['2026-12-16'], {kcal: 250, protein: 6, carbs: null, fat: null, items: 1, entries: 1});
assert.deepEqual(F.targets(fl, log), {kcal: 2100, protein: 160, carbs: null, fat: null});   // fat explicitly off, protein falls back to log.json
const wt = {entries: [{date: '2026-12-10', kg: 87.4, source: 'trainerize'}, {date: '2026-12-12', kg: 87.1, source: 'claude'}]};
assert.deepEqual(F.weights(wt, log).map(w => [w.date, w.kg, w.source]), [['2026-12-10', 87.4, 'trainerize'], ['2026-12-12', 87.1, 'claude'], ['2026-12-16', 86.8, 'apple-health']]);

// trend: a one-day 1 kg water spike moves the trend 0.1 kg; a gap of several days catches up more
const tr = F.weightTrend([{date: '2026-12-01', kg: 80}, {date: '2026-12-02', kg: 81}, {date: '2026-12-03', kg: 80}]);
assert.deepEqual(tr.map(t => t.trend), [80, 80.1, 80.09]);
assert.ok(Math.abs(F.weightTrend([{date: '2026-12-01', kg: 80}, {date: '2026-12-31', kg: 78}])[1].trend - (80 - 2 * (1 - 0.9 ** 30))) < 0.01);

// export end to end: write a tiny private repo, run the real export, read the SQLite file back
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-food-'));
const w = (f, v) => fs.writeFileSync(path.join(dir, f), JSON.stringify(v));
w('habits.json', {version: 2, categories: [], habits: [{id: 'walk', name: 'Walk', days: 'daily', start: '2026-12-10'}], settings: {timezone: 'Asia/Kolkata'}});
w('checks.json', {});
w('log.json', log); w('food-log.json', fl); w('weight.json', wt);
w('foods.json', {version: 1, foods: [{...chapati, aliases: ['roti'], portions: [{label: '1 medium', g: 40}], source: {db: 'IFCT 2017', code: 'TEST-1'}}]});
execFileSync(process.execPath, ['--no-warnings', 'scripts/export.mjs', ...['habits.json', 'checks.json'].map(f => path.join(dir, f)), path.join(dir, 'out'), path.join(dir, 'log.json')],
  {env: {...process.env, TODAY: '2026-12-16'}, stdio: 'pipe'});
const db = new DatabaseSync(path.join(dir, 'out', 'habit-rings.db'));
const q = sql => db.prepare(sql).all().map(r => ({...r}));
assert.deepEqual(q(`SELECT date, kcal, protein, carbs, fat, kcal_goal, protein_goal, fat_goal, meals FROM nutrition_daily ORDER BY date`), [
  {date: '2026-12-10', kcal: 80, protein: 4, carbs: 16, fat: 0.4, kcal_goal: 2100, protein_goal: 160, fat_goal: null, meals: 1},
  {date: '2026-12-15', kcal: 390, protein: 16.6, carbs: 61.6, fat: 8.4, kcal_goal: 2100, protein_goal: 160, fat_goal: null, meals: 1},
  {date: '2026-12-16', kcal: 250, protein: 6, carbs: null, fat: null, kcal_goal: 2100, protein_goal: 160, fat_goal: null, meals: 1}]);
assert.deepEqual(q(`SELECT food, grams, kcal, source, method FROM food_log WHERE date = '2026-12-15' ORDER BY food`), [
  {food: 'Chapati', grams: 80, kcal: 240, source: 'IFCT 2017', method: 'photo'}, {food: 'Dal', grams: 150, kcal: 150, source: 'IFCT 2017', method: 'photo'}]);
assert.deepEqual(q(`SELECT entry_id, meal, method FROM food_entries ORDER BY date`).map(r => r.method), ['photo', 'photo', 'legacy']);
assert.deepEqual(q(`SELECT date, kg, source FROM weight ORDER BY date`), [
  {date: '2026-12-10', kg: 87.4, source: 'trainerize'}, {date: '2026-12-12', kg: 87.1, source: 'claude'}, {date: '2026-12-16', kg: 86.8, source: 'apple-health'}]);
assert.deepEqual(q(`SELECT id, kcal_100g, source, source_code, portions FROM foods`), [{id: 'chapati', kcal_100g: 300, source: 'IFCT 2017', source_code: 'TEST-1', portions: '1 medium = 40 g'}]);
assert.equal(q(`SELECT COUNT(*) AS n FROM meal_daily`)[0].n, 3);
assert.equal(q(`SELECT COUNT(*) AS n FROM weight_weekly`)[0].n, 2);
assert.equal(q(`SELECT kcal_eaten FROM health`).length, 0);
db.close();
fs.rmSync(dir, {recursive: true, force: true});
console.log('food tests passed');
