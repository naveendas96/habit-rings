// Food & body weight: shared logic for the app, the stats export and the tests (no DOM, no I/O).
//
// Files in the private data repo (schemas in AGENTS.md):
//   food-log.json  { version, targets:{kcal,protein,carbs,fat}, legacyImportedThrough?, entries:[entry] }
//     entry: { id, date, time, meal, method, confidence, by?, note?, items:[{ name, food?, grams, kcal, protein, carbs, fat, source }] }
//   weight.json    { version, entries:[{ date, kg, time?, source? }] }          one entry per date
//   foods.json     { version, foods:[{ id, name, aliases?, per100g:{kcal,protein,carbs,fat,fiber?}, portions?:[{label,g}], source:{db,code?,url?}, added?, by?, note? }] }
//
// Before these files existed, food and weight lived in log.json → days[date].food / .weight (and goals).
// Readers here merge both so nothing is lost while older writers (a cached app, the Apple Health job) still use log.json:
//   food:    log.json food counts only for dates after food-log.json's legacyImportedThrough (those before were copied in)
//   weight:  weight.json wins on a date; log.json fills dates weight.json doesn't have
//   targets: food-log.json targets, else log.json goals

export const MEALS = [
  {id: 'breakfast', name: 'Breakfast', icon: '🌅'},
  {id: 'lunch', name: 'Lunch', icon: '🍛'},
  {id: 'snack', name: 'Snacks', icon: '🍎'},
  {id: 'dinner', name: 'Dinner', icon: '🌙'}
];
export const METHODS = {photo: '📷 photo', label: '🏷️ label', text: '💬 text', app: '✍️ app', legacy: '🗂️ old log'};
export const MACROS = [
  {id: 'kcal', name: 'Calories', unit: 'kcal', icon: '🔥'},
  {id: 'protein', name: 'Protein', unit: 'g', icon: '💪'},
  {id: 'carbs', name: 'Carbs', unit: 'g', icon: '🌾'},
  {id: 'fat', name: 'Fat', unit: 'g', icon: '🥑'}
];
const KEYS = ['kcal', 'protein', 'carbs', 'fat'];
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const r1 = x => Math.round(x * 10) / 10;

// a sensible meal for a clock time (HH:MM), when the agent or user doesn't say
export function mealAt(time){
  const [h, m] = String(time || '12:00').split(':').map(Number), t = h * 60 + (m || 0);
  return t < 10 * 60 + 30 ? 'breakfast' : t < 15 * 60 + 30 ? 'lunch' : t < 18 * 60 + 30 ? 'snack' : 'dinner';
}

// grams of a reference food → item values (rounded the way they are stored)
export function fromPer100g(food, grams){
  const p = food.per100g || {}, f = grams / 100;
  return {name: food.name, food: food.id, grams: Math.round(grams), kcal: Math.round((p.kcal || 0) * f),
    protein: r1((p.protein || 0) * f), carbs: r1((p.carbs || 0) * f), fat: r1((p.fat || 0) * f), source: food.source?.db || 'reference'};
}

// sums; a macro is null when no item has it (old entries carry kcal and protein only)
export function sum(items){
  const t = {kcal: 0, protein: 0, carbs: null, fat: null};
  for (const i of items) for (const k of KEYS) if (isNum(i[k])) t[k] = (t[k] || 0) + i[k];
  for (const k of KEYS) if (t[k] != null) t[k] = k === 'kcal' ? Math.round(t[k]) : r1(t[k]);
  return t;
}

export const normFoodLog = d => { d = d && typeof d === 'object' ? d : {}; d.version ??= 1; d.targets ??= {}; d.entries = Array.isArray(d.entries) ? d.entries : []; return d; };
export const normWeight = d => { d = d && typeof d === 'object' ? d : {}; d.version ??= 1; d.entries = Array.isArray(d.entries) ? d.entries : []; return d; };
export const normFoods = d => { d = d && typeof d === 'object' ? d : {}; d.version ??= 1; d.foods = Array.isArray(d.foods) ? d.foods : []; return d; };

// old log.json day.food → one read-only entry per day, so it shows and exports with the new ones
function legacyEntry(date, food){
  return {id: 'legacy-' + date, date, time: null, meal: null, method: 'legacy', legacy: true, confidence: 'low: older entry, kcal and protein only',
    items: food.map(f => { const q = f.qty ?? 1;
      return {name: f.name + (q !== 1 ? ` ×${q}` : ''), grams: null, kcal: Math.round((+f.kcal || 0) * q), protein: r1((+f.protein || 0) * q),
        carbs: null, fat: null, source: f.unit ? `estimate (${f.unit})` : 'estimate'}; })};
}

// every food entry, new and old, sorted by date and time
export function allEntries(foodLog, log){
  const fl = normFoodLog(foodLog), cut = fl.legacyImportedThrough || '';
  const old = Object.entries(log?.days || {}).filter(([k, d]) => k > cut && d.food?.length).map(([k, d]) => legacyEntry(k, d.food));
  return [...fl.entries, ...old].sort((a, b) => a.date.localeCompare(b.date) || String(a.time || '99').localeCompare(String(b.time || '99')));
}
export const entriesOn = (foodLog, log, date) => allEntries(foodLog, log).filter(e => e.date === date);

// per-day totals for dates that have food: { "YYYY-MM-DD": {kcal, protein, carbs, fat, items, entries} }
export function dailyTotals(foodLog, log){
  const by = {};
  for (const e of allEntries(foodLog, log)) (by[e.date] ??= []).push(e);
  return Object.fromEntries(Object.entries(by).map(([k, es]) => [k, {...sum(es.flatMap(e => e.items || [])), items: es.reduce((n, e) => n + (e.items || []).length, 0), entries: es.length}]));
}

export function targets(foodLog, log){
  const t = normFoodLog(foodLog).targets, g = log?.goals || {};
  return Object.fromEntries(KEYS.map(k => [k, isNum(t[k]) ? t[k] : t[k] === null ? null : isNum(g[k]) ? g[k] : null]));
}

// [{date, kg, source}] ascending, one per date
export function weights(weight, log){
  const m = new Map();
  for (const [k, d] of Object.entries(log?.days || {})) if (isNum(d.weight)) m.set(k, {date: k, kg: d.weight, source: d.weightSource || 'app'});
  for (const e of normWeight(weight).entries) if (e && isNum(e.kg)) m.set(e.date, {date: e.date, kg: e.kg, source: e.source || null, ...(e.time ? {time: e.time} : {})});
  return [...m.values()].sort((a, b) => a.date.localeCompare(b.date));
}

// Trend weight: an exponential moving average over days (each day the trend moves 10% of the way to the scale).
// Day-to-day weight swings ±1 kg with water and salt; the trend shows the fat-mass direction underneath.
export function weightTrend(list, alpha = 0.1){
  const out = []; let t = null, prev = null;
  for (const w of list){
    if (t == null) t = w.kg;
    else { const gap = Math.max(1, Math.round((Date.parse(w.date) - Date.parse(prev)) / 864e5)); t = t + (1 - Math.pow(1 - alpha, gap)) * (w.kg - t); }
    prev = w.date; out.push({...w, trend: Math.round(t * 100) / 100});
  }
  return out;
}

/* ---------- validation (used by the app before saving and by tests; the data repo has its own checker) ---------- */
// Atwater check: kcal ≈ 4·protein + 4·carbs + 9·fat. Fibre (≈2 kcal/g) and alcohol (7) make real labels drift a little,
// so only a big gap is flagged: it usually means a wrong portion, a per-serving vs per-100 g mix-up or a typo.
export function atwaterGap(x){
  if (![x.kcal, x.protein, x.carbs, x.fat].every(isNum) || x.kcal < 40) return 0;
  const est = 4 * x.protein + 4 * x.carbs + 9 * x.fat;
  return Math.abs(x.kcal - est) / Math.max(x.kcal, est);
}
const DATE = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export function checkEntry(e){
  const err = [], warn = [];
  if (!e || typeof e !== 'object') return {err: ['entry is not an object'], warn};
  if (!e.id) err.push('id missing');
  if (!DATE.test(e.date || '')) err.push('date must be YYYY-MM-DD');
  if (e.time != null && !TIME.test(e.time)) err.push('time must be HH:MM (24 h)');
  if (!MEALS.some(m => m.id === e.meal)) err.push(`meal must be one of ${MEALS.map(m => m.id).join(', ')}`);
  if (!['photo', 'label', 'text', 'app'].includes(e.method)) err.push('method must be photo, label, text or app');
  if (!/^(high|medium|low)\b/.test(e.confidence || '')) err.push('confidence must start with high, medium or low');
  if (!Array.isArray(e.items) || !e.items.length) err.push('items missing');
  (e.items || []).forEach((i, n) => {
    const at = `item ${n + 1}${i?.name ? ` (${i.name})` : ''}`;
    if (!i?.name) err.push(`${at}: name missing`);
    // agents always give grams and all four values; a quick manual entry in the app may only know kcal and protein
    for (const k of ['grams', ...KEYS]){
      const optional = e.method === 'app' && ['grams', 'carbs', 'fat'].includes(k) && i?.[k] == null;
      if (!optional && (!isNum(i?.[k]) || i[k] < 0)) err.push(`${at}: ${k} must be a number ≥ 0`);
    }
    if (!i?.source) err.push(`${at}: source missing`);
    if (isNum(i?.grams) && i.grams > 0 && isNum(i.kcal) && i.kcal / i.grams > 9.1) err.push(`${at}: ${Math.round(i.kcal / i.grams * 100)} kcal per 100 g is more than pure fat`);
    if (isNum(i?.grams) && [i.protein, i.carbs, i.fat].every(isNum) && i.protein + i.carbs + i.fat > i.grams * 1.02) err.push(`${at}: macros weigh more than the food`);
    const g = atwaterGap(i || {}); if (g > 0.25) warn.push(`${at}: kcal is ${Math.round(g * 100)}% off 4·P + 4·C + 9·F`);
  });
  return {err, warn};
}
