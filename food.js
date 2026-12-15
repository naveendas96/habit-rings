// Habit Rings food & body-weight logic, shared by the app (browser), chat.js, the export and the agent CLI
// (scripts/log-entry.mjs). No DOM, no storage. Files live in the private data repo next to habits.json:
//
// food.json   { version: 1,
//               targets: { kcal, protein, carbs, fat },                 // daily targets, set in Settings
//               entries: [ { id, date: "YYYY-MM-DD", time: "HH:MM", meal: "breakfast|lunch|snack|dinner",
//                            source: "photo|text|app", confidence: "high|medium|low", note,
//                            items: [ { name, grams, portion, kcal, protein, carbs, fat } ] } ] }
//               Item numbers are for the amount actually eaten (not per 100 g, not per portion).
// weight.json { version: 1, entries: [ { date, kg, time, source, note } ] }   // one entry per date
//
// Older data in log.json (days[date].food and days[date].weight) is still read, never written.

export const MEALS = [
  {id: 'breakfast', name: 'Breakfast', icon: '🍳'},
  {id: 'lunch', name: 'Lunch', icon: '🍛'},
  {id: 'snack', name: 'Snacks', icon: '🍎'},
  {id: 'dinner', name: 'Dinner', icon: '🍲'}
];
export const MACROS = ['kcal', 'protein', 'carbs', 'fat'];
export const SOURCES = ['photo', 'text', 'app'];
export const CONFIDENCE = ['high', 'medium', 'low'];

const DATE = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/, ID = /^[A-Za-z0-9_.:-]{3,80}$/;
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const validDate = s => typeof s === 'string' && DATE.test(s) && !isNaN(new Date(s + 'T12:00:00Z')) && new Date(s + 'T12:00:00Z').toISOString().slice(0, 10) === s;
export const r1 = x => Math.round(x * 10) / 10;

/* ---------- files ---------- */
export const emptyFood = () => ({version: 1, targets: {}, entries: []});
export const emptyWeight = () => ({version: 1, entries: []});
export function normFood(d){
  d = d && typeof d === 'object' && !Array.isArray(d) ? d : emptyFood();
  d.version ??= 1; d.targets = d.targets && typeof d.targets === 'object' ? d.targets : {};
  d.entries = Array.isArray(d.entries) ? d.entries : [];
  return d;
}
export function normWeight(d){
  d = d && typeof d === 'object' && !Array.isArray(d) ? d : emptyWeight();
  d.version ??= 1; d.entries = Array.isArray(d.entries) ? d.entries : [];
  return d;
}

/* ---------- helpers ---------- */
// meal from the clock: before 11:00 breakfast, before 16:00 lunch, before 19:00 snack, then dinner
export function mealAt(time = '12:00'){
  const h = +String(time).slice(0, 2);
  return h < 11 ? 'breakfast' : h < 16 ? 'lunch' : h < 19 ? 'snack' : 'dinner';
}
export function newFoodId(date, time = '00:00'){
  return `${date}T${String(time).replace(':', '')}-${Math.random().toString(36).slice(2, 6)}`;
}
const sortEntries = list => list.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));

/* ---------- validation: returns {errors, warnings}; errors block a save ---------- */
export function checkFoodEntry(e){
  const errors = [], warnings = [];
  if (!e || typeof e !== 'object') return {errors: ['entry must be an object'], warnings};
  if (!ID.test(e.id || '')) errors.push('id: 3–80 letters, digits or - _ . :');
  if (!validDate(e.date)) errors.push('date: YYYY-MM-DD');
  if (!TIME.test(e.time || '')) errors.push('time: HH:MM (24 h)');
  if (!MEALS.some(m => m.id === e.meal)) errors.push(`meal: one of ${MEALS.map(m => m.id).join(', ')}`);
  if (!SOURCES.includes(e.source)) errors.push(`source: one of ${SOURCES.join(', ')}`);
  const estimated = e.source === 'photo' || e.source === 'text';
  if (e.confidence != null || estimated){
    if (!CONFIDENCE.includes(e.confidence)) errors.push(`confidence: one of ${CONFIDENCE.join(', ')} (required for photo/text)`);
  }
  if (e.note != null && typeof e.note !== 'string') errors.push('note: text');
  if (estimated && !(typeof e.note === 'string' && e.note.trim())) warnings.push('note: say what the estimate assumed (portion, oil, brand)');
  if (!Array.isArray(e.items) || !e.items.length) { errors.push('items: at least one'); return {errors, warnings}; }
  e.items.forEach((it, i) => {
    const p = `items[${i}]`;
    if (!it || typeof it !== 'object') { errors.push(`${p}: must be an object`); return; }
    if (!(typeof it.name === 'string' && it.name.trim())) errors.push(`${p}.name: required`);
    if (it.grams != null && !(isNum(it.grams) && it.grams > 0 && it.grams <= 3000)) errors.push(`${p}.grams: number 0–3000`);
    if (estimated && it.grams == null) errors.push(`${p}.grams: required for photo/text estimates`);
    if (it.portion != null && typeof it.portion !== 'string') errors.push(`${p}.portion: text`);
    for (const m of MACROS){
      const need = m === 'kcal' || m === 'protein' || estimated;
      if (it[m] == null){ if (need) errors.push(`${p}.${m}: required`); continue; }
      if (!(isNum(it[m]) && it[m] >= 0)) errors.push(`${p}.${m}: number ≥ 0`);
    }
    if (isNum(it.kcal) && it.kcal > 5000) errors.push(`${p}.kcal: over 5000 for one item, check it`);
    // physics checks: macros can't outweigh the food; energy should roughly match 4/4/9 kcal per g (Atwater)
    const mass = (it.protein || 0) + (it.carbs || 0) + (it.fat || 0);
    if (isNum(it.grams) && mass > it.grams * 1.02 + 1) errors.push(`${p}: protein+carbs+fat (${r1(mass)} g) is more than its weight (${it.grams} g)`);
    if ([it.kcal, it.protein, it.carbs, it.fat].every(isNum)){
      const est = 4 * it.protein + 4 * it.carbs + 9 * it.fat;
      if (Math.abs(est - it.kcal) > Math.max(40, it.kcal * 0.25))
        warnings.push(`${p} ${it.name}: ${it.kcal} kcal but macros give ~${Math.round(est)} kcal (fine for alcohol or fibre-rich food)`);
    }
  });
  return {errors, warnings};
}
export function checkWeightEntry(e){
  const errors = [], warnings = [];
  if (!e || typeof e !== 'object') return {errors: ['entry must be an object'], warnings};
  if (!validDate(e.date)) errors.push('date: YYYY-MM-DD');
  if (!(isNum(e.kg) && e.kg >= 20 && e.kg <= 400)) errors.push('kg: number 20–400');
  if (e.time != null && !TIME.test(e.time)) errors.push('time: HH:MM (24 h)');
  if (e.source != null && typeof e.source !== 'string') errors.push('source: text');
  if (e.note != null && typeof e.note !== 'string') errors.push('note: text');
  return {errors, warnings};
}
export function checkFoodFile(d){
  const errors = [], warnings = [], ids = new Set();
  if (!d || typeof d !== 'object' || !Array.isArray(d.entries)) return {errors: ['food.json needs an "entries" array'], warnings};
  for (const [k, v] of Object.entries(d.targets || {})){
    if (!MACROS.includes(k)) errors.push(`targets.${k}: unknown (use ${MACROS.join(', ')})`);
    else if (!(isNum(v) && v > 0)) errors.push(`targets.${k}: number > 0`);
  }
  d.entries.forEach((e, i) => {
    const c = checkFoodEntry(e);
    errors.push(...c.errors.map(x => `entries[${i}] ${x}`)); warnings.push(...c.warnings.map(x => `entries[${i}] ${x}`));
    if (e?.id && ids.has(e.id)) errors.push(`entries[${i}] id ${e.id} is used twice`); ids.add(e?.id);
  });
  return {errors, warnings};
}
export function checkWeightFile(d){
  const errors = [], warnings = [], dates = new Set();
  if (!d || typeof d !== 'object' || !Array.isArray(d.entries)) return {errors: ['weight.json needs an "entries" array'], warnings};
  d.entries.forEach((e, i) => {
    errors.push(...checkWeightEntry(e).errors.map(x => `entries[${i}] ${x}`));
    if (e?.date && dates.has(e.date)) errors.push(`entries[${i}] date ${e.date} appears twice (one weigh-in per day)`); dates.add(e?.date);
  });
  return {errors, warnings};
}

/* ---------- edits (pure: return the same object, changed) ---------- */
export function addFoodEntry(d, e){
  d = normFood(d);
  const {errors} = checkFoodEntry(e);
  if (errors.length) throw new Error(errors.join('; '));
  if (d.entries.some(x => x.id === e.id)) return d;               // replaying the same add is a no-op
  d.entries.push(e); sortEntries(d.entries);
  return d;
}
export function setWeightEntry(d, e){
  d = normWeight(d);
  const {errors} = checkWeightEntry(e);
  if (errors.length) throw new Error(errors.join('; '));
  const i = d.entries.findIndex(x => x.date === e.date);
  if (i >= 0) d.entries[i] = e; else d.entries.push(e);
  sortEntries(d.entries);
  return d;
}

/* ---------- reading: new files first, older log.json filled in underneath ---------- */
export function legacyFoodEntries(log){
  const out = [];
  for (const [date, day] of Object.entries(log?.days || {})) (day.food || []).forEach((f, i) => {
    const q = f.qty ?? 1;
    out.push({id: `log-${date}-${i}`, date, time: null, meal: null, source: 'legacy', legacy: true,
      items: [{name: f.name, portion: f.unit ? (q !== 1 ? `${q} × ${f.unit}` : f.unit) : (q !== 1 ? `× ${q}` : undefined),
        kcal: Math.round((+f.kcal || 0) * q), protein: r1((+f.protein || 0) * q)}]});
  });
  return out;
}
export function allFoodEntries(food, log){
  return sortEntries([...normFood(food).entries, ...legacyFoodEntries(log)]);
}
export function targetsOf(food, log){
  const t = {...(log?.goals || {}), ...normFood(food).targets};
  return Object.fromEntries(MACROS.filter(m => isNum(t[m]) && t[m] > 0).map(m => [m, t[m]]));
}
export function entryTotals(e){
  const t = {kcal: 0, protein: 0, carbs: 0, fat: 0, grams: 0, partial: false};
  for (const it of e.items || []){
    for (const m of MACROS) t[m] += +it[m] || 0;
    t.grams += +it.grams || 0;
    if (it.carbs == null || it.fat == null) t.partial = true;      // carbs/fat unknown for some items
  }
  return t;
}
export function sumTotals(entries){
  const t = {kcal: 0, protein: 0, carbs: 0, fat: 0, grams: 0, partial: false, entries: 0};
  for (const e of entries){ const x = entryTotals(e); for (const k of [...MACROS, 'grams']) t[k] += x[k]; t.partial ||= x.partial; t.entries++; }
  return t;
}
// { date: totals } for days that have at least one entry (a day with nothing logged is missing, not zero)
export function dailyTotals(entries){
  const by = {};
  for (const e of entries) (by[e.date] ??= []).push(e);
  return Object.fromEntries(Object.entries(by).map(([k, list]) => [k, sumTotals(list)]));
}
export function weightSeries(weight, log){
  const m = new Map();
  for (const [date, day] of Object.entries(log?.days || {}))
    if (isNum(day.weight)) m.set(date, {date, kg: day.weight, source: day.weightSource || 'log', legacy: true});
  for (const e of normWeight(weight).entries) if (validDate(e.date) && isNum(e.kg)) m.set(e.date, {...e});
  return [...m.values()].sort((a, b) => a.date.localeCompare(b.date));
}
// trailing average over the last `days` calendar days (inclusive) that have a weigh-in
export function withMovingAvg(series, days = 7){
  const ms = k => Date.parse(k + 'T00:00:00Z');
  return series.map((p, i) => {
    let s = 0, n = 0;
    for (let j = i; j >= 0 && ms(p.date) - ms(series[j].date) < days * 864e5; j--){ s += series[j].kg; n++; }
    return {...p, avg: Math.round(s / n * 100) / 100, n};
  });
}
