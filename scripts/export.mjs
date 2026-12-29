// Turns habits.json + checks.json into an Excel workbook and a SQLite database for stats.
// Usage: node scripts/export.mjs <habits.json> <checks.json> <out dir> [log.json]
// food.json and weight.json are read from the same folder as checks.json (missing files = no entries).
// Writes <out>/habit-rings.xlsx and <out>/habit-rings.db. Prints counts only (CI logs are public).
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import ExcelJS from 'exceljs';
import {
  kind, isGoal, isCycle, scheduled, plannedOn, isBonus, bonusOn, bonusPoints, partOf, repeatLabel, cyclesBetween, leadOf, CYCLES,
  addDays, weekStart, monthStart, DAYS, parseKey,
  useHolidays, isHoliday, currentStreak, bestStreak, restoreRules, restoreLedger, habitOn,
} from '../core.js';
import { dailyTracker, progressReport, weightTrend, fatKg, habitFoodEntries, holidayEntries, monthReport, allFoodEntries, entryTotals, dailyTotals, targetsOf, weightSeries, withMovingAvg, checkFoodEntry, r1, weightOn, cutDay, cutWeeks, dayStatus, normFood } from '../food.js';

const [habitsPath, checksPath, outDir, logArg] = process.argv.slice(2);
if (!outDir) { console.error('usage: node scripts/export.mjs habits.json checks.json outdir'); process.exit(2); }
const data = JSON.parse(fs.readFileSync(habitsPath, 'utf8'));
const checks = fs.existsSync(checksPath) ? JSON.parse(fs.readFileSync(checksPath, 'utf8') || '{}') : {};
const logPath = logArg || path.join(path.dirname(checksPath), 'log.json');
const L = fs.existsSync(logPath) ? JSON.parse(fs.readFileSync(logPath, 'utf8') || '{}') : {};
const readOpt = f => { const p = path.join(path.dirname(checksPath), f); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8') || 'null') : null; };
const FOOD = readOpt('food.json'), WEIGHT = readOpt('weight.json'), RESTORES = readOpt('restores.json') || {};
const tz = data.settings?.timezone || 'UTC';
const TODAY = process.env.TODAY || new Intl.DateTimeFormat('en-CA', {timeZone: tz}).format(new Date());

useHolidays(data.settings);
const cats = data.categories || [];
const catName = id => cats.find(c => c.id === id)?.name || 'Other';
const habits = (data.habits || []).filter(h => h.name);
const ticked = (k, id) => (checks[k] || []).includes(id);
const restored = (k, id) => (RESTORES[k] || []).includes(id);
const kept = (k, id) => ticked(k, id) || restored(k, id);   // streaks only: a restore keeps a missed day
const first = [...habits.map(h => h.start).filter(Boolean), ...Object.keys(checks)].sort()[0] || TODAY;
const days = []; for (let k = first; k <= TODAY; k = addDays(k, 1)) days.push(k);
const pct = (d, t) => t ? Math.round(d / t * 1000) / 1000 : null;

/* ---------- rows ---------- */
// one row per scheduled (daily-ring) habit per day
const log = [];
for (const k of days) for (const h of habits) if (scheduled(h, k))
  log.push({date: k, weekday: DAYS[parseKey(k).getDay()], habit_id: h.id, habit: h.name, category: catName(habitOn(h, k).category),   // category as it was that day
    routine: partOf(h), done: ticked(k, h.id) ? 1 : 0,
    status: ticked(k, h.id) ? 'done' : k === TODAY ? 'pending' : 'missed'});     // today isn't over until midnight

// nice-to-have habits: one row per tick, never 'missed'
const bonus = [];
for (const k of days) for (const h of habits) if (bonusOn(h, k) && ticked(k, h.id))
  bonus.push({date: k, weekday: DAYS[parseKey(k).getDay()], habit_id: h.id, habit: h.name, category: catName(habitOn(h, k).category), points: bonusPoints(habitOn(h, k))});
const pointsOn = k => bonus.filter(b => b.date === k).reduce((a, b) => a + b.points, 0);
const pointsSince = k => bonus.filter(b => b.date >= k).reduce((a, b) => a + b.points, 0);

const daily = days.map(k => {
  const r = log.filter(x => x.date === k), done = r.filter(x => x.done).length;
  return {date: k, weekday: DAYS[parseKey(k).getDay()], done, total: r.length, pct: pct(done, r.length), bonus_points: pointsOn(k), holiday: isHoliday(k) ? 'Holiday' : null};
});

const catDaily = [];
for (const k of days) for (const c of [...new Set(log.filter(x => x.date === k).map(x => x.category))]) {
  const r = log.filter(x => x.date === k && x.category === c), done = r.filter(x => x.done).length;
  catDaily.push({date: k, category: c, done, total: r.length, pct: pct(done, r.length)});
}

const since = n => addDays(TODAY, -(n - 1));
const settled = rows => rows.filter(x => x.status !== 'pending');
const habitStats = habits.filter(h => !isBonus(h)).map(h => {
  const r = log.filter(x => x.habit_id === h.id);
  const rate = rr => { rr = settled(rr); return pct(rr.filter(x => x.done).length, rr.length); };
  const cur = currentStreak(h, TODAY, kept, TODAY), best = bestStreak(h, TODAY, kept);   // Sundays and holidays skipped, restores count
  const lastDone = Object.keys(checks).filter(k => ticked(k, h.id)).sort().pop() || null;
  return {habit_id: h.id, habit: h.name, category: catName(h.category), kind: kind(h), repeat: repeatLabel(h),
    routine: isGoal(h) || isCycle(h) ? null : partOf(h), start: h.start || null, end: h.end || null,
    scheduled: r.length, done: r.filter(x => x.done).length, rate: rate(r),
    rate_7d: rate(r.filter(x => x.date >= since(7))), rate_30d: rate(r.filter(x => x.date >= since(30))),
    current_streak: cur, best_streak: best, last_done: lastDone};
});

// weekly / monthly goals
const goals = [];
for (const h of habits.filter(isGoal)) {
  const weekly = kind(h) === 'weekly';
  const periods = [...new Set(days.filter(k => !(h.start && k < h.start) && !(h.end && k > h.end)).map(k => weekly ? weekStart(k) : monthStart(k)))];
  for (const p of periods) {
    const done = days.filter(k => (weekly ? weekStart(k) : monthStart(k)) === p && ticked(k, h.id)).length;
    const v = habitOn(h, p), target = weekly ? v.perWeek : v.perMonth;      // the goal that applied in that period
    goals.push({period: weekly ? 'week of ' + p : p.slice(0, 7), habit_id: h.id, habit: h.name, category: catName(h.category),
      target, done, met: done >= target ? 1 : 0});
  }
}

// recurring tasks: one row per cycle due so far (and the next upcoming one)
const tasks = [];
for (const h of habits.filter(isCycle)) {
  if (!h.due) continue;
  const cs = cyclesBetween(h, h.start || first, addDays(TODAY, leadOf(h) + (CYCLES[h.every].days || 400)));
  for (const c of cs) {
    if (c.open > TODAY && tasks.some(t => t.habit_id === h.id && t.status === 'upcoming')) continue;
    const done = (h.done || []).includes(c.due);
    const status = done ? 'done' : c.close < TODAY ? 'missed' : c.open <= TODAY ? 'open' : 'upcoming';
    tasks.push({habit_id: h.id, task: h.name, category: catName(h.category), every: CYCLES[h.every].short,
      due: c.due, window_opens: c.open, window_closes: c.close, status});
  }
}

// daily log (food, workout, work, weight)
const logDays = Object.entries(L.days || {}).filter(([k]) => k <= TODAY).sort((a, b) => a[0].localeCompare(b[0]));
const sets = [], work = [], healthRows = [];
// food & weight: food.json / weight.json, with older log.json entries underneath (source 'legacy' / 'log')
const targets = targetsOf(FOOD, L);
const habitFood = habitFoodEntries(data, checks, plannedOn, TODAY, habitOn);     // protein shakes & supplements ticked
habitFood.push(...holidayEntries(FOOD, L, habitFood, data.settings?.holidays, TODAY));      // holidays without (all) their food logged
const foodEntries = allFoodEntries(FOOD, L, habitFood).filter(e => e.date <= TODAY), foodItems = [], foodRows = [];
let skipped = 0;
for (const e of foodEntries) {
  if (!e.legacy && checkFoodEntry(e).errors.length) { skipped++; continue; }     // never let one bad entry break the export
  const t = entryTotals(e), wd = DAYS[parseKey(e.date).getDay()];
  foodRows.push({id: e.id, date: e.date, weekday: wd, time: e.time || null, meal: e.meal || null, source: e.source, confidence: e.confidence || null,
    note: e.note || null, items: e.items.length, grams: t.grams || null, kcal: Math.round(t.kcal), protein: r1(t.protein),
    carbs: t.partial ? null : r1(t.carbs), fat: t.partial ? null : r1(t.fat), price: t.price ? r1(t.price) : null});
  e.items.forEach((it, i) => foodItems.push({entry_id: e.id, date: e.date, weekday: wd, time: e.time || null, meal: e.meal || null, item: i + 1,
    food: it.name, grams: it.grams ?? null, portion: it.portion || null, kcal: it.kcal ?? null, protein: it.protein ?? null,
    carbs: it.carbs ?? null, fat: it.fat ?? null, price: it.price ?? null, source: e.source, confidence: e.confidence || null}));
}
const byDay = dailyTotals(foodEntries.filter(e => e.legacy || !checkFoodEntry(e).errors.length));
const wSeries = weightSeries(WEIGHT, L), dayInfo = normFood(FOOD).days;
// targets are per day: with targets.proteinPerKg the protein goal follows that day's 7-day average weight
const nutrition = Object.entries(byDay).sort((a, b) => a[0].localeCompare(b[0])).map(([k, t]) => {
  const g = targetsOf(FOOD, L, weightOn(wSeries, k), k), st = dayStatus(t, g), cd = cutDay(FOOD, k), di = dayInfo[k] || {};
  return {date: k, weekday: DAYS[parseKey(k).getDay()], cut_day: cd && !cd.done ? cd.n : null, label: di.label || null, note: di.note || null,
    kcal: Math.round(t.kcal), protein: r1(t.protein), carbs: t.partial ? null : r1(t.carbs), fat: t.partial ? null : r1(t.fat),
    kcal_goal: g.kcal ?? null, protein_goal: g.protein ?? null, carbs_goal: g.carbs ?? null, fat_goal: g.fat ?? null,
    kcal_pct: g.kcal ? Math.round(t.kcal / g.kcal * 1000) / 1000 : null, kcal_remaining: st.kcalLeft,
    protein_met: st.proteinMet == null ? null : st.proteinMet ? 1 : 0, spend: t.price ? r1(t.price) : null, entries: t.entries,
    low_confidence: foodEntries.filter(e => e.date === k && e.confidence === 'low').length};
});
const cutWeekly = cutWeeks(FOOD, L, WEIGHT, TODAY, habitFood).map(w => ({week: w.week, from: w.from || null, to: w.to || null, partial: w.partial ? 1 : 0,
  kg: w.kg ?? null, loss: w.loss ?? null, total_loss: w.total ?? null, days_logged: w.days ?? null, avg_kcal: w.kcal ?? null,
  avg_protein: w.protein ?? null, protein_goal: w.proteinTarget ?? null, spend: w.spend ?? null, notes: (w.notes || []).join('; ') || null}));
const weight = withMovingAvg(weightSeries(WEIGHT, L).filter(w => w.date <= TODAY)).map(w => ({date: w.date, weekday: DAYS[parseKey(w.date).getDay()],
  kg: w.kg, avg_7d: w.avg, body_fat_pct: w.bodyFat ?? null, fat_kg: fatKg(w), lean_kg: w.leanKg ?? null, bmi: w.bmi ?? null,
  time: w.time || null, source: w.source || null, note: w.note || null}));
const cardio = [];
for (const [k, d] of logDays) {
  const wd = DAYS[parseKey(k).getDay()];
  (d.workout || []).forEach(e => e.sets.forEach((st, i) => sets.push({date: k, weekday: wd, exercise: e.name, set: i + 1,
    reps: st.reps ?? null, kg: st.kg ?? null, volume: st.reps && st.kg ? st.reps * st.kg : null})));
  (d.cardio || []).forEach(c => cardio.push({date: k, weekday: wd, name: c.name, minutes: c.minutes ?? null, km: c.km ?? null}));
  if (d.work) work.push({date: k, weekday: wd, type: d.work.type || null, hours: d.work.hours ?? null, focus: d.work.focus ?? null, notes: d.work.notes || null});
  if (d.health) { const h = d.health, burn = (h.activeKcal || 0) + (h.restingKcal || 0) || null, eaten = byDay[k] ? Math.round(byDay[k].kcal) : null;
    healthRows.push({date: k, weekday: wd, steps: h.steps ?? null, active_kcal: h.activeKcal ?? null, resting_kcal: h.restingKcal ?? null,
      total_burn: burn, exercise_min: h.exerciseMin ?? null, resting_hr: h.restingHR ?? null, kcal_eaten: eaten,
      balance: burn && eaten != null && h.restingKcal ? eaten - burn : null}); }
}
const workoutDaily = [...new Set(sets.map(s => s.date))].map(k => {
  const r = sets.filter(s => s.date === k);
  return {date: k, exercises: [...new Set(r.map(s => s.exercise))].join(', '), sets: r.length, volume: r.reduce((a, s) => a + (s.volume || 0), 0)};
});

const habitRows = habits.map(h => ({id: h.id, name: h.name, icon: h.icon || null, category: catName(h.category), kind: kind(h),
  repeat: repeatLabel(h), routine: isGoal(h) || isCycle(h) ? null : partOf(h), time: h.time || null, start: h.start || null, end: h.end || null}));

/* ---------- SQLite ---------- */
fs.mkdirSync(outDir, {recursive: true});
const dbPath = path.join(outDir, 'habit-rings.db');
fs.rmSync(dbPath, {force: true});
const db = new DatabaseSync(dbPath);
function table(name, rows, cols){
  db.exec(`CREATE TABLE ${name} (${cols.map(([c, t]) => `"${c}" ${t}`).join(', ')})`);
  const ins = db.prepare(`INSERT INTO ${name} VALUES (${cols.map(() => '?').join(',')})`);
  db.exec('BEGIN'); for (const r of rows) ins.run(...cols.map(([c]) => r[c] ?? null)); db.exec('COMMIT');
}
table('categories', cats, [['id', 'TEXT PRIMARY KEY'], ['name', 'TEXT'], ['icon', 'TEXT'], ['color', 'TEXT']]);
table('habits', habitRows, [['id', 'TEXT PRIMARY KEY'], ['name', 'TEXT'], ['icon', 'TEXT'], ['category', 'TEXT'], ['kind', 'TEXT'],
  ['repeat', 'TEXT'], ['routine', 'TEXT'], ['time', 'TEXT'], ['start', 'TEXT'], ['end', 'TEXT']]);
table('daily_log', log, [['date', 'TEXT'], ['weekday', 'TEXT'], ['habit_id', 'TEXT'], ['habit', 'TEXT'], ['category', 'TEXT'], ['routine', 'TEXT'], ['done', 'INTEGER'], ['status', 'TEXT']]);
table('daily_summary', daily, [['date', 'TEXT PRIMARY KEY'], ['weekday', 'TEXT'], ['done', 'INTEGER'], ['total', 'INTEGER'], ['pct', 'REAL'], ['bonus_points', 'INTEGER'], ['holiday', 'TEXT']]);
const ledger = restoreLedger(L.days, RESTORES, restoreRules(data.settings));
const habitName = id => habits.find(h => h.id === id)?.name || id;
const restoreRows = [...ledger.earned.map(e => ({date: e.date, weekday: DAYS[parseKey(e.date).getDay()], change: 1, what: 'earned', detail: e.rule})),
  ...ledger.spent.map(x => ({date: x.date, weekday: DAYS[parseKey(x.date).getDay()], change: -1, what: 'used', detail: habitName(x.habit), habit_id: x.habit}))]
  .sort((a, b) => a.date.localeCompare(b.date) || b.change - a.change);
{ let bal = 0; for (const r of restoreRows) r.balance = bal += r.change; }
table('streak_restores', restoreRows, [['date', 'TEXT'], ['weekday', 'TEXT'], ['change', 'INTEGER'], ['what', 'TEXT'], ['detail', 'TEXT'], ['habit_id', 'TEXT'], ['balance', 'INTEGER']]);
table('bonus', bonus, [['date', 'TEXT'], ['weekday', 'TEXT'], ['habit_id', 'TEXT'], ['habit', 'TEXT'], ['category', 'TEXT'], ['points', 'INTEGER']]);
table('category_daily', catDaily, [['date', 'TEXT'], ['category', 'TEXT'], ['done', 'INTEGER'], ['total', 'INTEGER'], ['pct', 'REAL']]);
table('habit_stats', habitStats, [['habit_id', 'TEXT PRIMARY KEY'], ['habit', 'TEXT'], ['category', 'TEXT'], ['kind', 'TEXT'], ['repeat', 'TEXT'],
  ['routine', 'TEXT'], ['start', 'TEXT'], ['end', 'TEXT'], ['scheduled', 'INTEGER'], ['done', 'INTEGER'], ['rate', 'REAL'],
  ['rate_7d', 'REAL'], ['rate_30d', 'REAL'], ['current_streak', 'INTEGER'], ['best_streak', 'INTEGER'], ['last_done', 'TEXT']]);
table('goals', goals, [['period', 'TEXT'], ['habit_id', 'TEXT'], ['habit', 'TEXT'], ['category', 'TEXT'], ['target', 'INTEGER'], ['done', 'INTEGER'], ['met', 'INTEGER']]);
table('tasks', tasks, [['habit_id', 'TEXT'], ['task', 'TEXT'], ['category', 'TEXT'], ['every', 'TEXT'], ['due', 'TEXT'],
  ['window_opens', 'TEXT'], ['window_closes', 'TEXT'], ['status', 'TEXT']]);
table('food_entries', foodRows, [['id', 'TEXT PRIMARY KEY'], ['date', 'TEXT'], ['weekday', 'TEXT'], ['time', 'TEXT'], ['meal', 'TEXT'], ['source', 'TEXT'],
  ['confidence', 'TEXT'], ['note', 'TEXT'], ['items', 'INTEGER'], ['grams', 'REAL'], ['kcal', 'REAL'], ['protein', 'REAL'], ['carbs', 'REAL'], ['fat', 'REAL'], ['price', 'REAL']]);
table('food_items', foodItems, [['entry_id', 'TEXT'], ['date', 'TEXT'], ['weekday', 'TEXT'], ['time', 'TEXT'], ['meal', 'TEXT'], ['item', 'INTEGER'], ['food', 'TEXT'],
  ['grams', 'REAL'], ['portion', 'TEXT'], ['kcal', 'REAL'], ['protein', 'REAL'], ['carbs', 'REAL'], ['fat', 'REAL'], ['price', 'REAL'], ['source', 'TEXT'], ['confidence', 'TEXT']]);
table('nutrition_daily', nutrition, [['date', 'TEXT PRIMARY KEY'], ['weekday', 'TEXT'], ['cut_day', 'INTEGER'], ['label', 'TEXT'], ['note', 'TEXT'],
  ['kcal', 'REAL'], ['protein', 'REAL'], ['carbs', 'REAL'], ['fat', 'REAL'], ['kcal_goal', 'REAL'], ['protein_goal', 'REAL'], ['carbs_goal', 'REAL'], ['fat_goal', 'REAL'],
  ['kcal_pct', 'REAL'], ['kcal_remaining', 'REAL'], ['protein_met', 'INTEGER'], ['spend', 'REAL'], ['entries', 'INTEGER'], ['low_confidence', 'INTEGER']]);
table('cut_weekly', cutWeekly, [['week', 'INTEGER PRIMARY KEY'], ['from', 'TEXT'], ['to', 'TEXT'], ['partial', 'INTEGER'], ['kg', 'REAL'], ['loss', 'REAL'],
  ['total_loss', 'REAL'], ['days_logged', 'INTEGER'], ['avg_kcal', 'REAL'], ['avg_protein', 'REAL'], ['protein_goal', 'REAL'], ['spend', 'REAL'], ['notes', 'TEXT']]);
table('workout_sets', sets, [['date', 'TEXT'], ['weekday', 'TEXT'], ['exercise', 'TEXT'], ['set', 'INTEGER'], ['reps', 'INTEGER'], ['kg', 'REAL'], ['volume', 'REAL']]);
table('cardio', cardio, [['date', 'TEXT'], ['weekday', 'TEXT'], ['name', 'TEXT'], ['minutes', 'REAL'], ['km', 'REAL']]);
table('work_log', work, [['date', 'TEXT PRIMARY KEY'], ['weekday', 'TEXT'], ['type', 'TEXT'], ['hours', 'REAL'], ['focus', 'INTEGER'], ['notes', 'TEXT']]);
table('weight', weight, [['date', 'TEXT PRIMARY KEY'], ['weekday', 'TEXT'], ['kg', 'REAL'], ['avg_7d', 'REAL'], ['body_fat_pct', 'REAL'], ['fat_kg', 'REAL'], ['lean_kg', 'REAL'], ['bmi', 'REAL'], ['time', 'TEXT'], ['source', 'TEXT'], ['note', 'TEXT']]);
table('health', healthRows, [['date', 'TEXT PRIMARY KEY'], ['weekday', 'TEXT'], ['steps', 'INTEGER'], ['active_kcal', 'REAL'], ['resting_kcal', 'REAL'],
  ['total_burn', 'REAL'], ['exercise_min', 'REAL'], ['resting_hr', 'REAL'], ['kcal_eaten', 'REAL'], ['balance', 'REAL']]);
db.exec(`
  CREATE VIEW exercise_best AS SELECT exercise, MAX(kg) AS best_kg, MAX(reps) AS best_reps, COUNT(DISTINCT date) AS days, MAX(date) AS last_done FROM workout_sets GROUP BY exercise;
  -- averages are over days with food logged; an unlogged day is missing, not a 0-kcal day
  CREATE VIEW nutrition_weekly AS SELECT date(date, 'weekday 0', '-6 days') AS week_start, ROUND(AVG(kcal)) AS avg_kcal, ROUND(AVG(protein), 1) AS avg_protein,
    ROUND(AVG(carbs), 1) AS avg_carbs, ROUND(AVG(fat), 1) AS avg_fat, COUNT(*) AS days_logged FROM nutrition_daily GROUP BY week_start;
  CREATE VIEW food_log AS SELECT date, weekday, food, COALESCE(portion, CASE WHEN grams IS NOT NULL THEN grams || ' g' END) AS portion, 1 AS qty, kcal, protein FROM food_items;
  CREATE VIEW weight_weekly AS SELECT date(date, 'weekday 0', '-6 days') AS week_start, ROUND(AVG(kg), 2) AS avg_kg, MIN(kg) AS min_kg, MAX(kg) AS max_kg, COUNT(*) AS weigh_ins FROM weight GROUP BY week_start;
`);
db.exec(`
  CREATE INDEX log_date ON daily_log(date); CREATE INDEX log_habit ON daily_log(habit_id);
  -- rates ignore today's unticked items (status 'pending'): the day isn't over yet
  CREATE VIEW settled_log AS SELECT * FROM daily_log WHERE status != 'pending';
  CREATE VIEW weekly AS SELECT date(date, 'weekday 0', '-6 days') AS week_start, SUM(done) AS done, COUNT(*) AS total,
    ROUND(AVG(done), 3) AS pct FROM settled_log GROUP BY week_start;
  CREATE VIEW monthly AS SELECT substr(date, 1, 7) AS month, SUM(done) AS done, COUNT(*) AS total,
    ROUND(AVG(done), 3) AS pct FROM settled_log GROUP BY month;
  CREATE VIEW category_monthly AS SELECT substr(date, 1, 7) AS month, category, SUM(done) AS done, COUNT(*) AS total,
    ROUND(AVG(done), 3) AS pct FROM settled_log GROUP BY month, category;
  CREATE VIEW weekday_rates AS SELECT weekday, ROUND(AVG(done), 3) AS rate, COUNT(*) AS habits_scheduled FROM settled_log GROUP BY weekday;
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
`);
db.prepare('INSERT INTO meta VALUES (?, ?), (?, ?), (?, ?)').run('generated_for', TODAY, 'timezone', tz, 'first_day', first);
db.close();

/* ---------- Excel ---------- */
const wb = new ExcelJS.Workbook();
wb.creator = 'Habit Rings';
const GREEN = 'FF30D158', HEAD = 'FF1C1C1E';
function sheet(name, rows, cols, {pctCols = [], widths = {}, note} = {}){
  const ws = wb.addWorksheet(name, {views: [{state: 'frozen', ySplit: note ? 3 : 1}]});
  let top = 1;
  if (note) { ws.getCell('A1').value = note; ws.getCell('A1').font = {italic: true, color: {argb: 'FF8E8E93'}}; top = 3; }
  ws.columns = cols.map(([key, header]) => ({key, width: widths[key] || Math.max(10, header.length + 2)}));
  const hr = ws.getRow(top); cols.forEach(([, header], i) => hr.getCell(i + 1).value = header);
  hr.font = {bold: true, color: {argb: 'FFFFFFFF'}}; hr.fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: HEAD}};
  rows.forEach((r, i) => { const row = ws.getRow(top + 1 + i); cols.forEach(([key], j) => row.getCell(j + 1).value = r[key] ?? null); });
  const last = top + rows.length;
  if (rows.length) ws.autoFilter = {from: {row: top, column: 1}, to: {row: last, column: cols.length}};
  for (const key of pctCols) {
    const j = cols.findIndex(([k]) => k === key) + 1, L = ws.getColumn(j).letter;
    ws.getColumn(j).numFmt = '0%';
    if (rows.length) ws.addConditionalFormatting({ref: `${L}${top + 1}:${L}${last}`,
      rules: [{type: 'dataBar', minLength: 0, maxLength: 100, cfvo: [{type: 'num', value: 0}, {type: 'num', value: 1}], color: {argb: GREEN}}]});
  }
  return ws;
}
const recent = daily.slice(-30).reverse();
const avg = rows => { rows = settled(rows); return pct(rows.filter(x => x.done).length, rows.length); };   // log rows
const overview = [
  {k: 'Today so far', v: daily.at(-1)?.pct ?? null}, {k: 'Last 7 days', v: avg(log.filter(x => x.date >= since(7)))},
  {k: 'Last 30 days', v: avg(log.filter(x => x.date >= since(30)))}, {k: 'All time', v: avg(log)},
  ...[...new Set(log.map(x => x.category))].map(c => ({k: `${c} (30 days)`, v: avg(log.filter(x => x.category === c && x.date >= since(30)))}))
];
const points = [{k: '⭐ Today', v: pointsOn(TODAY)}, {k: '⭐ This week', v: pointsSince(weekStart(TODAY))},
  {k: '⭐ This month', v: pointsSince(monthStart(TODAY))}, {k: '⭐ All time', v: pointsSince(first)}];

// ---- Food & fitness first: a cut-sheet-style day per row, then one row per workout
const FILL = argb => ({type: 'pattern', pattern: 'solid', fgColor: {argb}}), OK = 'FFD4F5DD', BAD = 'FFFADBD8', SOFT = 'FFF2F2F7';
const cutCfg = normFood(FOOD).cut;
// the same day rows the app shows (food.js dailyTracker): calories only count on days with real food logged
const tracker = dailyTracker({food: FOOD, log: L, weight: WEIGHT, extra: habitFood, today: TODAY});
const progress = progressReport({food: FOOD, log: L, weight: WEIGHT, extra: habitFood, today: TODAY});
const last7 = tracker.filter(r => r.date > addDays(TODAY, -7) && r.logged);
const g0 = targetsOf(FOOD, L, weightOn(wSeries, TODAY), TODAY);
const fsum = `Targets: ${g0.kcal ?? '–'} kcal · ${g0.protein ?? '–'} g protein` + (cutCfg?.start ? ` · ${cutDay(FOOD, TODAY)?.name || 'Cut'} from ${cutCfg.start}` : '') +
  ` · last 7 days: ${last7.length} day(s) logged` + (last7.length ? `, avg ${Math.round(last7.reduce((a, r) => a + r.kcal, 0) / last7.length)} kcal, protein met ${last7.filter(r => r.protein_met === '✅ Met').length}/${last7.length}` : '') +
  '. Blank calories = nothing logged that day (not zero). Burned = Apple Watch active + resting; Deficit = burned − eaten.';
// first tab: where the cut stands and what matters this week (same text as the app's Progress card)
{ const t = progress.trend, w = progress.week, sg = v => v == null ? '–' : `${v > 0 ? '+' : ''}${v}`;
  const rows = [
    {k: 'Weight, 7-day average', v: t.avg != null ? `${t.avg} kg` : 'no weigh-ins yet'},
    {k: 'Change in 14 days', v: t.change14 != null ? `${sg(t.change14)} kg (${sg(t.ratePerWeek)} kg/week)` : 'needs 2 weeks of weigh-ins'},
    {k: 'Status', v: t.plateau ? '⚠️ Plateau' : t.gaining ? '⚠️ Gaining' : t.enough ? '✅ Moving' : 'Not enough weigh-ins yet'},
    ...(t.last?.bodyFat != null ? [{k: 'Body fat (last weigh-in)', v: `${t.last.bodyFat}%`}] : []),
    ...(t.fatChange28 != null ? [{k: 'Fat mass, 4 weeks', v: `${sg(t.fatChange28)} kg`}] : []),
    ...(t.leanChange28 != null ? [{k: 'Lean mass, 4 weeks', v: `${sg(t.leanChange28)} kg`}] : []),
    {k: 'Food logged, last 7 days', v: `${w.logged}/7 days`},
    {k: 'Average calories (logged days)', v: w.kcal != null ? `${w.kcal}${w.kcalGoal ? ` / ${w.kcalGoal}` : ''}` : '–'},
    {k: 'Protein target hit', v: w.proteinGoal ? `${w.proteinDays}/${w.proteinOf} days (avg ${w.protein ?? '–'} g / ${w.proteinGoal} g)` : '–'},
    {k: 'Average steps', v: w.steps != null ? w.steps.toLocaleString('en-US') : '–'},
    {k: 'Workouts, last 7 days', v: w.workouts},
    {k: '', v: ''},
    ...progress.tips.map(x => ({k: x.level === 'warn' ? '⚠️ Fix' : x.level === 'good' ? '✅ Good' : '💡 Tip', v: x.text}))];
  sheet('Progress', rows, [['k', 'What'], ['v', 'Now']], {widths: {k: 30, v: 110}, note: `Progress on ${TODAY}: plateau = 7-day average weight down less than 0.2 kg in 14 days.`}); }
const fws = sheet('Food', tracker, [['date', 'Date'], ['weekday', 'Day'], ['cut_day', 'Cut day'], ['kg', 'Weight (kg)'], ['kg7', '7-day avg'], ['body_fat', 'Body fat %'], ['lean_kg', 'Lean kg'],
  ['kcal', 'Calories'], ['kcal_goal', 'Target'], ['kcal_left', 'Remaining'], ['protein', 'Protein (g)'], ['protein_goal', 'Target (g)'], ['protein_met', 'Protein'],
  ['carbs', 'Carbs (g)'], ['fat', 'Fat (g)'], ['burn', 'Burned'], ['deficit', 'Deficit'], ['steps', 'Steps'], ['workout', 'Workout'], ['label', 'Day type'], ['note', 'Note'], ['spend', 'Spend']],
  {widths: {date: 12, protein_met: 16, workout: 22, note: 30}, note: fsum});
const fcol = key => fws.getColumn(key).number;
tracker.forEach((r, i) => {
  const row = fws.getRow(4 + i);
  if (!r.logged) [fcol('kcal'), fcol('protein'), fcol('protein_met')].forEach(c => row.getCell(c).fill = FILL(SOFT));
  if (r.kcal_left != null) row.getCell(fcol('kcal_left')).fill = FILL(r.kcal_left >= 0 ? OK : BAD);
  if (r.protein_met) row.getCell(fcol('protein_met')).fill = FILL(r.protein_met.startsWith('✅') ? OK : BAD);
  if (r.deficit != null) row.getCell(fcol('deficit')).fill = FILL(r.deficit > 0 ? OK : BAD);
});
const sessions = workoutDaily.map(w => { const d = L.days[w.date] || {}, s = d.session || {};
  return {date: w.date, weekday: DAYS[parseKey(w.date).getDay()], name: s.name || null, minutes: s.minutes ?? null, rpe: s.rpe ?? null,
    n_ex: (d.workout || []).length, sets: w.sets, volume: Math.round(w.volume), exercises: w.exercises, source: s.source || null}; }).sort((a, b) => b.date.localeCompare(a.date));
if (sessions.length) sheet('Workouts', sessions, [['date', 'Date'], ['weekday', 'Day'], ['name', 'Workout'], ['minutes', 'Minutes'], ['rpe', 'RPE (1-10)'],
  ['n_ex', 'Exercises'], ['sets', 'Sets'], ['volume', 'Volume (kg)'], ['exercises', 'What you did'], ['source', 'Source']],
  {widths: {date: 12, name: 24, exercises: 80}, note: `${sessions.length} workouts · ${sessions.filter(s => s.date > addDays(TODAY, -7)).length} in the last 7 days · volume = reps × kg over all sets. Every set is on the "Workout sets" sheet.`});
if (cardio.length) sheet('Cardio', cardio.slice().reverse(), [['date', 'Date'], ['weekday', 'Day'], ['name', 'What'], ['minutes', 'Minutes'], ['km', 'Km']], {widths: {date: 12, name: 24}});
// the same months as Stats → Calories by month in the app
const months = [...new Set(tracker.filter(r => r.burn != null || r.logged).map(r => r.date.slice(0, 7)))]
  .map(month => ({month, m: monthReport({food: FOOD, log: L, weight: WEIGHT, extra: habitFood, today: TODAY, month})})).filter(x => x.m.used)
  .map(({month, m}) => ({month, used: m.used, of: m.of, estimated: m.estimated, burned: m.burned, eaten: m.eaten, deficit: m.deficit, kg: m.kgFromCalories,
    avg_burned: m.avgBurned, avg_eaten: m.avgEaten, scale: m.scale?.change ?? null, expected: m.scale?.expected ?? null, real_burn: m.scale?.realBurn ?? null}));
if (months.length) sheet('Calories by month', months, [['month', 'Month'], ['used', 'Days counted'], ['of', 'Finished days'], ['estimated', 'Holiday estimates'], ['burned', 'Burned'], ['eaten', 'Eaten'],
  ['deficit', 'Burned − eaten'], ['kg', '≈ kg'], ['avg_burned', 'Burned a day'], ['avg_eaten', 'Eaten a day'], ['scale', 'Scale change (kg)'], ['expected', 'Predicted change (kg)'], ['real_burn', 'Burn a day by the scale']],
  {widths: {month: 12}, note: 'Only finished days with both food and complete Apple Watch calories count. 7,700 kcal is about 1 kg.'});
if (cutWeekly.length) sheet('Cut weekly', cutWeekly, [['week', 'Week'], ['from', 'From'], ['to', 'To'], ['kg', 'Avg kg'], ['loss', 'Lost this week'], ['total_loss', 'Lost in total'],
  ['avg_kcal', 'Avg kcal'], ['avg_protein', 'Avg protein'], ['protein_goal', 'Protein goal'], ['days_logged', 'Days logged'], ['spend', 'Spend'], ['notes', 'Notes']],
  {widths: {from: 12, to: 12, notes: 40}, note: 'Week weight = mean of that week\'s weigh-ins. Loss is negative when weight went up.'});
if (sets.length) sheet('Workout sets', sets.slice().reverse(), [['date', 'Date'], ['weekday', 'Day'], ['exercise', 'Exercise'], ['set', 'Set'], ['reps', 'Reps'], ['kg', 'kg'], ['volume', 'Volume (kg)']], {widths: {date: 12, exercise: 28}});
if (foodItems.length) sheet('Food items', foodItems.slice().reverse(), [['date', 'Date'], ['time', 'Time'], ['meal', 'Meal'], ['food', 'Food'], ['grams', 'Grams'], ['portion', 'Portion'],
  ['kcal', 'Calories'], ['protein', 'Protein (g)'], ['carbs', 'Carbs (g)'], ['fat', 'Fat (g)'], ['price', 'Price'], ['source', 'Source'], ['confidence', 'Confidence']], {widths: {date: 12, food: 26, portion: 18}});
if (weight.length) sheet('Weight', weight.slice().reverse(), [['date', 'Date'], ['weekday', 'Day'], ['kg', 'kg'], ['avg_7d', '7-day avg'], ['body_fat_pct', 'Body fat %'], ['fat_kg', 'Fat kg'], ['lean_kg', 'Lean kg'], ['bmi', 'BMI'], ['source', 'Source'], ['note', 'Note']],
  {widths: {date: 12, source: 14, note: 30}});
if (healthRows.length) sheet('Health', healthRows.slice().reverse(), [['date', 'Date'], ['weekday', 'Day'], ['steps', 'Steps'], ['active_kcal', 'Active kcal'],
  ['resting_kcal', 'Resting kcal'], ['total_burn', 'Burned'], ['kcal_eaten', 'Eaten'], ['balance', 'Eaten − burned'], ['exercise_min', 'Exercise min'], ['resting_hr', 'Resting HR']], {widths: {date: 12}});

sheet('Overview', overview, [['k', 'Consistency'], ['v', '%']], {pctCols: ['v'], widths: {k: 30, v: 14}, note: `Habit Rings · updated for ${TODAY} (${tz})`});
if (habits.some(isBonus)) sheet('Bonus', points.concat(bonus.slice().reverse().map(b => ({k: `${b.date} · ${b.habit}`, v: b.points}))),
  [['k', 'Brownie points (nice-to-have habits)'], ['v', 'Points']], {widths: {k: 40, v: 10}});
sheet('Daily', recent.concat(daily.slice(0, -30).reverse()), [['date', 'Date'], ['weekday', 'Day'], ['done', 'Done'], ['total', 'Total'], ['pct', '%'], ['bonus_points', '⭐ Bonus'], ['holiday', 'Holiday']], {pctCols: ['pct'], widths: {date: 12}});
sheet('Habits', habitStats, [['habit', 'Habit'], ['category', 'Category'], ['repeat', 'Repeat'], ['routine', 'Routine'], ['scheduled', 'Days scheduled'],
  ['done', 'Days done'], ['rate', 'All time'], ['rate_7d', '7 days'], ['rate_30d', '30 days'], ['current_streak', 'Streak'], ['best_streak', 'Best streak'], ['last_done', 'Last done']],
  {pctCols: ['rate', 'rate_7d', 'rate_30d'], widths: {habit: 24, category: 18, repeat: 26}});
const catList = [...new Set(catDaily.map(c => c.category))];
const wide = days.slice().reverse().map(k => Object.fromEntries([['date', k], ...catList.map(c => [c, catDaily.find(x => x.date === k && x.category === c)?.pct ?? null])]));
sheet('Categories', wide, [['date', 'Date'], ...catList.map(c => [c, c])], {pctCols: catList, widths: {date: 12}});
sheet('Streak restores', restoreRows.slice().reverse(), [['date', 'Date'], ['weekday', 'Day'], ['what', 'Earned / used'], ['detail', 'How / habit kept'], ['change', '±'], ['balance', 'Left after']],
  {widths: {date: 12, detail: 26}, note: `♻️ ${ledger.left} left · earn 1 a day with ${restoreRules(data.settings).map(r => r.name || JSON.stringify(r)).join(' or ')} · Sundays and holidays never break a streak`});
sheet('Tasks', tasks.slice().sort((a, b) => b.due.localeCompare(a.due)), [['task', 'Task'], ['every', 'Every'], ['due', 'Due'], ['window_opens', 'Opens'],
  ['window_closes', 'Closes'], ['status', 'Status'], ['category', 'Category']], {widths: {task: 24}});
sheet('Goals', goals.slice().reverse(), [['period', 'Period'], ['habit', 'Habit'], ['target', 'Target'], ['done', 'Done'], ['met', 'Met (1/0)']], {widths: {period: 18, habit: 22}});
sheet('Log', log.slice().reverse(), [['date', 'Date'], ['weekday', 'Day'], ['habit', 'Habit'], ['category', 'Category'], ['routine', 'Routine'], ['status', 'Status'], ['done', 'Done (1/0)']], {widths: {date: 12, habit: 24, category: 18}});
if (work.length) sheet('Work', work.slice().reverse(), [['date', 'Date'], ['weekday', 'Day'], ['type', 'Type'], ['hours', 'Hours'], ['focus', 'Focus (1-5)'], ['notes', 'Notes']], {widths: {date: 12, notes: 60}});
await wb.xlsx.writeFile(path.join(outDir, 'habit-rings.xlsx'));

console.log(`export: ${days.length} days, ${habits.length} habits, ${log.length} log rows, ${tasks.length} task cycles, ${goals.length} goal periods, ${bonus.length} bonus ticks, ${logDays.length} log days, ${foodRows.length} food entries${skipped ? ` (${skipped} invalid skipped)` : ''}, ${weight.length} weigh-ins → ${outDir}`);
