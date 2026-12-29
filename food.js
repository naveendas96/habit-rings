// Habit Rings food & body-weight logic, shared by the app (browser), chat.js, the export and the agent CLI
// (scripts/log-entry.mjs). No DOM, no storage. Files live in the private data repo next to habits.json:
//
// food.json   { version: 1,
//               targets: { kcal, protein, carbs, fat, proteinPerKg },    // daily targets, set in Settings.
//                          proteinPerKg (optional) makes the protein target follow your weight: perKg × 7-day avg
//               currency: "₹",
//               cut: { name, start: "YYYY-MM-DD", days: 100, startKg },  // optional: the diet phase you're in
//               days: { "YYYY-MM-DD": { label: "Gym day", note: "Anniversary dinner",
//                                        kcal: 2300 } },               // your own total for a holiday (see holidayEntries)
//               meals: [ { id, name, staple, items: [ … ] } ],          // saved meals / recipes; staple = taken daily
//               entries: [ { id, date: "YYYY-MM-DD", time: "HH:MM", meal: "breakfast|lunch|snack|dinner",
//                            source: "photo|text|app", confidence: "high|medium|low", note,
//                            items: [ { name, grams, portion, kcal, protein, carbs, fat, price } ] } ] }
//               Item numbers (and price) are for the amount actually eaten (not per 100 g, not per portion).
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
export const DAY_LABELS = ['Gym day', 'Cardio day', 'Rest day', 'Work day', 'Travel day', 'Event'];

const DATE = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/, ID = /^[A-Za-z0-9_.:-]{3,80}$/;
const isNum = v => typeof v === 'number' && Number.isFinite(v);
export const validDate = s => typeof s === 'string' && DATE.test(s) && !isNaN(new Date(s + 'T12:00:00Z')) && new Date(s + 'T12:00:00Z').toISOString().slice(0, 10) === s;
export const r1 = x => Math.round(x * 10) / 10;

/* ---------- files ---------- */
export const emptyFood = () => ({version: 1, targets: {}, entries: []});
export const emptyWeight = () => ({version: 1, entries: []});
export function normFood(d){
  d = d && typeof d === 'object' && !Array.isArray(d) ? d : emptyFood();
  d.version ??= 1; d.targets = d.targets && typeof d.targets === 'object' ? d.targets : {};
  d.entries = Array.isArray(d.entries) ? d.entries : [];
  d.days = d.days && typeof d.days === 'object' && !Array.isArray(d.days) ? d.days : {};
  d.meals = Array.isArray(d.meals) ? d.meals : [];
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
    if (it.price != null && !(isNum(it.price) && it.price >= 0 && it.price < 1e6)) errors.push(`${p}.price: number ≥ 0`);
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
  // optional, from a smart scale: body fat %, lean body mass kg, BMI
  if (e.bodyFat != null && !(isNum(e.bodyFat) && e.bodyFat >= 2 && e.bodyFat <= 70)) errors.push('bodyFat: % 2–70');
  if (e.leanKg != null && !(isNum(e.leanKg) && e.leanKg >= 20 && e.leanKg <= 200)) errors.push('leanKg: number 20–200');
  if (e.bmi != null && !(isNum(e.bmi) && e.bmi >= 10 && e.bmi <= 70)) errors.push('bmi: number 10–70');
  return {errors, warnings};
}
export function checkFoodFile(d){
  const errors = [], warnings = [], ids = new Set();
  if (!d || typeof d !== 'object' || !Array.isArray(d.entries)) return {errors: ['food.json needs an "entries" array'], warnings};
  for (const [k, v] of Object.entries(d.targets || {})){
    if (k === 'byDay'){
      if (!v || typeof v !== 'object' || Array.isArray(v)) { errors.push('targets.byDay: {"sun": {"kcal": 2450}, …}'); continue; }
      for (const [wd, o] of Object.entries(v)){
        if (!WEEKDAYS.includes(wd)) errors.push(`targets.byDay.${wd}: use ${WEEKDAYS.join(', ')}`);
        else if (!o || typeof o !== 'object') errors.push(`targets.byDay.${wd}: an object like {"kcal": 2450}`);
        else for (const [m, x] of Object.entries(o)) if (!MACROS.includes(m) || !(isNum(x) && x > 0)) errors.push(`targets.byDay.${wd}.${m}: ${MACROS.join(', ')} with a number > 0`);
      }
      continue;
    }
    if (![...MACROS, 'proteinPerKg'].includes(k)) errors.push(`targets.${k}: unknown (use ${MACROS.join(', ')}, proteinPerKg)`);
    else if (!(isNum(v) && v > 0)) errors.push(`targets.${k}: number > 0`);
    else if (k === 'proteinPerKg' && v > 4) errors.push('targets.proteinPerKg: grams per kg of body weight, usually 1.6–2.2');
  }
  if (d.cut != null){
    const c = d.cut;
    if (!validDate(c.start)) errors.push('cut.start: YYYY-MM-DD');
    if (c.days != null && !(Number.isInteger(c.days) && c.days > 0 && c.days <= 730)) errors.push('cut.days: whole number 1–730');
    if (c.startKg != null && !(isNum(c.startKg) && c.startKg >= 20 && c.startKg <= 400)) errors.push('cut.startKg: number 20–400');
  }
  for (const [k, v] of Object.entries(d.days || {})){
    if (!validDate(k)) errors.push(`days.${k}: key must be YYYY-MM-DD`);
    if (!v || typeof v !== 'object' || (v.label != null && typeof v.label !== 'string') || (v.note != null && typeof v.note !== 'string')) errors.push(`days.${k}: { label, note } as text`);
    else if (v.kcal != null && !(isNum(v.kcal) && v.kcal > 0 && v.kcal <= 15000)) errors.push(`days.${k}.kcal: number 1–15000`);
  }
  (d.meals || []).forEach((m, i) => {
    if (!(m && typeof m.name === 'string' && m.name.trim() && Array.isArray(m.items) && m.items.length)) errors.push(`meals[${i}]: needs a name and items`);
    else m.items.forEach((it, j) => { if (!(it && it.name && isNum(it.kcal) && isNum(it.protein))) errors.push(`meals[${i}].items[${j}]: needs name, kcal, protein`); });
  });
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
// extra: entries made elsewhere, e.g. habitFoodEntries() below
// On a day Apple Health has food (MyFitnessPal → Health → the sync shortcut → days[date].nutrition), that day's total
// is MyFitnessPal's PLUS whatever you log here (a photo of something MyFitnessPal doesn't have). Only food from ticked
// habits (shakes, supplements) is left out that day, since those are logged in MyFitnessPal and would count twice.
export function allFoodEntries(food, log, extra = []){
  const fromHealth = healthFoodEntries(log), hd = new Set(fromHealth.map(e => e.date));
  return sortEntries([...normFood(food).entries, ...legacyFoodEntries(log), ...extra].filter(e => !(e.fromHabit && hd.has(e.date))).concat(fromHealth));
}
export function healthFoodEntries(log){
  const out = [];
  for (const [date, day] of Object.entries(log?.days || {})){
    // the MyFitnessPal diary page (day.mfp, read by the sync) wins over Apple Health: MyFitnessPal passes edits to
    // Health late, so Health can hold an older version of a meal
    const diary = Array.isArray(day?.mfp?.items) ? day.mfp.items.filter(x => x && x.name && isNum(x.kcal)) : [];
    const n = day?.nutrition;
    if (!validDate(date) || (!diary.length && !(n?.kcal > 0))) continue;
    const macros = x => Object.fromEntries(MACROS.filter(m => isNum(x[m])).map(m => [m, x[m]]));
    // meal by meal when the sync sent them and they add up to the day's total (Health's total wins otherwise)
    const meals = Array.isArray(n?.meals) ? n.meals.filter(x => x && isNum(x.kcal)) : [];
    const sum = meals.reduce((s, x) => s + x.kcal, 0);
    const byMeal = meals.length && Math.abs(sum - n.kcal) <= Math.max(5, n.kcal * 0.02);
    const byFood = diary.length > 0;
    const name = x => `${(MEALS.find(m => m.id === mealAt(x.time)) || {}).name || 'Meal'} · ${x.time}`;
    out.push({id: `health-${date}`, date, time: null, meal: null, source: 'apple-health', legacy: true, fromHealth: true,
      items: byFood ? diary.map(x => ({name: String(x.name), portion: [x.meal, x.portion].filter(Boolean).join(' · '), ...macros(x)}))
        : byMeal ? meals.map(x => ({name: name(x), portion: 'MyFitnessPal', ...macros(x)}))
        : [{name: 'MyFitnessPal (Apple Health)', portion: 'day total', ...macros(n)}]});
  }
  return out;
}
// Food that comes from ticking habits (habits.json):
//   habit.food    = {kcal, protein, carbs?, fat?} added for each tick, e.g. a protein shake: {"kcal": 130, "protein": 23}
//   category.food = the same for the WHOLE category on a day every habit due in it is ticked; when only some are,
//                   a share (3 of 6 ticked = half). Habits with their own food, and weekly/monthly goals, don't count.
//   food.until    = last day it counts (e.g. once shakes are logged in MyFitnessPal instead): later ticks add nothing.
// dueOn(h, k): is habit h on its schedule on day k (core.js plannedOn, Sundays included). One read-only entry per day, source 'habit'.
// versionOn(h, k): the habit as it was on day k (core.js habitOn), so a changed food amount or category doesn't rewrite past days.
export function habitFoodEntries(file, checks, dueOn, upTo, versionOn = h => h){
  const all = file?.habits || [], cats = (file?.categories || []).filter(c => c.food), out = [];
  if (!all.some(h => h.food || h.history?.some(x => x.food)) && !cats.length) return out;
  const amount = (f, share = 1) => Object.fromEntries(MACROS.filter(m => isNum(f?.[m]))
    .map(m => [m, m === 'kcal' ? Math.round(f[m] * share) : r1(f[m] * share)]));
  for (const [date, ids] of Object.entries(checks || {})){
    if (!validDate(date) || (upTo && date > upTo)) continue;
    const on = new Set(ids || []), items = [], habits = all.map(h => versionOn(h, date));
    const live = f => f && !(validDate(f.until) && date > f.until);
    for (const h of habits) if (live(h.food) && on.has(h.id)) items.push({name: h.name, portion: 'ticked ✓', ...amount(h.food)});
    for (const c of cats){
      if (!live(c.food)) continue;
      const due = habits.filter(h => h.category === c.id && !h.food && dueOn(h, date));
      const done = due.filter(h => on.has(h.id)).length;
      if (done) items.push({name: c.name, portion: `${done}/${due.length} ticked`, ...amount(c.food, done / due.length)});
    }
    if (items.length) out.push({id: `habit-${date}`, date, time: null, meal: null, source: 'habit', legacy: true, fromHabit: true, items});
  }
  return out;
}
// Holidays (habits.json settings.holidays): the day counts as HOLIDAY_KCAL eaten, or as what was logged when that is more.
// Your own number (food.json days[date].kcal) always wins. Each entry only adds the difference to what is logged, and its
// protein is unknown. Today keeps its real total until the day is over, unless you typed a number.
// Pass the result on as part of `extra`, after habitFoodEntries().
export const HOLIDAY_KCAL = 2500;
export function holidayEntries(food, log, extra, holidays, today){
  const on = Object.entries(holidays && typeof holidays === 'object' && !Array.isArray(holidays) ? holidays : {})
    .filter(([k, v]) => v === true && validDate(k) && k <= today).map(([k]) => k);
  if (!on.length) return [];
  const fd = normFood(food), out = [];
  const byDay = dailyTotals(allFoodEntries(fd, log, extra).filter(e => e.legacy || !checkFoodEntry(e).errors.length));
  for (const k of on){
    const own = fd.days[k]?.kcal, typed = isNum(own) && own > 0, have = byDay[k]?.kcal || 0;
    if (!typed && (k === today || have >= HOLIDAY_KCAL)) continue;
    const total = typed ? own : HOLIDAY_KCAL;
    out.push({id: `holiday-${k}`, date: k, time: null, meal: null, source: 'holiday', legacy: true, estimated: true,
      items: [{name: typed ? 'Your number for this day' : 'Holiday estimate', portion: `${total} kcal in total`, kcal: Math.round(total - have), protein: 0}]});
  }
  return out;
}
// kg: current body weight (7-day average). With targets.proteinPerKg the protein target follows it,
// like a cut sheet's ">128 g" goal that steps down as you lose weight.
// targets.byDay overrides some macros on a weekday, e.g. {"sun": {"kcal": 2450, "carbs": 270}} for a higher
// Sunday. Pass the date to get that day's targets; without a date you get the base (Mon–Sat) targets.
export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
export function targetsOf(food, log, kg, date){
  const base = normFood(food).targets, wd = date && validDate(date) ? WEEKDAYS[new Date(date + 'T00:00:00Z').getUTCDay()] : null;
  const over = wd && base.byDay && typeof base.byDay[wd] === 'object' ? base.byDay[wd] : {};
  const t = {...(log?.goals || {}), ...base, ...over};
  const out = Object.fromEntries(MACROS.filter(m => isNum(t[m]) && t[m] > 0).map(m => [m, t[m]]));
  if (isNum(t.proteinPerKg) && t.proteinPerKg > 0 && isNum(kg)) out.protein = Math.round(t.proteinPerKg * kg);
  return out;
}
export function entryTotals(e){
  const t = {kcal: 0, protein: 0, carbs: 0, fat: 0, grams: 0, price: 0, partial: false};
  for (const it of e.items || []){
    for (const m of MACROS) t[m] += +it[m] || 0;
    t.grams += +it.grams || 0; t.price += +it.price || 0;
    if (it.carbs == null || it.fat == null) t.partial = true;      // carbs/fat unknown for some items
  }
  return t;
}
export function sumTotals(entries){
  const t = {kcal: 0, protein: 0, carbs: 0, fat: 0, grams: 0, price: 0, partial: false, entries: 0, estimated: false};
  for (const e of entries){ const x = entryTotals(e); for (const k of [...MACROS, 'grams', 'price']) t[k] += x[k]; t.partial ||= x.partial; t.estimated ||= !!e.estimated; t.entries++; }
  return t;
}
// { date: totals } for days that have at least one entry (a day with nothing logged is missing, not zero)
export function dailyTotals(entries){
  const by = {};
  for (const e of entries) (by[e.date] ??= []).push(e);
  return Object.fromEntries(Object.entries(by).map(([k, list]) => [k, sumTotals(list)]));
}
// fat mass in kg from a weigh-in with body fat % (null without one)
export const fatKg = w => isNum(w?.bodyFat) && isNum(w?.kg) ? r1(w.kg * w.bodyFat / 100) : null;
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

/* ---------- cut: a diet phase with a day counter and a weekly weigh-in table ---------- */
const DAY = 864e5, ms = k => Date.parse(k + 'T00:00:00Z');
export const addDaysKey = (k, n) => new Date(ms(k) + n * DAY).toISOString().slice(0, 10);
// 7-day average weight on date k (latest weigh-in on or before k), or null
export function weightOn(series, k){
  const s = withMovingAvg(series.filter(p => p.date <= k));
  return s.length ? s.at(-1).avg : null;
}
export function cutDay(food, k){
  const c = normFood(food).cut;
  if (!c || !validDate(c.start) || k < c.start) return null;
  const n = Math.round((ms(k) - ms(c.start)) / DAY) + 1, of = c.days || 100;
  return {n, of, done: n > of, start: c.start, name: c.name || `${of}-day cut`};
}
// one row per week of the cut: week 0 = the start, then each 7 days. Weight is the mean of that week's
// weigh-ins (= the weigh-in if you weigh weekly); loss compares it with the last week that had one, and is
// negative for a gain. Averages only count days with food logged.
export function cutWeeks(food, log, weight, today, extra = []){
  food = normFood(food);
  const c = food.cut; if (!c || !validDate(c.start)) return [];
  const series = weightSeries(weight, log), byDay = dailyTotals(allFoodEntries(food, log, extra));
  const startKg = isNum(c.startKg) ? c.startKg : (series.filter(p => p.date <= c.start).at(-1) || series.find(p => p.date >= c.start && p.date < addDaysKey(c.start, 7)))?.kg ?? null;
  const rows = [{week: 0, from: c.start, to: c.start, kg: startKg, loss: null, total: 0, notes: [],
    proteinTarget: targetsOf(food, log, startKg).protein ?? null}];
  const last = today < c.start ? c.start : today;
  for (let w = 1; addDaysKey(c.start, (w - 1) * 7) <= last; w++){
    const from = addDaysKey(c.start, (w - 1) * 7), to = addDaysKey(c.start, w * 7 - 1), end = to < last ? to : last;
    const inWeek = series.filter(p => p.date >= from && p.date <= end && p.date !== c.start);   // the start-day weigh-in is week 0
    const kg = inWeek.length ? inWeek.reduce((a, p) => a + p.kg, 0) / inWeek.length : null;   // the week's mean weigh-in
    const days = Object.keys(byDay).filter(k => k >= from && k <= end).sort();
    const avg = (f, list = days) => list.length ? list.reduce((a, k) => a + byDay[k][f], 0) / list.length : null;
    const pDays = days.filter(k => !byDay[k].estimated);        // protein is unknown on an estimated holiday
    const prev = [...rows].reverse().find(r => r.kg != null);
    const notes = Object.entries(food.days).filter(([k, v]) => k >= from && k <= end && (v.note || v.label === 'Event')).map(([, v]) => v.note || v.label);
    rows.push({week: w, from, to, partial: end < to, kg: kg == null ? null : r1(kg), loss: kg != null && prev?.kg != null ? r1(prev.kg - kg) : null,
      total: kg != null && startKg != null ? r1(startKg - kg) : null, days: days.length,
      kcal: days.length ? Math.round(avg('kcal')) : null, protein: pDays.length ? Math.round(avg('protein', pDays)) : null,
      spend: days.length ? Math.round(days.reduce((a, k) => a + byDay[k].price, 0)) : null,
      proteinTarget: targetsOf(food, log, kg ?? weightOn(series, end)).protein ?? null, notes});
  }
  return rows;
}
/* ---------- daily tracker + progress: ONE engine for the app, the Excel export and push alerts ---------- */
const WD = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const avgOf = xs => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
// One row per day, newest first, like the cut sheet: weight, calories vs target, protein met, burn, deficit,
// steps, workout. A day only counts as "logged" when it has food besides ticked habits (shakes, supplements):
// shakes alone would show a fake 2,000 kcal deficit. extra = habitFoodEntries(); from = first day to show.
export function dailyTracker({food, log, weight, extra = [], today, from, max = 400}){
  const fd = normFood(food), series = weightSeries(weight, log);
  const entries = allFoodEntries(fd, log, extra).filter(e => e.legacy || !checkFoodEntry(e).errors.length);
  const byDay = dailyTotals(entries), real = new Set(entries.filter(e => !e.fromHabit).map(e => e.date));
  const days = log?.days || {};
  from ??= [fd.cut?.start, ...Object.keys(byDay), ...series.map(w => w.date), ...Object.keys(days)].filter(k => k && validDate(k) && k <= today).sort()[0];
  const rows = [], protein0 = t => t ? r1(t.protein) : null;
  if (!from) return rows;
  for (let k = today; k >= from && rows.length < max; k = addDaysKey(k, -1)){
    const t = byDay[k], kg7 = weightOn(series, k), g = targetsOf(fd, log, kg7, k), w = series.find(x => x.date === k), d = days[k] || {};
    const h = d.health, burn = h && h.restingKcal ? Math.round((h.activeKcal || 0) + h.restingKcal) : null, cd = cutDay(fd, k), di = fd.days[k] || {};
    const estimated = !!t?.estimated, short = !g.protein || protein0(t) == null || (estimated && protein0(t) < g.protein);
    const logged = real.has(k), kcal = t ? Math.round(t.kcal) : null, protein = t ? r1(t.protein) : null;
    rows.push({date: k, weekday: WD[new Date(ms(k)).getUTCDay()], cut_day: cd && !cd.done ? cd.n : null, logged, estimated,
      kg: w?.kg ?? null, kg7: w || t ? kg7 : null, body_fat: w?.bodyFat ?? null, lean_kg: w?.leanKg ?? null,
      kcal, kcal_goal: g.kcal ?? null, kcal_left: logged && g.kcal ? g.kcal - kcal : null,
      protein, protein_goal: g.protein ?? null, protein_ok: short ? null : protein >= g.protein,
      protein_met: short ? null : protein >= g.protein ? '✅ Met' : `❌ ${Math.round(g.protein - protein)} g short`,
      carbs: t && !t.partial ? r1(t.carbs) : null, fat: t && !t.partial ? r1(t.fat) : null,
      burn, resting: h?.restingKcal ?? null, deficit: burn && logged ? burn - kcal : null, steps: h?.steps ?? null,
      workout: d.session?.name || (d.workout?.length ? 'Workout' : null), label: di.label || null,
      note: [di.note, estimated ? 'holiday: calories estimated' : null, t && !logged ? 'only shakes/supplements logged' : null].filter(Boolean).join(' · ') || null,
      spend: t?.price ? r1(t.price) : null});
  }
  return rows;
}
// Weight trend and plateau. A plateau = the 7-day average hasn't dropped at least 0.2 kg in 14 days, with
// enough weigh-ins to trust it (4+ in the last 14 days, and data going back 14+ days). Water and salt move the
// scale ±1 kg day to day, so single weigh-ins are never compared.
export function weightTrend(weight, log, today){
  const pts = withMovingAvg(weightSeries(weight, log).filter(p => p.date <= today));
  const out = {last: pts.at(-1) || null, avg: null, change14: null, ratePerWeek: null, plateau: false, gaining: false, enough: false,
    weighIns14: pts.filter(p => p.date > addDaysKey(today, -14)).length, fatChange28: null, leanChange28: null};
  if (!pts.length) return out;
  const avgAt = k => { const w = pts.filter(p => p.date <= k && p.date > addDaysKey(k, -7)); return w.length ? avgOf(w.map(p => p.kg)) : null; };
  out.avg = r1(avgAt(today) ?? pts.at(-1).avg);
  const then = avgAt(addDaysKey(today, -14));
  out.enough = then != null && out.weighIns14 >= 4 && avgAt(today) != null;
  if (then != null && avgAt(today) != null){
    out.change14 = r1(avgAt(today) - then);
    out.ratePerWeek = r1(out.change14 / 2);
  }
  if (out.enough){ out.plateau = out.change14 > -0.2 && out.change14 <= 0.3; out.gaining = out.change14 > 0.3; }
  // body composition over ~4 weeks (smart scale): fat kg and lean kg change
  const bc = pts.filter(p => isNum(p.bodyFat));
  const old = bc.filter(p => p.date <= addDaysKey(today, -21)).at(-1), now = bc.at(-1);
  if (old && now && now.date > old.date){
    out.fatChange28 = r1(now.kg * now.bodyFat / 100 - old.kg * old.bodyFat / 100);
    if (isNum(now.leanKg) && isNum(old.leanKg)) out.leanChange28 = r1(now.leanKg - old.leanKg);
  }
  return out;
}
// What matters this week, in order: plateau or too-fast loss first, then the habits that drive it
// (logging, calories, protein, steps, training). Returns {trend, week, tips:[{level, text}]}.
export function progressReport({food, log, weight, extra = [], today}){
  const rows = dailyTracker({food, log, weight, extra, today, from: addDaysKey(today, -6)});
  const done = rows.filter(r => r.date < today || r.logged);          // today counts once food is logged
  const logged = done.filter(r => r.logged), plogged = logged.filter(r => !r.estimated || r.protein_ok), trend = weightTrend(weight, log, today);
  const g = targetsOf(food, log, trend.avg);
  // weekly view: the average of each logged day's own target (a higher Sunday counts on Sundays only)
  const goalKcal = logged.filter(r => r.kcal_goal).length ? Math.round(avgOf(logged.filter(r => r.kcal_goal).map(r => r.kcal_goal)))
    : (rows.some(r => r.kcal_goal) ? Math.round(avgOf(rows.filter(r => r.kcal_goal).map(r => r.kcal_goal))) : g.kcal ?? null);
  const week = {logged: logged.length, of: rows.length, kcal: logged.length ? Math.round(avgOf(logged.map(r => r.kcal))) : null, kcalGoal: goalKcal,
    proteinDays: plogged.filter(r => r.protein_ok).length, proteinOf: plogged.length, proteinGoal: g.protein ?? null,
    protein: plogged.length ? Math.round(avgOf(plogged.map(r => r.protein))) : null,
    steps: rows.some(r => r.steps != null) ? Math.round(avgOf(rows.filter(r => r.steps != null).map(r => r.steps))) : null,
    workouts: rows.filter(r => r.workout).length,
    deficit: logged.some(r => r.deficit != null) ? Math.round(avgOf(logged.filter(r => r.deficit != null).map(r => r.deficit))) : null};
  const tips = [], kg = trend.avg;
  if (trend.plateau){
    if (week.logged < 5) tips.push({level: 'warn', text: `Weight has been flat for 2 weeks, but only ${week.logged}/7 days have food logged. Log every meal for a week first: most plateaus are untracked calories.`});
    else if (week.kcalGoal && week.kcal > week.kcalGoal + 100) tips.push({level: 'warn', text: `Weight flat for 2 weeks: you're averaging ${week.kcal} kcal vs a ${week.kcalGoal} target. Getting back to target is the fix, not a lower target.`});
    else tips.push({level: 'warn', text: `Plateau: the 7-day average moved ${trend.change14 > 0 ? '+' : ''}${trend.change14} kg in 14 days while you hit your targets. ${week.kcalGoal && week.kcalGoal <= 1900 ? 'Calories are already low: add ~3,000 steps a day (or one cardio session) for 2 weeks rather than eating less, then check again.' : `Drop ${week.kcalGoal ? `to ${week.kcalGoal - 150} kcal` : '150 kcal a day'} or add ~2,500 steps a day for 2 weeks, then check again.`}`});
  } else if (trend.gaining) tips.push({level: 'warn', text: `The 7-day average is up ${trend.change14} kg in 14 days. Check the logged days against the target, and weekends.`});
  else if (trend.enough && kg && trend.ratePerWeek != null && -trend.ratePerWeek > kg * 0.01)
    tips.push({level: 'warn', text: `Losing ${-trend.ratePerWeek} kg a week: faster than 1% of body weight risks muscle. Add 100–200 kcal, mostly protein or carbs around training.`});
  else if (trend.enough && trend.ratePerWeek != null && trend.ratePerWeek <= -0.2) tips.push({level: 'good', text: `On track: ${-trend.ratePerWeek} kg a week. Keep everything the same.`});
  if (!trend.plateau && week.logged < 5) tips.push({level: 'info', text: `Food logged on ${week.logged}/7 days. Calories and protein below are only as good as the logging: aim for every day, even rough.`});
  if (!trend.enough) tips.push({level: 'info', text: `Weigh in daily, same time, after the bathroom (${trend.weighIns14}/14 days so far). The 7-day average needs 2 weeks of weigh-ins to spot a plateau.`});
  if (trend.leanChange28 != null && trend.leanChange28 < -1) tips.push({level: 'warn', text: `Lean mass is down ${-trend.leanChange28} kg in 4 weeks (scale estimate). Keep protein at target and keep lifting heavy.`});
  if (week.proteinGoal && week.proteinOf && week.proteinDays < Math.min(5, week.proteinOf)) tips.push({level: 'warn', text: `Protein hit on ${week.proteinDays}/${week.proteinOf} logged days (avg ${week.protein} g vs ${week.proteinGoal} g). This protects muscle on a cut: add a shake or 150 g chicken/paneer.`});
  if (week.steps != null && week.steps < 8000) tips.push({level: 'info', text: `Steps average ${week.steps.toLocaleString('en-US')}/day. 8–10k is the cheapest extra deficit.`});
  if (week.workouts < 3) tips.push({level: 'info', text: `${week.workouts} workout${week.workouts === 1 ? '' : 's'} in 7 days. 3–4 strength sessions keep the weight you lose coming from fat.`});
  if (!tips.some(t => t.level === 'warn') && week.logged >= 5 && week.proteinDays >= 5) tips.push({level: 'good', text: 'Logging, protein and training are all on point this week.'});
  return {trend, week, tips};
}
// One month: calories burned (Apple Watch) against eaten, and what that should mean on the scale. Only finished days with
// both numbers count; every other day is listed with the reason (`skip`), so the totals can be checked by hand.
// A day whose resting energy is under 75% of the usual means the watch was off for part of it: its burn is too low to use.
export const KCAL_PER_KG = 7700;
export function monthReport({food, log, weight, extra = [], today, month}){
  const first = `${month}-01`, last = addDaysKey(addDaysKey(first, 31).slice(0, 7) + '-01', -1);
  const yesterday = addDaysKey(today, -1), end = last < yesterday ? last : yesterday;
  const rest = Object.entries(log?.days || {}).filter(([k, d]) => k <= yesterday && isNum(d?.health?.restingKcal)).map(([, d]) => d.health.restingKcal).sort((a, b) => a - b);
  const usual = rest.length >= 5 ? rest[Math.floor(rest.length / 2)] : null;
  const days = end < first ? [] : dailyTracker({food, log, weight, extra, today: end, from: first, max: 31}).map(r => ({...r, skip:
    r.burn == null ? 'no watch data' : usual && r.resting < usual * .75 ? 'watch data incomplete' : !r.logged ? 'no food logged'
      : !r.estimated && r.kcal_goal && r.kcal < r.kcal_goal * .4 ? 'food looks part logged' : null}));
  const used = days.filter(r => !r.skip), sum = f => used.reduce((a, r) => a + r[f], 0), n = used.length;
  const out = {month, days, used: n, of: days.length, estimated: used.filter(r => r.estimated).length, partial: end < last,
    burned: sum('burn'), eaten: sum('kcal'), deficit: sum('deficit'), kgFromCalories: Math.round(sum('deficit') / KCAL_PER_KG * 10) / 10,
    avgBurned: n ? Math.round(sum('burn') / n) : null, avgEaten: n ? Math.round(sum('kcal') / n) : null, scale: null};
  // the scale: average of the first week of weigh-ins against the last week, so one heavy morning doesn't decide it
  const pts = weightSeries(weight, log).filter(p => p.date >= first && p.date <= end), mean = (list, f) => avgOf(list.map(f));
  if (pts.length){
    const a = pts.filter(p => p.date < addDaysKey(pts[0].date, 7)), z = pts.filter(p => p.date > addDaysKey(pts.at(-1).date, -7) && !a.includes(p));
    const span = z.length ? Math.round(mean(z, p => ms(p.date) / DAY) - mean(a, p => ms(p.date) / DAY)) : 0;
    if (span >= 7){
      const change = mean(z, p => p.kg) - mean(a, p => p.kg);
      out.scale = {from: r1(mean(a, p => p.kg)), to: r1(mean(z, p => p.kg)), change: r1(change), span,
        expected: n ? r1(-(out.deficit / n) * span / KCAL_PER_KG) : null,
        realBurn: n >= 7 && span >= 14 ? Math.round((out.avgEaten - change * KCAL_PER_KG / span) / 10) * 10 : null};
    }
  }
  return out;
}
// what's left today: kcal remaining (negative = over), protein met or not
export function dayStatus(totals, targets){
  return {kcalLeft: targets.kcal ? Math.round(targets.kcal - totals.kcal) : null,
    proteinMet: targets.protein ? totals.protein >= targets.protein : null,
    proteinToGo: targets.protein ? Math.max(0, Math.round(targets.protein - totals.protein)) : null};
}

// ---- AI relay: no API key. The app hands any chat AI (Claude, ChatGPT, Gemini app) a prompt, the AI answers
// with one JSON block, the user pastes it back; we parse and validate it like any other entry.
// ctx.ask false: no questions back (Google, automatic photo estimate); ctx.photo: a photo is attached.
export function aiPrompt(desc = '', ctx = {}){
  const photo = ctx.photo || !desc, ask = ctx.ask !== false;
  return [
    `Estimate the nutrition of this meal${desc ? `: "${desc}"` : ''}${photo ? ' (photo attached)' : ''}.${photo ? '' : ' If I attached a photo, use it.'}`,
    'Assume Indian home/restaurant portions unless I say otherwise (katori ≈ 150 g). If something that changes the total by 100+ kcal is unclear (portion, oil/ghee, fried vs grilled, sugar), ' +
      (ask ? 'ask me up to 3 short questions first.' : 'do not ask: pick the most likely, say so in "note" and lower "confidence".'),
    ctx.kcalLeft != null ? `For context, I have ${ctx.kcalLeft} kcal left today.` : '',
    (ask ? 'Then reply' : 'Reply') + ' with ONLY one JSON code block, numbers for the amount actually eaten (not per 100 g):',
    '{"source":"photo or text","confidence":"high|medium|low","note":"what you assumed","items":[{"name":"Dal","grams":150,"portion":"1 katori","kcal":0,"protein":0,"carbs":0,"fat":0}]}'
  ].filter(Boolean).join('\n');
}
// first message of a chat kept for food photos: after it, a photo alone is enough
// (one meal, or all meals of a day in one message: each item names its meal, splitMeals() below sorts them)
export function photoChatIntro(){
  return `You are my food log. In this chat I only send photos of what I ate: one meal, or all the meals of one day together.

For every message of mine, follow these rules:
1. Count only the photos in that message. Never add food from earlier messages.
2. List each food separately (rice, dal, chicken, chutney, drink).
3. If two photos show the same plate, count it once. If a photo shows leftovers, subtract them.
4. Set "meal" to breakfast, lunch, snack or dinner. Use my words if I name the meal, otherwise judge from the food and the photo order.
5. Assume Indian home or restaurant portions (1 katori = 150 g). Include cooking oil, ghee and sugar in the numbers.
6. If I write a weight or amount, use it exactly.
7. Do not ask questions. Pick the most likely answer, explain it in "note", and lower "confidence" if you are unsure.
8. Numbers are for the amount I ate, not per 100 g. Check that kcal is close to 4 x protein + 4 x carbs + 9 x fat.

Reply with ONLY one JSON code block in exactly this format, with no other text and no totals:

{"source":"photo","confidence":"high|medium|low","note":"what you assumed","items":[{"meal":"lunch","name":"Dal","grams":150,"portion":"1 katori","kcal":150,"protein":8,"carbs":20,"fat":4}]}

If you understand, reply only: Ready`;
}
// a pasted reply → one entry per meal, in the order of the day. Items without a meal go to `chosen`. When the whole reply is
// one meal, `fixed` (the meal was picked by hand) wins over what the AI guessed.
export function splitMeals(items, chosen, fixed = false){
  const of = i => i.meal || chosen, names = [...new Set(items.map(of))];
  if (names.length === 1 && fixed) names[0] = chosen;
  return MEALS.filter(m => names.includes(m.id)).map(m => ({meal: m.id,
    items: items.filter(i => names.length === 1 || of(i) === m.id).map(({meal, ...i}) => i)}));
}
// pull the first JSON object/array out of an AI reply (code fences, smart quotes, trailing commas tolerated)
export function extractJSON(text){
  const s = String(text || '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fence ? fence[1] : s;
  const a = body.search(/[{[]/);
  if (a < 0) return {error: 'no JSON found in the reply — ask the AI to "reply with only the JSON block"'};
  const open = body[a], close = open === '{' ? '}' : ']';
  let depth = 0, end = -1, inStr = false;
  for (let i = a; i < body.length; i++){
    const ch = body[i];
    if (inStr){ if (ch === '\\') i++; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true; else if (ch === open) depth++; else if (ch === close && !--depth){ end = i; break; }
  }
  if (end < 0) return {error: 'the JSON in the reply is cut off — copy the whole block'};
  try { return {value: JSON.parse(body.slice(a, end + 1).replace(/,\s*([}\]])/g, '$1'))}; }
  catch (e) { return {error: 'the reply’s JSON is not valid: ' + e.message}; }
}
export function parseAIReply(text){
  const {value, error} = extractJSON(text);
  if (error) return {errors: [error]};
  let v = value;
  if (Array.isArray(v)) v = {items: v};
  if (!v || typeof v !== 'object') return {errors: ['the reply has no items']};
  if (Array.isArray(v.meals)) v = {...v, items: v.meals.flatMap(m => (Array.isArray(m?.items) ? m.items : []).map(i => ({meal: m.meal || m.name, ...i})))};
  const num = x => typeof x === 'string' ? parseFloat(x) : x;
  const items = (Array.isArray(v.items) ? v.items : []).map(i => {
    const o = {name: String(i?.name || '').trim()};
    for (const k of ['grams', 'kcal', 'protein', 'carbs', 'fat', 'price']){ const n = num(i?.[k]); if (isNum(n)) o[k] = k === 'kcal' || k === 'grams' ? Math.round(n) : r1(n); }
    if (i?.portion) o.portion = String(i.portion);
    const meal = String(i?.meal || '').trim().toLowerCase().replace(/^snacks$/, 'snack');
    if (MEALS.some(m => m.id === meal)) o.meal = meal;
    return o;
  });
  const out = {source: v.source === 'photo' ? 'photo' : 'text', confidence: ['high', 'medium', 'low'].includes(v.confidence) ? v.confidence : 'medium',
    ...(v.note ? {note: String(v.note)} : {}), items};
  if (!items.length) return {...out, errors: ['the reply has no items']};
  // the question's own example pasted back instead of the answer
  if (v.note === 'what you assumed' && (String(v.confidence).includes('|') || items.every(i => !i.kcal))) return {...out, errors: ['this is the question for the AI, not its answer — send it to the AI, then copy its reply']};
  const c = checkFoodEntry({id: 'ai-check', date: '2026-01-01', time: '12:00', meal: 'lunch', ...out});
  return {...out, errors: c.errors, warnings: c.warnings};
}

// ---- workout screenshot relay (Trainerize or any fitness app): same idea as food, no API key
export function workoutPrompt(){
  return [
    'Read the workout in the attached screenshot(s) (Trainerize or another fitness app) and list exactly what was done. Do not invent sets that are not shown.',
    'Use kg (convert lb × 0.4536). For bodyweight or timed sets, leave kg null and put the reps (or seconds) in reps.',
    'Reply with ONLY one JSON code block:',
    '{"name":"Leg Day","start":"06:27","minutes":73,"rpe":5,"exercises":[{"name":"Smith Machine Back Squat","sets":[{"reps":10,"kg":40},{"reps":8,"kg":45}]}]}'
  ].join('\n');
}
export function parseWorkoutReply(text){
  const {value, error} = extractJSON(text);
  if (error) return {errors: [error]};
  const v = Array.isArray(value) ? {exercises: value} : value || {};
  const errors = [], n = x => { const y = typeof x === 'string' ? parseFloat(x) : x; return isNum(y) ? y : null; };
  const exercises = (Array.isArray(v.exercises) ? v.exercises : []).map((e, i) => {
    const name = String(e?.name || '').trim(), label = name || `exercise ${i + 1}`;
    if (!name) errors.push(`${label}: needs a name`);
    const sets = (Array.isArray(e?.sets) ? e.sets : []).map((st, j) => {
      const reps = n(st?.reps), kg = n(st?.kg);
      if (reps != null && !(reps >= 0 && reps <= 1000)) errors.push(`${label} set ${j + 1}: reps look wrong`);
      if (kg != null && !(kg >= 0 && kg <= 500)) errors.push(`${label} set ${j + 1}: ${kg} kg looks wrong (lb not converted?)`);
      return {reps: reps == null ? null : Math.round(reps), kg: kg == null ? null : r1(kg)};
    });
    if (!sets.length) errors.push(`${label}: no sets`);
    return {name, sets};
  });
  if (!exercises.length) errors.push('no exercises in the reply');
  const session = {source: 'trainerize'};
  if (v.name) session.name = String(v.name).slice(0, 80);
  if (/^\d{1,2}:\d{2}$/.test(v.start || '')) session.start = String(v.start).padStart(5, '0');
  const m = n(v.minutes); if (m != null && m > 0 && m < 600) session.minutes = Math.round(m);
  const rpe = n(v.rpe); if (rpe != null && rpe >= 1 && rpe <= 10) session.rpe = r1(rpe);
  return {exercises, session, errors};
}
