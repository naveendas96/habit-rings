#!/usr/bin/env node
// Safe way for an agent (or you) to add a food or weight entry to the private data repo.
// Validates with the same rules the app uses (food.js), writes 2-space JSON, prints the day's totals.
// It never touches git: pull before, commit and push after (see AGENTS.md).
//
//   node scripts/log-entry.mjs food   data/food.json   '<entry JSON>'   # or - to read the JSON from stdin
//   node scripts/log-entry.mjs weight data/weight.json '{"date":"2026-12-15","kg":87.2}'
//   node scripts/log-entry.mjs day    data/food.json   '{"date":"2026-12-15","label":"Gym day","note":"Leg day, ate out"}'
//   node scripts/log-entry.mjs check  data              # validate food.json, weight.json (and parse the other files)
//
// Food entry: id and meal may be left out (id is made from date+time, meal from the time of day).
import fs from 'node:fs';
import path from 'node:path';
import { plannedOn, habitOn } from '../core.js';
import { habitFoodEntries,
  normFood, normWeight, addFoodEntry, setWeightEntry, checkFoodEntry, checkWeightEntry, checkFoodFile, checkWeightFile,
  mealAt, newFoodId, allFoodEntries, sumTotals, targetsOf, emptyFood, emptyWeight, MACROS, r1,
  weightSeries, weightOn, dayStatus, cutDay, validDate, DAY_LABELS
} from '../food.js';

const [cmd, file, arg] = process.argv.slice(2);
const die = (msg, code = 1) => { console.error('✗ ' + msg); process.exit(code); };
const readJSON = (f, fallback) => {
  if (!fs.existsSync(f)) return fallback;
  const s = fs.readFileSync(f, 'utf8');
  try { return s.trim() ? JSON.parse(s) : fallback; } catch (e) { die(`${f} is not valid JSON: ${e.message}`); }
};
const write = (f, v) => { const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(v, null, 2) + '\n'); fs.renameSync(tmp, f); };
const input = () => {
  const s = arg === '-' || arg == null ? fs.readFileSync(0, 'utf8') : arg;
  try { return JSON.parse(s); } catch (e) { die('entry is not valid JSON: ' + e.message); }
};
const warn = list => list.forEach(w => console.log('⚠ ' + w));

if (cmd === 'food'){
  if (!file) die('usage: log-entry.mjs food <food.json> <entry JSON|->', 2);
  const e = input();
  if (e.time && !e.meal) e.meal = mealAt(e.time);
  if (e.date && e.time && !e.id) e.id = newFoodId(e.date, e.time);
  const {errors, warnings} = checkFoodEntry(e);
  if (errors.length) die('entry not saved:\n  ' + errors.join('\n  '));
  const food = normFood(readJSON(file, emptyFood()));
  if (food.entries.some(x => x.id === e.id)) die(`an entry with id ${e.id} already exists (nothing changed)`);
  addFoodEntry(food, e);
  write(file, food);
  warn(warnings);
  const log = readJSON(path.join(path.dirname(file), 'log.json'), {});
  const weight = readJSON(path.join(path.dirname(file), 'weight.json'), null);
  const habitsFile = readJSON(path.join(path.dirname(file), 'habits.json'), {}), checks = readJSON(path.join(path.dirname(file), 'checks.json'), {});
  const day = sumTotals(allFoodEntries(food, log, habitFoodEntries(habitsFile, {[e.date]: checks[e.date] || []}, plannedOn, e.date, habitOn)).filter(x => x.date === e.date));
  const goal = targetsOf(food, log, weightOn(weightSeries(weight, log), e.date), e.date), st = dayStatus(day, goal), cd = cutDay(food, e.date);
  const fmt = m => `${m === 'kcal' ? Math.round(day[m]) : r1(day[m])}${goal[m] ? '/' + goal[m] : ''} ${m === 'kcal' ? 'kcal' : 'g ' + m}`;
  console.log(`✓ added ${e.id} (${e.meal}, ${e.items.length} item${e.items.length > 1 ? 's' : ''}). ${e.date}${cd && !cd.done ? ` (cut day ${cd.n}/${cd.of})` : ''}: ${MACROS.map(fmt).join(' · ')}`);
  if (st.kcalLeft != null) console.log(`  ${st.kcalLeft >= 0 ? `${st.kcalLeft} kcal left` : `${-st.kcalLeft} kcal over`}${st.proteinToGo != null ? ` · ${st.proteinMet ? 'protein met' : st.proteinToGo + ' g protein to go'}` : ''}${day.price ? ` · spent ${r1(day.price)}` : ''}`);
} else if (cmd === 'weight'){
  if (!file) die('usage: log-entry.mjs weight <weight.json> <entry JSON|->', 2);
  const e = input();
  if (typeof e.kg === 'number') e.kg = Math.round(e.kg * 10) / 10;
  const {errors} = checkWeightEntry(e);
  if (errors.length) die('entry not saved:\n  ' + errors.join('\n  '));
  const w = normWeight(readJSON(file, emptyWeight()));
  const prev = w.entries.find(x => x.date === e.date);
  setWeightEntry(w, e);
  write(file, w);
  console.log(`✓ ${prev ? `replaced ${prev.kg} kg with` : 'saved'} ${e.kg} kg on ${e.date}`);
} else if (cmd === 'day'){
  if (!file) die('usage: log-entry.mjs day <food.json> \'{"date":"YYYY-MM-DD","label":"Gym day","note":"…"}\'', 2);
  const e = input();
  if (!validDate(e.date)) die('date: YYYY-MM-DD');
  for (const k of ['label', 'note']) if (e[k] != null && typeof e[k] !== 'string') die(`${k}: text`);
  const food = normFood(readJSON(file, emptyFood()));
  const v = {...(food.days[e.date] || {})};
  for (const k of ['label', 'note']) if (k in e){ const t = (e[k] || '').trim(); if (t) v[k] = t; else delete v[k]; }
  if (Object.keys(v).length) food.days[e.date] = v; else delete food.days[e.date];
  write(file, food);
  if (v.label && !DAY_LABELS.includes(v.label)) console.log(`⚠ label "${v.label}" is custom (app chips: ${DAY_LABELS.join(', ')})`);
  console.log(`✓ ${e.date}: ${v.label || '(no label)'}${v.note ? ' — ' + v.note : ''}`);
} else if (cmd === 'check'){
  const dir = file || 'data';
  let bad = 0;
  for (const f of ['habits.json', 'checks.json', 'log.json']) if (fs.existsSync(path.join(dir, f))) readJSON(path.join(dir, f));
  for (const [f, check] of [['food.json', checkFoodFile], ['weight.json', checkWeightFile]]){
    const p = path.join(dir, f);
    if (!fs.existsSync(p)){ console.log(`· ${f} not there yet (created on the first entry)`); continue; }
    const {errors, warnings} = check(readJSON(p));
    warn(warnings.map(w => `${f} ${w}`));
    errors.forEach(x => console.error(`✗ ${f} ${x}`)); bad += errors.length;
    if (!errors.length) console.log(`✓ ${f} ok`);
  }
  process.exit(bad ? 1 : 0);
} else die('usage: log-entry.mjs food|weight|day|check …', 2);
