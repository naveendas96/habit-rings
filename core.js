// Habit Rings core: pure scheduling logic shared by the app (browser),
// the calendar feed builder and the reminder sender (Node). No DOM, no storage.

export const VAPID_PUBLIC_KEY = 'BOLxgAQOpNdViIZg8sCDNjfeErrNPRGoGeaeJnP0cN9UKAuUS73eK722gRtLyKDr1H67wN5mSm3gL_hLkDdspBI';

export const DAYS = ['sun','mon','tue','wed','thu','fri','sat'];
export const WEEK = ['mon','tue','wed','thu','fri','sat','sun'];

/* ---------- dates (all as local "YYYY-MM-DD" keys) ---------- */
export const pad = n => String(n).padStart(2, '0');
export const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
export const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m-1, d, 12); };
export const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return keyOf(d); };
export const addMonths = (k, n) => {            // clamps: Jan 31 + 1 month = Feb 28
  const [y, m, d] = k.split('-').map(Number);
  const t = new Date(y, m-1 + n, 1, 12);
  const last = new Date(t.getFullYear(), t.getMonth()+1, 0).getDate();
  t.setDate(Math.min(d, last));
  return keyOf(t);
};
export const daysBetween = (a, b) => Math.round((parseKey(b) - parseKey(a)) / 864e5);
export const weekStart = k => addDays(k, -((parseKey(k).getDay() + 6) % 7));
export const monthStart = k => k.slice(0, 8) + '01';
export const monthEnd = k => { const d = parseKey(k); return keyOf(new Date(d.getFullYear(), d.getMonth()+1, 0, 12)); };
export const ordinal = n => n === -1 ? 'last day' : n + (['th','st','nd','rd'][(n % 100 - 20) % 10] || ['th','st','nd','rd'][n % 100] || 'th');
export const shortDate = k => parseKey(k).toLocaleDateString('en-GB', {weekday:'short', day:'numeric', month:'short'});

/* ---------- routines (time of day) ---------- */
export const PARTS = [
  {id:'morning',   name:'Morning',   icon:'☀️', time:'06:30'},
  {id:'afternoon', name:'Afternoon', icon:'🌤️', time:'13:00'},
  {id:'evening',   name:'Evening',   icon:'🌆', time:'18:30'},
  {id:'night',     name:'Night',     icon:'🌙', time:'21:30'}
];
export const ANYTIME = {id:'anytime', name:'Anytime', icon:'✨', time:null};
export function routines(settings = {}){
  const o = settings.routines || {};
  return PARTS.map(p => ({...p, ...(o[p.id] || {})}));
}
export const partOf = h => PARTS.some(p => p.id === h.part) ? h.part : 'anytime';
// snoozes: { "YYYY-MM-DD": { habitId: routineId } } moves a habit to a later routine for that day only
export const partOn = (h, k, snoozes) => { const s = snoozes?.[k]?.[h.id]; return PARTS.some(p => p.id === s) ? s : partOf(h); };
// routines a habit can be snoozed to: the ones after its usual routine
export const laterParts = h => { const i = PARTS.findIndex(p => p.id === partOf(h)); return i < 0 ? [] : PARTS.slice(i + 1).map(p => p.id); };

/* ---------- recurring tasks with a reminder window ---------- */
// lead = days before the due date it appears (and reminds); grace = days after it stays open, then auto-closes
export const CYCLES = {
  week:   {name:'Weekly',         short:'weekly',      days:7,    lead:1,  grace:1},
  '2weeks':{name:'Every 2 weeks', short:'biweekly',    days:14,   lead:2,  grace:2},
  month:  {name:'Monthly',        short:'monthly',     months:1,  lead:3,  grace:3},
  quarter:{name:'Quarterly',      short:'quarterly',   months:3,  lead:7,  grace:7},
  half:   {name:'Every 6 months', short:'half-yearly', months:6,  lead:10, grace:10},
  year:   {name:'Yearly',         short:'yearly',      months:12, lead:14, grace:14}
};
export const leadOf  = h => h.lead  ?? CYCLES[h.every]?.lead  ?? 0;
export const graceOf = h => h.grace ?? CYCLES[h.every]?.grace ?? 0;
export function nthDue(h, n){
  const c = CYCLES[h.every];
  return c.days ? addDays(h.due, n * c.days) : addMonths(h.due, n * c.months);
}
function cycleObj(h, n){
  const due = nthDue(h, n);
  return {n, due, open: addDays(due, -leadOf(h)), close: addDays(due, graceOf(h))};
}
function approxN(h, k){
  const c = CYCLES[h.every], per = c.days || c.months * 30.44;
  return Math.max(0, Math.floor(daysBetween(h.due, k) / per) - 2);
}
// the cycle whose window [open, close] contains k, or null
export function cycleAt(h, k){
  h = habitOn(h, k);
  if (kind(h) !== 'cycle' || !h.due) return null;
  for (let n = approxN(h, k), i = 0; i < 400; n++, i++){
    const c = cycleObj(h, n);
    if (h.end && c.due > h.end) return null;
    if (k < c.open) return null;
    if (k <= c.close) return c;
  }
  return null;
}
// the first cycle whose window has not closed by k
export function nextCycle(h, k){
  h = habitOn(h, k);
  if (kind(h) !== 'cycle' || !h.due) return null;
  for (let n = approxN(h, k), i = 0; i < 400; n++, i++){
    const c = cycleObj(h, n);
    if (h.end && c.due > h.end) return null;
    if (c.close >= k) return c;
  }
  return null;
}
// cycles whose due date is in [from, to]
export function cyclesBetween(h, from, to){
  const out = [];
  if (kind(h) !== 'cycle' || !h.due) return out;
  for (let n = approxN(h, from), i = 0; i < 2000; n++, i++){
    const c = cycleObj(h, n);
    if (c.due > to || (h.end && c.due > h.end)) break;
    if (c.due >= from) out.push(c);
  }
  return out;
}

/* ---------- schedule history ----------
   Changing a habit's schedule (days, interval, goal, cycle, category, food, bonus…) must not rewrite the past: a
   habit moved from Mon/Wed/Fri to Tue/Thu keeps Mon/Wed/Fri for every day before the change, so old streaks,
   rings, stats and food stay as they were. habits.json keeps the old rules in h.history, oldest first:
     "history": [{"until": "2026-12-14", "days": ["mon","wed","fri"], "category": "health", ...}]
   An entry holds every versioned field as it was up to and including `until` (null = the field was not set).
   Habits without history (all older files) behave exactly as before. */
export const VERSIONED = ['days', 'everyDays', 'anchor', 'monthDays', 'perWeek', 'perMonth', 'every', 'due', 'lead', 'grace',
  'bonus', 'points', 'category', 'food', 'start', 'end'];
// the habit as it was on day k (same object when nothing changed since)
export function habitOn(h, k){
  const hist = h && h.history;
  if (!Array.isArray(hist) || !hist.length || !k) return h;
  let e = null;
  for (const x of hist) if (x && typeof x.until === 'string' && k <= x.until && (!e || x.until < e.until)) e = x;
  if (!e) return h;
  const v = {...h};
  delete v.history;
  for (const f of VERSIONED){ if (e[f] == null) delete v[f]; else v[f] = e[f]; }
  return v;
}
const sameJSON = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
// next = the edited habit, saved on day `effective` (today): if a versioned field changed, the old rules are kept
// for the days before `effective`. Several edits on one day keep one entry (the rules as they were before that day).
export function withHistory(old, next, effective){
  const history = Array.isArray(old?.history) ? old.history.slice() : [];
  const out = {...next}; delete out.history;
  if (!old || !effective || VERSIONED.every(f => sameJSON(old[f], next[f]))) { if (history.length) out.history = history; return out; }
  const until = addDays(effective, -1);
  const last = history.reduce((m, x) => !m || x.until > m.until ? x : m, null);
  const startedLater = old.start && old.start > until;      // the old rules never applied to any day
  if (!startedLater && !(last && last.until >= until)){
    const e = {until};
    for (const f of VERSIONED) e[f] = old[f] ?? null;
    history.push(e);
  }
  if (history.length) out.history = history.sort((a, b) => a.until.localeCompare(b.until));
  return out;
}

/* ---------- habit kinds ---------- */
// daily | days | interval (everyDays) | monthDates | weekly (perWeek goal) | monthlyGoal (perMonth goal) | cycle (every: week…year)
export function kind(h){
  if (h.every && CYCLES[h.every]) return 'cycle';
  if (h.perWeek) return 'weekly';
  if (h.perMonth) return 'monthlyGoal';
  if (h.everyDays > 1) return 'interval';
  if (Array.isArray(h.monthDays) && h.monthDays.length) return 'monthDates';
  if (Array.isArray(h.days)) return 'days';
  return 'daily';
}
export const isGoal = h => { const t = kind(h); return t === 'weekly' || t === 'monthlyGoal'; };
export const isCycle = h => kind(h) === 'cycle';
export const active = (h, k) => { h = habitOn(h, k); return !(h.start && k < h.start) && !(h.end && k > h.end); };
// nice-to-have habits (bonus: true): never missed, never in the rings; each tick earns points (default 1 ⭐)
export const isBonus = h => !!h.bonus;
export const bonusPoints = h => h.points > 0 ? h.points : 1;
/* ---------- Sundays and holidays ----------
   Sunday is a rest day, and so is a day marked as a holiday: every habit is nice to have. It never counts toward the daily rings, %,
   stats or reminders, never adds to a streak and never breaks one; a tick earns bonus points. */
// Holidays live in habits.json: settings.holidays {"2026-12-25": true} (false = taken back). Call useHolidays(settings)
// before asking about days; daySummary and remindersFor do it themselves.
let holidays = {};
export const useHolidays = settings => { const x = settings?.holidays; holidays = x && typeof x === 'object' && !Array.isArray(x) ? x : {}; };
export const isHoliday = k => Object.hasOwn(holidays, k) && holidays[k] === true;
export const restDay = k => parseKey(k).getDay() === 0 || isHoliday(k);
// is it on the habit's own schedule on day k (Sundays and holidays included)? Food from ticked habits uses this.
export const plannedOn = (h, k) => { h = habitOn(h, k); return !isBonus(h) && onDay(h, k); };
// does it count toward the daily rings on day k?
export const scheduled = (h, k) => plannedOn(h, k) && !restDay(k);
// is it on offer as nice to have on day k? (bonus habits, and every habit on a rest day)
export const bonusOn = (h, k) => { h = habitOn(h, k); return onDay(h, k) && (isBonus(h) || restDay(k)); };

/* ---------- streaks ---------- */
const streakOn = (h, k) => !restDay(k) && onDay(h, k);
// days in a row done, up to day k (isDone(k, id) → bool). Day k itself (or today and later) unticked
// doesn't break it: that day isn't over yet.
export function currentStreak(h, k, isDone, today = k){
  let s = 0;
  for (let d = k, i = 0; i < 800; i++, d = addDays(d, -1)){
    if (h.start && d < h.start) break;
    if (!streakOn(h, d)) continue;
    if (isDone(d, h.id)) s++;
    else if (d === k || d >= today) continue;
    else break;
  }
  return s;
}
/* ---------- streak restores ----------
   Earn one on any day an extra-effort rule is met (from that day's Apple Health numbers in log.json),
   spend one to mark ONE missed day of ONE habit as kept: it counts for streaks only, never for the daily %.
   Rules live in habits.json settings.streakRestore.earn; a rule is met when every number in it is reached.
   More can be added, e.g. {"name": "45 min workout", "exerciseMin": 45}. */
export const RESTORE_FIELDS = {steps: 'steps', cyclingKm: 'km cycling', distanceKm: 'km walk/run', activeKcal: 'active kcal', exerciseMin: 'exercise min'};
export const DEFAULT_RESTORE_RULES = [
  {name: '15k steps', steps: 15000},          // 5k more than the 10k steps habit
  {name: '5 km cycling', cyclingKm: 5}
];
export const restoreRules = settings => {
  const r = settings?.streakRestore?.earn;
  return Array.isArray(r) && r.length ? r : DEFAULT_RESTORE_RULES;
};
const ruleNums = r => Object.entries(r).filter(([f, v]) => f in RESTORE_FIELDS && typeof v === 'number');
export const ruleLabel = r => r.name || ruleNums(r).map(([f, v]) => `${v.toLocaleString('en-US')} ${RESTORE_FIELDS[f]}`).join(' + ');
// the first rule met by one day's health numbers, or null
export function restoreEarned(health, rules){
  if (!health) return null;
  return rules.find(r => { const n = ruleNums(r); return n.length && n.every(([f, v]) => (health[f] ?? -1) >= v); }) || null;
}
// days: log.json days; used: restores.json { "YYYY-MM-DD": ["habit-id"] }. One restore per day at most.
export function restoreLedger(days, used, rules){
  const earned = Object.entries(days || {}).sort(([a], [b]) => a.localeCompare(b))
    .map(([date, d]) => ({date, rule: restoreEarned(d?.health, rules)})).filter(x => x.rule)
    .map(x => ({date: x.date, rule: ruleLabel(x.rule)}));
  const spent = Object.entries(used || {}).flatMap(([date, ids]) => (ids || []).map(id => ({date, habit: id})))
    .sort((a, b) => a.date.localeCompare(b.date));
  return {earned, spent, left: earned.length - spent.length};
}
// the most recent missed (due, not a rest day, not ticked, not restored) day before k that a restore could fix
export function lastMissed(h, k, isDone, today = k){
  for (let d = addDays(k, -1), i = 0; i < 60; i++, d = addDays(d, -1)){
    if (h.start && d < h.start) return null;
    if (d >= today || !streakOn(h, d)) continue;
    if (!isDone(d, h.id)) return d;
  }
  return null;
}
export function bestStreak(h, today, isDone){
  const min = addDays(today, -730);
  let best = 0, run = 0;
  for (let d = h.start && h.start > min ? h.start : min; d <= today; d = addDays(d, 1)){
    if (!streakOn(h, d)) continue;
    if (isDone(d, h.id)) best = Math.max(best, ++run);
    else if (d < today) run = 0;
  }
  return best;
}
function onDay(h, k){
  h = habitOn(h, k);
  if (!active(h, k) || isGoal(h) || isCycle(h)) return false;
  const t = kind(h), d = parseKey(k);
  if (t === 'days') return h.days.includes(DAYS[d.getDay()]);
  if (t === 'interval') return onInterval(h, k);
  if (t === 'monthDates'){
    const last = new Date(d.getFullYear(), d.getMonth()+1, 0).getDate();
    return h.monthDays.some(x => x === d.getDate() || (x === -1 && d.getDate() === last));
  }
  return true;
}

// every N days, counted from anchor (or start): alternate days = everyDays 2
export const anchorOf = h => h.anchor || h.start || '2026-01-01';
export const onInterval = (h, k) => { const n = h.everyDays, x = daysBetween(anchorOf(h), k); return ((x % n) + n) % n === 0; };
export function repeatLabel(h){
  const t = kind(h); let s;
  if (t === 'cycle') s = `${CYCLES[h.every].name} · ${leadOf(h)}d early, ${graceOf(h)}d late`;
  else if (t === 'weekly') s = `${h.perWeek}× a week`;
  else if (t === 'monthlyGoal') s = `${h.perMonth}× a month`;
  else if (t === 'interval') s = h.everyDays === 2 ? 'Alternate days' : `Every ${h.everyDays} days`;
  else if (t === 'monthDates') s = 'Monthly · ' + h.monthDays.slice().sort((a,b) => (a === -1 ? 99 : a) - (b === -1 ? 99 : b)).map(ordinal).join(', ');
  else if (t === 'days'){
    const d = h.days;
    s = d.length === 5 && !d.includes('sat') && !d.includes('sun') ? 'Weekdays'
      : d.length === 2 && d.includes('sat') && d.includes('sun') ? 'Weekends'
      : WEEK.filter(x => d.includes(x)).map(x => x[0].toUpperCase() + x.slice(1)).join(' · ');
  } else s = 'Every day';
  if (h.time && !isGoal(h)) s += ' · ' + h.time;
  if (isBonus(h)) s = `⭐ Bonus · ${s}`;
  return s;
}

/* ---------- one-day summary (widgets, native app) ---------- */
// checks: { "YYYY-MM-DD": [habit ids] }   nowHHMM: "07:45" (to pick the next routine)   snoozes: see partOn
export function daySummary(data, checks, k, nowHHMM = '00:00', snoozes = {}){
  useHolidays(data.settings);
  const habits = (data.habits || []).filter(h => h.name).map(h => habitOn(h, k));    // as they were on day k
  const cats = data.categories || [];
  const catOf = id => cats.find(c => c.id === id) || {id:'other', name:'Other', icon:'•', color:'#8e8e93'};
  const ticked = new Set((checks || {})[k] || []);
  const daily = habits.filter(h => scheduled(h, k));
  const item = h => ({id: h.id, name: h.name, icon: h.icon || '', color: catOf(h.category).color, done: ticked.has(h.id)});

  const byCat = [];
  for (const c of [...cats, catOf('other')]){
    const hs = daily.filter(h => catOf(h.category).id === c.id);
    if (hs.length) byCat.push({id: c.id, name: c.name, icon: c.icon, color: c.color, total: hs.length, done: hs.filter(h => ticked.has(h.id)).length});
  }
  const total = daily.length, done = daily.filter(h => ticked.has(h.id)).length;

  const parts = [...routines(data.settings || {}), ANYTIME].map(r => {
    const items = daily.filter(h => partOn(h, k, snoozes) === r.id).map(item);
    return {id: r.id, name: r.name, icon: r.icon, time: r.time, items, left: items.filter(i => !i.done).length};
  }).filter(r => r.items.length);
  const pending = parts.filter(r => r.left);
  // the routine you're in now (latest one already started) if it still has habits left, else the next one
  const next = [...pending].reverse().find(r => r.time && r.time <= nowHHMM)
    || pending.find(r => r.time && r.time > nowHHMM) || pending[0] || null;

  const due = habits.filter(isCycle).map(h => ({h, c: cycleAt(h, k)})).filter(x => x.c).map(({h, c}) => ({
    id: h.id, name: h.name, icon: h.icon || '', color: catOf(h.category).color, every: CYCLES[h.every].short,
    due: c.due, close: c.close, inDays: daysBetween(k, c.due), done: (h.done || []).includes(c.due)
  })).sort((a, b) => a.due.localeCompare(b.due));

  const extras = habits.filter(h => bonusOn(h, k)).map(h => ({...item(h), points: bonusPoints(h)}));
  const bonus = {items: extras, done: extras.filter(i => i.done).length, points: extras.filter(i => i.done).reduce((a, i) => a + i.points, 0)};

  return {date: k, total, done, pct: total ? done / total : 0, byCat, parts, next, due, bonus};
}

/* ---------- reminders for one local day ---------- */
// done(h, due) → true if that cycle is already completed (so we don't nag)
// Open recurring tasks nudge at each of settings.taskNudges (routine ids; default morning, afternoon, evening)
// on every day of their window until ticked, as one combined notification.
export const TASK_NUDGES = ['morning', 'afternoon', 'evening'];
export function remindersFor(data, k, done = (h, due) => (h.done || []).includes(due), snoozes = {}){
  const s = data.settings || {}, out = [], open = [];
  useHolidays(s);
  const habits = (data.habits || []).filter(h => h.name).map(h => habitOn(h, k));
  const slots = (s.taskNudges || TASK_NUDGES).map(id => routines(s).find(r => r.id === id)?.time).filter(Boolean);
  for (const r of routines(s)){
    if (!r.time || r.remind === false) continue;
    const hs = habits.filter(h => scheduled(h, k) && partOn(h, k, snoozes) === r.id);
    if (!hs.length) continue;
    out.push({time: r.time, tag: `routine-${r.id}-${k}`, title: `${r.icon} ${r.name} routine · ${hs.length}`,
      body: hs.map(h => `${h.icon ? h.icon + ' ' : ''}${h.name}`).join(' · ')});
  }
  for (const h of habits){
    const label = `${h.icon ? h.icon + ' ' : ''}${h.name}`;
    if (h.time && h.remind !== false && scheduled(h, k))
      out.push({time: h.time, tag: `habit-${h.id}-${k}`, title: label, body: 'Time for this habit'});
    const c = isCycle(h) && h.remind !== false ? cycleAt(h, k) : null;
    if (c && !done(h, c.due)) open.push({h, c, label});
  }
  if (open.length && slots.length){
    const when = ({c}) => {
      const d = daysBetween(k, c.due);
      return d > 1 ? `due ${shortDate(c.due)}` : d === 1 ? 'due tomorrow' : d === 0 ? (c.close > k ? `due today · open until ${shortDate(c.close)}` : 'due today')
        : k === c.close ? 'last day, closes tonight' : `overdue · closes ${shortDate(c.close)}`;
    };
    let title, body;
    if (open.length === 1){
      const x = open[0], d = daysBetween(k, x.c.due);
      title = (d > 0 ? '📌 Coming up: ' : d === 0 ? '📌 Due today: ' : k === x.c.close ? '⏳ Last day: ' : '⚠️ Overdue: ') + x.label;
      body = `${CYCLES[x.h.every].short} task · ${when(x)}`;
    } else {
      title = `📌 ${open.length} tasks open`;
      body = open.map(x => `${x.label} (${when(x)})`).join(' · ');
    }
    // same tag all day: each nudge replaces the previous one on the phone
    slots.forEach(t => out.push({time: t, tag: `tasks-${k}`, title, body}));
  }
  return out.sort((a, b) => a.time.localeCompare(b.time));
}

// ---- ring themes: drawing-only palettes (category colours in habits.json are never changed).
// Each palette is 7 colours in ring order (outer → inner), chosen so neighbours differ in hue AND lightness,
// at matched, muted chroma: calm on black, still legible on white. 'classic' = each category's own colour.
export const RING_THEMES = {
  classic:   {name: 'Vivid (category colours)'},
  jewel:     {name: 'Jewel',     dark: ['#E8A598', '#9DC3A6', '#E6C27A', '#9BA7DB', '#D7A3C8', '#7FC1C4', '#C9B79C'],
                                   light: ['#C0675A', '#5E9470', '#B98B2E', '#5866AE', '#A2618F', '#3F8E92', '#8E7B5E']},
  champagne: {name: 'Champagne', dark: ['#F3DDB0', '#E2C48A', '#CFAA68', '#B8904E', '#9E783D', '#846232', '#6C5029'],
                                   light: ['#8A6A2F', '#A07B38', '#B58D45', '#C59E57', '#D2B06E', '#DDC088', '#E6CFA3']},
  ocean:     {name: 'Ocean',     dark: ['#9AD1D4', '#7FB2E5', '#A6A1E6', '#86C5A9', '#C5A3E0', '#6F9FC8', '#B7C4D6'],
                                   light: ['#2F8A90', '#3F78B5', '#6A63BE', '#3F8F6C', '#8A5FB2', '#3D6E98', '#6C7C92']},
};
export const DEFAULT_RING_THEME = 'classic';
// colour for the category at position i (pass i = -1 or a too-big i for "other": it takes the last slot)
export function ringColor(theme, i, fallback, dark){
  const t = RING_THEMES[theme || DEFAULT_RING_THEME] || RING_THEMES[DEFAULT_RING_THEME];
  if (!t.dark) return fallback;
  const p = dark ? t.dark : t.light;
  return p[i < 0 ? p.length - 1 : i % p.length];
}
