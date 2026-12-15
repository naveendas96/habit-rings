// Turns habits.json + checks.json into an Excel workbook and a SQLite database for stats.
// Usage: node scripts/export.mjs <habits.json> <checks.json> <out dir> [log.json]
// Writes <out>/habit-rings.xlsx and <out>/habit-rings.db. Prints counts only (CI logs are public).
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import ExcelJS from 'exceljs';
import {
  kind, isGoal, isCycle, scheduled, isBonus, bonusOn, bonusPoints, partOf, repeatLabel, cyclesBetween, leadOf, CYCLES,
  addDays, weekStart, monthStart, DAYS, parseKey
} from '../core.js';
import * as F from '../food.js';

const [habitsPath, checksPath, outDir, logArg] = process.argv.slice(2);
if (!outDir) { console.error('usage: node scripts/export.mjs habits.json checks.json outdir'); process.exit(2); }
const data = JSON.parse(fs.readFileSync(habitsPath, 'utf8'));
const checks = fs.existsSync(checksPath) ? JSON.parse(fs.readFileSync(checksPath, 'utf8') || '{}') : {};
const logPath = logArg || path.join(path.dirname(checksPath), 'log.json');
const readJSON = (f, d) => fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8') || 'null') ?? d : d;
const L = readJSON(logPath, {});
// food and weight files sit next to log.json (old food/weight values in log.json are merged in by food.js)
const near = f => path.join(path.dirname(logPath), f);
const FL = readJSON(near('food-log.json'), {}), WT = readJSON(near('weight.json'), {}), FOODS = F.normFoods(readJSON(near('foods.json'), {})).foods;
const tz = data.settings?.timezone || 'UTC';
const TODAY = process.env.TODAY || new Intl.DateTimeFormat('en-CA', {timeZone: tz}).format(new Date());

const cats = data.categories || [];
const catName = id => cats.find(c => c.id === id)?.name || 'Other';
const habits = (data.habits || []).filter(h => h.name);
const ticked = (k, id) => (checks[k] || []).includes(id);
const first = [...habits.map(h => h.start).filter(Boolean), ...Object.keys(checks)].sort()[0] || TODAY;
const days = []; for (let k = first; k <= TODAY; k = addDays(k, 1)) days.push(k);
const pct = (d, t) => t ? Math.round(d / t * 1000) / 1000 : null;

/* ---------- rows ---------- */
// one row per scheduled (daily-ring) habit per day
const log = [];
for (const k of days) for (const h of habits) if (scheduled(h, k))
  log.push({date: k, weekday: DAYS[parseKey(k).getDay()], habit_id: h.id, habit: h.name, category: catName(h.category),
    routine: partOf(h), done: ticked(k, h.id) ? 1 : 0,
    status: ticked(k, h.id) ? 'done' : k === TODAY ? 'pending' : 'missed'});     // today isn't over until midnight

// nice-to-have habits: one row per tick, never 'missed'
const bonus = [];
for (const k of days) for (const h of habits) if (bonusOn(h, k) && ticked(k, h.id))
  bonus.push({date: k, weekday: DAYS[parseKey(k).getDay()], habit_id: h.id, habit: h.name, category: catName(h.category), points: bonusPoints(h)});
const pointsOn = k => bonus.filter(b => b.date === k).reduce((a, b) => a + b.points, 0);
const pointsSince = k => bonus.filter(b => b.date >= k).reduce((a, b) => a + b.points, 0);

const daily = days.map(k => {
  const r = log.filter(x => x.date === k), done = r.filter(x => x.done).length;
  return {date: k, weekday: DAYS[parseKey(k).getDay()], done, total: r.length, pct: pct(done, r.length), bonus_points: pointsOn(k)};
});

const catDaily = [];
for (const k of days) for (const c of [...new Set(log.filter(x => x.date === k).map(x => x.category))]) {
  const r = log.filter(x => x.date === k && x.category === c), done = r.filter(x => x.done).length;
  catDaily.push({date: k, category: c, done, total: r.length, pct: pct(done, r.length)});
}

function streaks(rows){                 // rows of one habit, by date ascending
  let best = 0, run = 0;
  for (const r of rows) { run = r.done ? run + 1 : 0; best = Math.max(best, run); }
  let cur = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].done) cur++;
    else if (rows[i].date === TODAY) continue;   // not ticked yet today doesn't break it
    else break;
  }
  return {cur, best};
}
const since = n => addDays(TODAY, -(n - 1));
const settled = rows => rows.filter(x => x.status !== 'pending');
const habitStats = habits.filter(h => !isBonus(h)).map(h => {
  const r = log.filter(x => x.habit_id === h.id);
  const rate = rr => { rr = settled(rr); return pct(rr.filter(x => x.done).length, rr.length); };
  const {cur, best} = streaks(r);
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
  const weekly = kind(h) === 'weekly', target = weekly ? h.perWeek : h.perMonth;
  const periods = [...new Set(days.filter(k => !(h.start && k < h.start) && !(h.end && k > h.end)).map(k => weekly ? weekStart(k) : monthStart(k)))];
  for (const p of periods) {
    const done = days.filter(k => (weekly ? weekStart(k) : monthStart(k)) === p && ticked(k, h.id)).length;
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
// food: one row per meal entry and one per item; nutrition_daily sums them per day against the targets
const wdOf = k => DAYS[parseKey(k).getDay()];
const entries = F.allEntries(FL, L).filter(e => e.date <= TODAY);
const foodEntries = entries.map(e => ({entry_id: e.id, date: e.date, weekday: wdOf(e.date), time: e.time || null, meal: e.meal || null,
  method: e.method, confidence: e.confidence || null, by: e.by || null, note: e.note || null, items: (e.items || []).length, ...F.sum(e.items || [])}));
const foodLog = entries.flatMap(e => (e.items || []).map(i => ({entry_id: e.id, date: e.date, weekday: wdOf(e.date), time: e.time || null, meal: e.meal || null,
  food: i.name, food_id: i.food || null, grams: i.grams ?? null, kcal: i.kcal ?? null, protein: i.protein ?? null, carbs: i.carbs ?? null, fat: i.fat ?? null,
  source: i.source || null, method: e.method, confidence: e.confidence || null})));
const tg = F.targets(FL, L), dayFood = F.dailyTotals(FL, L);
const nutrition = Object.entries(dayFood).filter(([k]) => k <= TODAY).sort().map(([k, t]) => ({date: k, weekday: wdOf(k), kcal: t.kcal, protein: t.protein, carbs: t.carbs, fat: t.fat,
  kcal_goal: tg.kcal, protein_goal: tg.protein, carbs_goal: tg.carbs, fat_goal: tg.fat, items: t.items, meals: t.entries}));
const weight = F.weightTrend(F.weights(WT, L).filter(w => w.date <= TODAY)).map(w => ({date: w.date, weekday: wdOf(w.date), kg: w.kg, trend_kg: Math.round(w.trend * 10) / 10, source: w.source || null}));
const foodsRef = FOODS.map(f => ({id: f.id, name: f.name, aliases: (f.aliases || []).join(', ') || null, kcal_100g: f.per100g?.kcal ?? null, protein_100g: f.per100g?.protein ?? null,
  carbs_100g: f.per100g?.carbs ?? null, fat_100g: f.per100g?.fat ?? null, fiber_100g: f.per100g?.fiber ?? null, source: f.source?.db || null, source_code: f.source?.code || null,
  source_url: f.source?.url || null, portions: (f.portions || []).map(p => `${p.label} = ${p.g} g`).join('; ') || null, added: f.added || null}));
for (const [k, d] of logDays) {
  const wd = wdOf(k), kcal = dayFood[k]?.kcal ?? 0, ate = !!dayFood[k];
  (d.workout || []).forEach(e => e.sets.forEach((st, i) => sets.push({date: k, weekday: wd, exercise: e.name, set: i + 1,
    reps: st.reps ?? null, kg: st.kg ?? null, volume: st.reps && st.kg ? st.reps * st.kg : null})));
  if (d.work) work.push({date: k, weekday: wd, type: d.work.type || null, hours: d.work.hours ?? null, focus: d.work.focus ?? null, notes: d.work.notes || null});
  if (d.health) { const h = d.health, burn = (h.activeKcal || 0) + (h.restingKcal || 0) || null;
    healthRows.push({date: k, weekday: wd, steps: h.steps ?? null, active_kcal: h.activeKcal ?? null, resting_kcal: h.restingKcal ?? null,
      total_burn: burn, exercise_min: h.exerciseMin ?? null, resting_hr: h.restingHR ?? null, kcal_eaten: ate ? kcal : null,
      balance: burn && ate && h.restingKcal ? Math.round(kcal - burn) : null}); }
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
table('daily_summary', daily, [['date', 'TEXT PRIMARY KEY'], ['weekday', 'TEXT'], ['done', 'INTEGER'], ['total', 'INTEGER'], ['pct', 'REAL'], ['bonus_points', 'INTEGER']]);
table('bonus', bonus, [['date', 'TEXT'], ['weekday', 'TEXT'], ['habit_id', 'TEXT'], ['habit', 'TEXT'], ['category', 'TEXT'], ['points', 'INTEGER']]);
table('category_daily', catDaily, [['date', 'TEXT'], ['category', 'TEXT'], ['done', 'INTEGER'], ['total', 'INTEGER'], ['pct', 'REAL']]);
table('habit_stats', habitStats, [['habit_id', 'TEXT PRIMARY KEY'], ['habit', 'TEXT'], ['category', 'TEXT'], ['kind', 'TEXT'], ['repeat', 'TEXT'],
  ['routine', 'TEXT'], ['start', 'TEXT'], ['end', 'TEXT'], ['scheduled', 'INTEGER'], ['done', 'INTEGER'], ['rate', 'REAL'],
  ['rate_7d', 'REAL'], ['rate_30d', 'REAL'], ['current_streak', 'INTEGER'], ['best_streak', 'INTEGER'], ['last_done', 'TEXT']]);
table('goals', goals, [['period', 'TEXT'], ['habit_id', 'TEXT'], ['habit', 'TEXT'], ['category', 'TEXT'], ['target', 'INTEGER'], ['done', 'INTEGER'], ['met', 'INTEGER']]);
table('tasks', tasks, [['habit_id', 'TEXT'], ['task', 'TEXT'], ['category', 'TEXT'], ['every', 'TEXT'], ['due', 'TEXT'],
  ['window_opens', 'TEXT'], ['window_closes', 'TEXT'], ['status', 'TEXT']]);
table('nutrition_daily', nutrition, [['date', 'TEXT PRIMARY KEY'], ['weekday', 'TEXT'], ['kcal', 'REAL'], ['protein', 'REAL'], ['carbs', 'REAL'], ['fat', 'REAL'],
  ['kcal_goal', 'REAL'], ['protein_goal', 'REAL'], ['carbs_goal', 'REAL'], ['fat_goal', 'REAL'], ['items', 'INTEGER'], ['meals', 'INTEGER']]);
table('food_entries', foodEntries, [['entry_id', 'TEXT PRIMARY KEY'], ['date', 'TEXT'], ['weekday', 'TEXT'], ['time', 'TEXT'], ['meal', 'TEXT'], ['method', 'TEXT'],
  ['confidence', 'TEXT'], ['by', 'TEXT'], ['note', 'TEXT'], ['items', 'INTEGER'], ['kcal', 'REAL'], ['protein', 'REAL'], ['carbs', 'REAL'], ['fat', 'REAL']]);
table('food_log', foodLog, [['entry_id', 'TEXT'], ['date', 'TEXT'], ['weekday', 'TEXT'], ['time', 'TEXT'], ['meal', 'TEXT'], ['food', 'TEXT'], ['food_id', 'TEXT'], ['grams', 'REAL'],
  ['kcal', 'REAL'], ['protein', 'REAL'], ['carbs', 'REAL'], ['fat', 'REAL'], ['source', 'TEXT'], ['method', 'TEXT'], ['confidence', 'TEXT']]);
table('foods', foodsRef, [['id', 'TEXT PRIMARY KEY'], ['name', 'TEXT'], ['aliases', 'TEXT'], ['kcal_100g', 'REAL'], ['protein_100g', 'REAL'], ['carbs_100g', 'REAL'], ['fat_100g', 'REAL'],
  ['fiber_100g', 'REAL'], ['source', 'TEXT'], ['source_code', 'TEXT'], ['source_url', 'TEXT'], ['portions', 'TEXT'], ['added', 'TEXT']]);
table('workout_sets', sets, [['date', 'TEXT'], ['weekday', 'TEXT'], ['exercise', 'TEXT'], ['set', 'INTEGER'], ['reps', 'INTEGER'], ['kg', 'REAL'], ['volume', 'REAL']]);
table('work_log', work, [['date', 'TEXT PRIMARY KEY'], ['weekday', 'TEXT'], ['type', 'TEXT'], ['hours', 'REAL'], ['focus', 'INTEGER'], ['notes', 'TEXT']]);
table('weight', weight, [['date', 'TEXT PRIMARY KEY'], ['weekday', 'TEXT'], ['kg', 'REAL'], ['trend_kg', 'REAL'], ['source', 'TEXT']]);
table('health', healthRows, [['date', 'TEXT PRIMARY KEY'], ['weekday', 'TEXT'], ['steps', 'INTEGER'], ['active_kcal', 'REAL'], ['resting_kcal', 'REAL'],
  ['total_burn', 'REAL'], ['exercise_min', 'REAL'], ['resting_hr', 'REAL'], ['kcal_eaten', 'REAL'], ['balance', 'REAL']]);
db.exec(`
  CREATE VIEW exercise_best AS SELECT exercise, MAX(kg) AS best_kg, MAX(reps) AS best_reps, COUNT(DISTINCT date) AS days, MAX(date) AS last_done FROM workout_sets GROUP BY exercise;
  CREATE VIEW nutrition_weekly AS SELECT date(date, 'weekday 0', '-6 days') AS week_start, ROUND(AVG(kcal)) AS avg_kcal, ROUND(AVG(protein), 1) AS avg_protein,
    ROUND(AVG(carbs), 1) AS avg_carbs, ROUND(AVG(fat), 1) AS avg_fat, COUNT(*) AS days_logged FROM nutrition_daily GROUP BY week_start;
  CREATE VIEW meal_daily AS SELECT date, meal, SUM(kcal) AS kcal, SUM(protein) AS protein, SUM(carbs) AS carbs, SUM(fat) AS fat, COUNT(*) AS entries FROM food_entries GROUP BY date, meal;
  CREATE VIEW weight_weekly AS SELECT date(date, 'weekday 0', '-6 days') AS week_start, ROUND(AVG(kg), 1) AS avg_kg, MIN(kg) AS min_kg, MAX(kg) AS max_kg,
    (SELECT trend_kg FROM weight w2 WHERE date(w2.date, 'weekday 0', '-6 days') = date(weight.date, 'weekday 0', '-6 days') ORDER BY w2.date DESC LIMIT 1) AS trend_kg, COUNT(*) AS weigh_ins
    FROM weight GROUP BY week_start;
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
sheet('Overview', overview, [['k', 'Consistency'], ['v', '%']], {pctCols: ['v'], widths: {k: 30, v: 14}, note: `Habit Rings · updated for ${TODAY} (${tz})`});
if (habits.some(isBonus)) sheet('Bonus', points.concat(bonus.slice().reverse().map(b => ({k: `${b.date} · ${b.habit}`, v: b.points}))),
  [['k', 'Brownie points (nice-to-have habits)'], ['v', 'Points']], {widths: {k: 40, v: 10}});
sheet('Daily', recent.concat(daily.slice(0, -30).reverse()), [['date', 'Date'], ['weekday', 'Day'], ['done', 'Done'], ['total', 'Total'], ['pct', '%'], ['bonus_points', '⭐ Bonus']], {pctCols: ['pct'], widths: {date: 12}});
sheet('Habits', habitStats, [['habit', 'Habit'], ['category', 'Category'], ['repeat', 'Repeat'], ['routine', 'Routine'], ['scheduled', 'Days scheduled'],
  ['done', 'Days done'], ['rate', 'All time'], ['rate_7d', '7 days'], ['rate_30d', '30 days'], ['current_streak', 'Streak'], ['best_streak', 'Best streak'], ['last_done', 'Last done']],
  {pctCols: ['rate', 'rate_7d', 'rate_30d'], widths: {habit: 24, category: 18, repeat: 26}});
const catList = [...new Set(catDaily.map(c => c.category))];
const wide = days.slice().reverse().map(k => Object.fromEntries([['date', k], ...catList.map(c => [c, catDaily.find(x => x.date === k && x.category === c)?.pct ?? null])]));
sheet('Categories', wide, [['date', 'Date'], ...catList.map(c => [c, c])], {pctCols: catList, widths: {date: 12}});
sheet('Tasks', tasks.slice().sort((a, b) => b.due.localeCompare(a.due)), [['task', 'Task'], ['every', 'Every'], ['due', 'Due'], ['window_opens', 'Opens'],
  ['window_closes', 'Closes'], ['status', 'Status'], ['category', 'Category']], {widths: {task: 24}});
sheet('Goals', goals.slice().reverse(), [['period', 'Period'], ['habit', 'Habit'], ['target', 'Target'], ['done', 'Done'], ['met', 'Met (1/0)']], {widths: {period: 18, habit: 22}});
sheet('Log', log.slice().reverse(), [['date', 'Date'], ['weekday', 'Day'], ['habit', 'Habit'], ['category', 'Category'], ['routine', 'Routine'], ['status', 'Status'], ['done', 'Done (1/0)']], {widths: {date: 12, habit: 24, category: 18}});
if (nutrition.length) sheet('Food', nutrition.slice().reverse(), [['date', 'Date'], ['weekday', 'Day'], ['kcal', 'Calories'], ['kcal_goal', 'Target'], ['protein', 'Protein (g)'], ['protein_goal', 'Target (g)'],
  ['carbs', 'Carbs (g)'], ['carbs_goal', 'Target (g)'], ['fat', 'Fat (g)'], ['fat_goal', 'Target (g)'], ['meals', 'Meals'], ['items', 'Items']], {widths: {date: 12}});
if (foodLog.length) sheet('Food items', foodLog.slice().reverse(), [['date', 'Date'], ['time', 'Time'], ['meal', 'Meal'], ['food', 'Food'], ['grams', 'Grams'], ['kcal', 'Calories'],
  ['protein', 'Protein (g)'], ['carbs', 'Carbs (g)'], ['fat', 'Fat (g)'], ['source', 'Source'], ['method', 'From'], ['confidence', 'Confidence']], {widths: {date: 12, food: 26, source: 18, confidence: 40}});
if (foodsRef.length) sheet('Foods', foodsRef, [['name', 'Food'], ['kcal_100g', 'kcal / 100 g'], ['protein_100g', 'Protein'], ['carbs_100g', 'Carbs'], ['fat_100g', 'Fat'], ['fiber_100g', 'Fibre'],
  ['source', 'Source'], ['source_code', 'Code'], ['portions', 'Portions'], ['added', 'Added']], {widths: {name: 28, source: 18, portions: 36}, note: 'Reference values per 100 g that agents reuse (foods.json).'});
if (sets.length) sheet('Workouts', sets.slice().reverse(), [['date', 'Date'], ['weekday', 'Day'], ['exercise', 'Exercise'], ['set', 'Set'], ['reps', 'Reps'], ['kg', 'kg'], ['volume', 'Volume (kg)']], {widths: {date: 12, exercise: 24}});
if (work.length) sheet('Work', work.slice().reverse(), [['date', 'Date'], ['weekday', 'Day'], ['type', 'Type'], ['hours', 'Hours'], ['focus', 'Focus (1-5)'], ['notes', 'Notes']], {widths: {date: 12, notes: 60}});
if (healthRows.length) sheet('Health', healthRows.slice().reverse(), [['date', 'Date'], ['weekday', 'Day'], ['steps', 'Steps'], ['active_kcal', 'Active kcal'],
  ['resting_kcal', 'Resting kcal'], ['total_burn', 'Burned'], ['kcal_eaten', 'Eaten'], ['balance', 'Eaten − burned'], ['exercise_min', 'Exercise min'], ['resting_hr', 'Resting HR']], {widths: {date: 12}});
if (weight.length) sheet('Weight', weight.slice().reverse(), [['date', 'Date'], ['weekday', 'Day'], ['kg', 'kg'], ['trend_kg', 'Trend (kg)'], ['source', 'Source']], {widths: {date: 12, source: 16}});
await wb.xlsx.writeFile(path.join(outDir, 'habit-rings.xlsx'));

console.log(`export: ${days.length} days, ${habits.length} habits, ${log.length} log rows, ${tasks.length} task cycles, ${goals.length} goal periods, ${bonus.length} bonus ticks, ${logDays.length} log days, ${foodEntries.length} meals, ${weight.length} weigh-ins → ${outDir}`);
