// Habit Rings Health for Scriptable (iOS). Don't paste this file: paste health-loader.js.
// An iPhone Shortcut passes a Dictionary of today's Apple Health totals, e.g.
//   { steps: 10234, activeKcal: 620, restingKcal: 1850, exerciseMin: 48, restingHR: 61, weight: 87.2, date: "2026-12-09" }
//   optional workout from Apple Health (Trainerize, Apple Watch… write it there): workoutName, workoutMin, workoutKcal, workouts (count)
// It saves them to days[date].health in log.json and the weight to weight.json (private repo), and ticks habits that have a "health" goal
// in habits.json (e.g. "health": {"steps": 10000}) once the numbers reach it. Uses the widget's token (Keychain).
const DATA_REPO = 'naveendas96/habit-rings-data';
const TOKEN_KEY = 'habit-rings-token';
const FIELDS = ['steps', 'activeKcal', 'restingKcal', 'exerciseMin', 'restingHR', 'distanceKm'];

const out = msg => { Script.setShortcutOutput(msg); if (config.runsInApp) { const a = new Alert(); a.title = 'Habit Rings Health'; a.message = msg; a.addAction('OK'); return a.present(); } };
const num = v => { if (v == null) return null; const x = parseFloat(String(v).replace(/[^0-9.\-]/g, '')); return Number.isFinite(x) ? x : null; };
const pad = n => String(n).padStart(2, '0');
const now = new Date();
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

let token = Keychain.contains(TOKEN_KEY) ? Keychain.get(TOKEN_KEY) : null;
if (!token) { await out('No token yet: run the Habit Rings widget script in Scriptable once and paste your token.'); Script.complete(); return; }

// The Shortcut may send a Dictionary, JSON text, or plain text like "steps: 10234, activeKcal: 620"
let p = args.shortcutParameter;
if (p == null && args.plainTexts && args.plainTexts.length) p = args.plainTexts.join('\n');
if (typeof p === 'string') {
  try { p = JSON.parse(p); }
  catch { p = Object.fromEntries([...p.matchAll(/"?([A-Za-z]+)"?\s*[:=]\s*"?(-?\d[\d.,]*)/g)].map(m => [m[1], m[2].replace(/[.,]$/, '')])); }   // also "steps": 8412 count
}
p = p && typeof p === 'object' ? p : {};
const k = /^\d{4}-\d{2}-\d{2}$/.test(p.date || '') ? p.date : today;
const health = {};
for (const f of FIELDS) { const v = num(p[f]); if (v != null) health[f] = f === 'restingHR' || f === 'steps' || /Kcal|Min$/.test(f) ? Math.round(v) : Math.round(v * 100) / 100; }
if (!Object.keys(health).length) {
  const got = JSON.stringify(args.shortcutParameter ?? args.plainTexts ?? null);
  await out(config.runsInApp && got === 'null' ? 'Run this from the Habit Rings Health shortcut: it sends today’s Apple Health numbers here.'
    : `No numbers found. The shortcut sent: ${String(got).slice(0, 200)}`);
  Script.complete(); return;
}
health.updated = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
const weight = num(p.weight);
// today's workout(s) as Apple Health knows them: summary only (sets and reps never go through Health)
const wKcal = num(p.workoutKcal), wCount = num(p.workouts);
// Shortcuts may hand over Duration in seconds or as text ("58 min", "1:12:00"): normalise to minutes
const toMin = v => { if (v == null) return null; const t = String(v);
  const hms = t.match(/^(\d+):(\d{2})(?::(\d{2}))?$/); if (hms) return hms[3] != null ? +hms[1] * 60 + +hms[2] + +hms[3] / 60 : +hms[1] + +hms[2] / 60;
  const x = num(t); if (x == null) return null; return /h(ou)?r/i.test(t) ? x * 60 : /sec|\bs\b/i.test(t) || x > 600 ? x / 60 : x; };
const wMin = toMin(p.workoutMin);
const wName = typeof p.workoutName === 'string' ? p.workoutName.split('\n')[0].trim().slice(0, 60) : '';
const session = wMin > 0 ? {name: wName || 'Workout', minutes: Math.round(wMin), ...(wKcal > 0 ? {kcal: Math.round(wKcal)} : {}),
  ...(wCount > 1 ? {count: Math.round(wCount)} : {}), source: 'apple-health'} : null;

const api = path => `https://api.github.com/repos/${DATA_REPO}/contents/${path}`;
const headers = {Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json'};
async function read(path){
  const r = new Request(api(path) + '?t=' + Date.now()); r.headers = headers;
  const j = await r.loadJSON();
  if (r.response.statusCode === 404) return {sha: null, data: null};
  if (r.response.statusCode !== 200) throw new Error(`${path}: GitHub ${r.response.statusCode}`);
  return {sha: j.sha, data: JSON.parse(Data.fromBase64String(j.content.replace(/\s/g, '')).toRawString())};
}
async function apply(path, fn, message){             // read → change → commit, retry if the file moved
  for (let i = 0; i < 3; i++) {
    const {sha, data} = await read(path);
    const next = fn(data);
    if (next === false) return data;
    const r = new Request(api(path)); r.method = 'PUT'; r.headers = {...headers, 'Content-Type': 'application/json'};
    const body = {message, content: Data.fromString(JSON.stringify(next, null, 2) + '\n').toBase64String()};
    if (sha) body.sha = sha;
    r.body = JSON.stringify(body);
    await r.loadJSON();
    if (r.response.statusCode === 200 || r.response.statusCode === 201) return next;
    if (r.response.statusCode !== 409 && r.response.statusCode !== 422) throw new Error(`${path}: GitHub ${r.response.statusCode}`);
  }
  throw new Error(path + ' kept changing');
}

try {
  await apply('log.json', d => {
    d = d || {}; d.days = d.days || {};
    const day = d.days[k] = d.days[k] || {};
    day.health = {...(day.health || {}), ...health};
    // a session imported from Trainerize (screenshot or browser) has the sets: never replace it with the Health summary
    if (session && (!day.session || day.session.source === 'apple-health')) day.session = session;
    return d;
  }, `Health: ${k}`);
  // body weight goes to weight.json (one per day); a weigh-in you typed or told Claude is never overwritten
  if (weight) await apply('weight.json', w => {
    w = w && Array.isArray(w.entries) ? w : {version: 1, entries: []};
    if (w.entries.some(e => e.date === k)) return false;
    w.entries.push({date: k, kg: Math.round(weight * 10) / 10, source: 'apple-health'});
    w.entries.sort((a, b) => a.date.localeCompare(b.date));
    return w;
  }, `Weight: ${k} ${Math.round(weight * 10) / 10} kg (Apple Health)`);

  // tick habits whose health goals are met
  const habits = (await read('habits.json')).data?.habits || [];
  const met = habits.filter(h => h.health && !(h.end && k > h.end) && !(h.start && k < h.start) &&
    Object.entries(h.health).every(([f, goal]) => (health[f] ?? -1) >= goal)).map(h => h.id);
  let ticked = [];
  if (met.length) await apply('checks.json', c => {
    c = c || {}; const s = new Set(c[k] || []);
    ticked = met.filter(id => !s.has(id)); if (!ticked.length) return false;
    ticked.forEach(id => s.add(id)); c[k] = [...s]; return c;
  }, `Health: auto-tick ${met.length} habit(s) on ${k}`);

  const parts = [];
  if (health.steps != null) parts.push(`${health.steps.toLocaleString()} steps`);
  if (health.activeKcal != null) parts.push(`${health.activeKcal} active kcal`);
  if (health.exerciseMin != null) parts.push(`${health.exerciseMin} exercise min`);
  if (session) parts.push(`${session.name} ${session.minutes} min`);
  await out(`Saved ${k}: ${parts.join(' · ') || 'health data'}${ticked.length ? ` · ticked ${ticked.length} habit${ticked.length > 1 ? 's' : ''} ✓` : ''}`);
} catch (e) {
  await out('Habit Rings Health failed: ' + e.message);
}
Script.complete();
