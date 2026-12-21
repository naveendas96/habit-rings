// Habit Rings Health for Scriptable (iOS). Don't paste this file: paste health-loader.js.
// An iPhone Shortcut passes a Dictionary of today's Apple Health totals, e.g.
//   { steps: 10234, activeKcal: 620, restingKcal: 1850, exerciseMin: 48, restingHR: 61, weight: 87.2, date: "2026-12-09" }
// It saves them to days[date].health in log.json and the weight to weight.json (private repo), and ticks habits that have a "health" goal
// in habits.json (e.g. "health": {"steps": 10000}) once the numbers reach it. Uses the widget's token (Keychain).
const DATA_REPO = 'naveendas96/habit-rings-data';
const TOKEN_KEY = 'habit-rings-token';
const FIELDS = ['steps', 'activeKcal', 'restingKcal', 'exerciseMin', 'restingHR', 'distanceKm', 'cyclingKm'];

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
// Food from Apple Health (MyFitnessPal or any app that writes nutrition): the "Habit Rings Food" shortcut sends the last
// 7 days as kcal7/protein7/carbs7/fat7 = "2026-12-20=1720;2026-12-21=1650" (one daily total per date), so a meal
// logged late still reaches yesterday. Saved as days[date].nutrition in log.json; that day's food then comes from it.
const NUTRI = {kcal: 'kcal7', protein: 'protein7', carbs: 'carbs7', fat: 'fat7'};
const nutrition = {};
for (const [m, key] of Object.entries(NUTRI)) for (const part of String(p[key] ?? '').split(/[;\n]/)) {
  const [d, v] = part.split('=').map(x => x && x.trim()); const x = num(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '') || x == null || x < 0 || d > today) continue;
  (nutrition[d] ??= {})[m] = m === 'kcal' ? Math.round(x) : Math.round(x * 10) / 10;
}
for (const d of Object.keys(nutrition)) if (!(nutrition[d].kcal > 0)) delete nutrition[d];
const foodOnly = Object.values(NUTRI).some(f => f in p);
const health = {};
for (const f of FIELDS) { const v = num(p[f]); if (v != null) health[f] = f === 'restingHR' || f === 'steps' || /Kcal|Min$/.test(f) ? Math.round(v) : Math.round(v * 100) / 100; }
if (foodOnly) {
  if (!Object.keys(nutrition).length) { await out('No food in Apple Health for the last 7 days. Is MyFitnessPal allowed to write Nutrition to Health?'); Script.complete(); return; }
}
else if (!Object.keys(health).length && !num(p.weight)) {
  const got = JSON.stringify(args.shortcutParameter ?? args.plainTexts ?? null);
  await out(config.runsInApp && got === 'null' ? 'Run this from the Habit Rings Health shortcut: it sends today’s Apple Health numbers here.'
    : `No numbers found. The shortcut sent: ${String(got).slice(0, 200)}`);
  Script.complete(); return;
}
health.updated = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
const weight = num(p.weight);
// body composition from a smart scale (Renpho → Apple Health): body fat %, lean body mass (kg), BMI.
// Health can send body fat as 0.215 or 21.5: both mean 21.5 %.
const body = {};
{ let bf = num(p.bodyFat); if (bf != null && bf > 0 && bf <= 1) bf *= 100;
  if (bf != null && bf >= 2 && bf <= 70) body.bodyFat = Math.round(bf * 10) / 10;
  const lean = num(p.leanKg); if (lean != null && lean >= 20 && lean <= 200) body.leanKg = Math.round(lean * 10) / 10;
  const bmi = num(p.bmi); if (bmi != null && bmi >= 10 && bmi <= 70) body.bmi = Math.round(bmi * 10) / 10; }
// what the shortcut sent for body values we couldn't read (saved with the day, shown in the result) so a
// Health/Shortcuts quirk is easy to spot. Values are short scale readings, nothing sensitive.
const BODY_KEYS = {bodyFat: 'bodyFat', leanKg: 'leanKg', bmi: 'bmi'};
const unread = Object.keys(BODY_KEYS).filter(f => f in p && body[f] == null).map(f => `${f}=${JSON.stringify(p[f]).slice(0, 60)}`);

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

if (foodOnly) {
  try {
    const stamp = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    let changed = [];
    await apply('log.json', d => {
      d = d || {}; d.days = d.days || {}; changed = [];
      for (const [date, n] of Object.entries(nutrition)) {
        const day = d.days[date] = d.days[date] || {}, next = {...n, source: 'apple-health'};
        const same = day.nutrition && ['kcal', 'protein', 'carbs', 'fat'].every(m => day.nutrition[m] === next[m]);
        if (!same) { day.nutrition = {...next, updated: stamp}; changed.push(date); }
      }
      return changed.length ? d : false;
    }, `Food (Apple Health): ${Object.keys(nutrition).sort().join(', ')}`);
    const t = nutrition[today] || nutrition[Object.keys(nutrition).sort().at(-1)];
    const td = nutrition[today] ? 'today' : Object.keys(nutrition).sort().at(-1);
    await out(`Food saved for ${Object.keys(nutrition).length} day(s)${changed.length ? ` (${changed.length} updated)` : ', nothing new'}. ${td}: ${t.kcal.toLocaleString()} kcal${t.protein != null ? ` · ${t.protein} g protein` : ''}${t.carbs != null ? ` · ${t.carbs} g carbs` : ''}${t.fat != null ? ` · ${t.fat} g fat` : ''}`);
  } catch (e) { await out('Habit Rings Food failed: ' + e.message); }
  Script.complete(); return;
}

try {
  let dayHealth = health;
  await apply('log.json', d => {
    d = d || {}; d.days = d.days || {};
    const day = d.days[k] = d.days[k] || {};
    day.health = dayHealth = {...(day.health || {}), ...health};
    if (unread.length) day.scaleUnread = unread.join(' · '); else if (Object.keys(body).length) delete day.scaleUnread;
    return d;
  }, `Health: ${k}`);
  // body weight goes to weight.json (one per day). A weigh-in you typed or told Claude keeps its kg, but gets the
  // scale's body fat / lean mass / BMI added; an earlier Apple Health one that day is updated to the latest.
  // The shortcut looks back 30 days for the latest weigh-in (so a day without one doesn't stop it), so the
  // reading may be an old one: skip it when it's identical to the last Apple Health weigh-in saved before today.
  let staleWeight = false;
  if (weight) await apply('weight.json', w => {
    w = w && Array.isArray(w.entries) ? w : {version: 1, entries: []};
    const kg = Math.round(weight * 10) / 10, old = w.entries.find(e => e.date === k);
    const prev = w.entries.filter(e => e.date < k && e.source === 'apple-health').sort((a, b) => a.date.localeCompare(b.date)).at(-1);
    if (!old && prev && prev.kg === kg && ['bodyFat', 'leanKg', 'bmi'].every(f => body[f] == null || prev[f] === body[f])) { staleWeight = true; return false; }
    if (old){
      const next = {...old, ...body, ...(old.source === 'apple-health' ? {kg} : {})};
      if (JSON.stringify(next) === JSON.stringify(old)) return false;
      Object.assign(old, next); return w;
    }
    w.entries.push({date: k, kg, ...body, source: 'apple-health'});
    w.entries.sort((a, b) => a.date.localeCompare(b.date));
    return w;
  }, `Weight: ${k} ${Math.round(weight * 10) / 10} kg (Apple Health)`);

  // tick habits whose health goals are met
  const habitsFile = (await read('habits.json')).data || {};
  const habits = habitsFile.habits || [];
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
  if (health.cyclingKm) parts.push(`${health.cyclingKm} km cycling`);
  if (unread.length) parts.push(`couldn't read ${unread.join(', ')}`);
  else if (weight && !Object.keys(body).length && !staleWeight) parts.push('no body fat sent');
  if (weight && staleWeight) parts.push('no new weigh-in today');
  else if (weight) parts.push(`${Math.round(weight * 10) / 10} kg${body.bodyFat ? ` · ${body.bodyFat}% fat` : ''}`);
  // streak restore earned today? (same rules as core.js restoreRules: settings.streakRestore.earn)
  const rules = habitsFile.settings?.streakRestore?.earn?.length ? habitsFile.settings.streakRestore.earn
    : [{name: '15k steps', steps: 15000}, {name: '5 km cycling', cyclingKm: 5}];
  const nums = r => Object.entries(r).filter(([f, v]) => FIELDS.includes(f) && typeof v === 'number');
  const won = rules.find(r => nums(r).length && nums(r).every(([f, v]) => (dayHealth[f] ?? -1) >= v));
  if (won) parts.push(`♻️ streak restore earned (${won.name || 'extra effort'})`);
  await out(`Saved ${k}: ${parts.join(' · ') || 'health data'}${ticked.length ? ` · ticked ${ticked.length} habit${ticked.length > 1 ? 's' : ''} ✓` : ''}`);
} catch (e) {
  await out('Habit Rings Health failed: ' + e.message);
}
Script.complete();
