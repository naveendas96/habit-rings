// Habit Rings Health for Scriptable (iOS). Don't paste this file: paste health-loader.js (Settings → Apple Health).
// The "Habit Rings Sync" iPhone Shortcut (scripts/build-sync-shortcut.py) runs it in stages with Apple Health numbers.
// Every value can carry its date, so a missed day fills in on the next run:
//   steps: "2026-12-20=11533;2026-12-21=5993"          one daily total per date (activity: last 3 days)
//   weight: "2026-12-18=86.1@RENPHO Health"            the latest sample, its date and the app that wrote it
//   kcal / protein / carbs / fat: "2026-12-20=1720;…"  food logged in MyFitnessPal (or any app) → Apple Health, last 7 days
//   mealKcal / mealProtein / mealCarbs / mealFat: "2026-12-20 08:15=420;…"  the same, sample by sample (meals)
// A plain number means today (older shortcuts send { steps: 10234, weight: 87.2, … }).
// {check: 1} answers "skip" when a sync reached the data repo in the last 30 minutes (the automation fires on every app open), else nothing.
// {check: 1, input: "force"} (the app's ⟳ Sync button runs the shortcut with the text "force") always goes on.
// Saves to the private data repo: days[date].health and days[date].nutrition in log.json, weigh-ins in weight.json, and
// ticks habits that have a "health" goal in habits.json (e.g. "health": {"steps": 10000}) once a day's numbers reach it.
// MyFitnessPal food names (optional): Apple Health only gets each meal's numbers, so with MyFitnessPal turned on (run this
// script once in Scriptable and sign in there) the activity run also reads your MyFitnessPal diary page for today,
// yesterday and the days missed since the last read (at most a week), even when Apple Health has no food; the food run
// reads it again for the days whose food just changed → days[date].mfp = {items: [{meal, name, portion, kcal, protein, carbs, fat}], updated}.
const SITE_URL = typeof SITE === 'string' && SITE ? SITE : 'https://naveendas96.github.io/habit-rings/';
const DATA_REPO = (() => { const m = SITE_URL.match(/^https:\/\/([^.]+)\.github\.io\/([^/]+)/i); return m ? `${m[1]}/${m[2]}-data` : 'naveendas96/habit-rings-data'; })();
const TOKEN_KEY = 'habit-rings-token';
const FIELDS = ['steps', 'activeKcal', 'restingKcal', 'exerciseMin', 'restingHR', 'distanceKm', 'cyclingKm'];
const MACROS = ['kcal', 'protein', 'carbs', 'fat'];
const BODY = ['bodyFat', 'leanKg', 'bmi'];
const COOLDOWN_MIN = 30;
const MFP_KEY = 'habit-rings-mfp';                    // set once you've signed in to MyFitnessPal here
const MFP_DIARY = 'https://www.myfitnesspal.com/food/diary';
// the shortcut asks Health for one day more than it keeps ("last 4 days" may start mid-day), so the oldest is dropped
const KEEP_DAYS = {activity: 3, food: 7};

const out = msg => { Script.setShortcutOutput(msg); if (config.runsInApp) { const a = new Alert(); a.title = 'Habit Rings Health'; a.message = msg; a.addAction('OK'); return a.present(); } };
// "11,533" and "1,712.4" use a thousands comma; "8,42" (some locales) a decimal one
const num = v => { if (v == null) return null; let t = String(v).trim();
  t = /^-?\d+,\d{1,2}$/.test(t.replace(/[^0-9,.\-]/g, '')) ? t.replace(',', '.') : t.replace(/,/g, '');
  const x = parseFloat(t.replace(/[^0-9.\-]/g, '')); return Number.isFinite(x) ? x : null; };
const pad = n => String(n).padStart(2, '0');
const now = new Date();
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const stamp = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const fm = FileManager.local();
// when a sync last reached the data repo; a sync that fails never starts the cooldown
const lastRunFile = fm.joinPath(fm.documentsDirectory(), 'habit-rings-health-last-sync.txt');
// the day the MyFitnessPal diary was last read completely
const lastDiaryFile = fm.joinPath(fm.documentsDirectory(), 'habit-rings-mfp-last-read.txt');

// The Shortcut may send a Dictionary, JSON text, or plain text like "steps: 10234, activeKcal: 620"
let p = args.shortcutParameter;
if (p == null && args.plainTexts && args.plainTexts.length) p = args.plainTexts.join('\n');
if (typeof p === 'string') {
  try { p = JSON.parse(p); }
  catch { p = Object.fromEntries([...p.matchAll(/"?([A-Za-z]+)"?\s*[:=]\s*"?(-?\d[\d.,]*)/g)].map(m => [m[1], m[2].replace(/[.,]$/, '')])); }
}
p = p && typeof p === 'object' ? p : {};
const dayOf = isDate(p.date) ? p.date : today;

// cooldown check: the first stage of the shortcut asks before reading Health at all
if (p.check != null) {
  if (String(p.input ?? '').trim() === 'force') { Script.complete(); return; }   // the app's Sync button: no cooldown
  const last = fm.fileExists(lastRunFile) ? Number(fm.readString(lastRunFile)) : 0;
  if (Date.now() - last < COOLDOWN_MIN * 60e3) { Script.setShortcutOutput('skip'); Script.complete(); return; }
  Script.complete(); return;      // no output = go on (the shortcut's If only offers "has any value" for a script result)
}

let token = Keychain.contains(TOKEN_KEY) ? Keychain.get(TOKEN_KEY) : null;
if (!token && config.runsInApp) {
  const a = new Alert(); a.title = 'GitHub token';
  a.message = 'Paste the same GitHub token you use in the Habit Rings app (Contents: read & write on habit-rings-data). It stays in this iPhone’s Keychain.';
  a.addSecureTextField('github_pat_…'); a.addAction('Save'); a.addCancelAction('Cancel');
  if (await a.present() === 0) { const t = a.textFieldValue(0).trim(); if (t) { Keychain.set(TOKEN_KEY, t); token = t; } }
}
if (!token) { await out('No token yet: run this script once in Scriptable and paste your GitHub token.'); Script.complete(); return; }

// "date=value[@source];date=value" → [{date, v, source}]; a bare number is one value for dayOf
function series(raw){
  if (raw == null || raw === '') return [];
  if (typeof raw === 'number') return [{date: dayOf, v: raw}];
  const s = String(raw);
  if (!s.includes('=')) { const v = num(s); return v == null ? [] : [{date: dayOf, v}]; }
  return s.split(/[;\n]/).map(part => {
    const i = part.indexOf('='); if (i < 0) return null;
    const date = part.slice(0, i).trim(), rest = part.slice(i + 1), at = rest.indexOf('@');
    const v = num(at < 0 ? rest : rest.slice(0, at));
    return isDate(date) && date <= today && v != null ? {date, v, source: at < 0 ? undefined : rest.slice(at + 1).trim()} : null;
  }).filter(Boolean);
}
const since = n => { const x = new Date(now); x.setDate(x.getDate() - (n - 1)); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const recent = (list, n) => list.filter(x => x.date >= since(n));
const round = (f, v) => f === 'restingHR' || f === 'steps' || /Kcal|Min$/.test(f) ? Math.round(v) : Math.round(v * 100) / 100;

// activity: days[date].health
const health = {};
for (const f of FIELDS) for (const {date, v} of recent(series(p[f]), f === 'restingHR' ? 7 : KEEP_DAYS.activity)) if (v >= 0) (health[date] ??= {})[f] = round(f, v);
// food: days[date].nutrition (kcal7… are the names the first food shortcut used)
const nutrition = {};
for (const m of MACROS) for (const {date, v} of recent(series(p[m] ?? p[m + '7']), KEEP_DAYS.food)) if (v >= 0) (nutrition[date] ??= {})[m] = m === 'kcal' ? Math.round(v) : Math.round(v * 10) / 10;
for (const d of Object.keys(nutrition)) if (!(nutrition[d].kcal > 0)) delete nutrition[d];
// meals: "2026-12-21 10:41=520;…", each food sample with its time (MyFitnessPal writes one per meal). Samples at the
// same minute are one meal → days[date].nutrition.meals [{time, kcal, protein, carbs, fat}], shown on the food card.
const MEAL_KEYS = {kcal: 'mealKcal', protein: 'mealProtein', carbs: 'mealCarbs', fat: 'mealFat'}, mealsBy = {};
for (const m of MACROS) for (const part of String(p[MEAL_KEYS[m]] ?? '').split(/[;\n]/)) {
  const x = part.match(/^\s*(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2})\s*=\s*([^@]+)/); if (!x) continue;
  const date = x[1], time = x[2].padStart(5, '0'), v = num(x[3]);
  if (!nutrition[date] || v == null || v < 0) continue;
  const meal = (mealsBy[date] ??= {})[time] ??= {time};
  meal[m] = (meal[m] || 0) + v;
}
for (const [date, by] of Object.entries(mealsBy)) {
  const meals = Object.values(by).filter(x => x.kcal > 0).sort((a, b) => a.time.localeCompare(b.time))
    .map(x => ({time: x.time, ...Object.fromEntries(MACROS.filter(m => x[m] != null).map(m => [m, m === 'kcal' ? Math.round(x[m]) : Math.round(x[m] * 10) / 10]))}));
  if (meals.length) nutrition[date].meals = meals;
}
// weigh-ins: weight.json. Health can send body fat as 0.215 or 21.5: both mean 21.5 %.
// The shortcut sends the latest few weights, newest first, so an app's echo (MyFitnessPal) can't hide the scale's
// reading from earlier that day: each date keeps its newest weight from an app that isn't ignored (below).
const weighins = {}, weighAll = {}, unread = [];
for (const {date, v, source} of series(p.weight)) if (v >= 20 && v <= 400) (weighAll[date] ??= []).push({kg: Math.round(v * 10) / 10, source});
for (const [date, all] of Object.entries(weighAll)) weighins[date] = all[0];
const bodyByDate = {};
for (const f of BODY) {
  const got = series(p[f]);
  if (p[f] != null && p[f] !== '' && !got.length) unread.push(`${f}=${JSON.stringify(p[f]).slice(0, 60)}`);
  for (let {date, v} of got) {
    if (f === 'bodyFat' && v > 0 && v <= 1) v *= 100;
    const ok = f === 'bodyFat' ? v >= 2 && v <= 70 : f === 'leanKg' ? v >= 20 && v <= 200 : v >= 10 && v <= 70;
    if (ok) (bodyByDate[date] ??= {})[f] = Math.round(v * 10) / 10; else unread.push(`${f}=${v}`);
  }
}

const setup = config.runsInApp && args.shortcutParameter == null && !(args.plainTexts || []).length;   // opened in Scriptable
if (!setup && !Object.keys(health).length && !Object.keys(nutrition).length && !Object.keys(weighins).length && !Object.keys(bodyByDate).length && !unread.length) {
  const food = MACROS.some(m => m in p || m + '7' in p);
  const got = JSON.stringify(args.shortcutParameter ?? args.plainTexts ?? null);
  await out(food ? 'No food in Apple Health for the last 7 days. Is your food app allowed to write Nutrition to Health?'
    : config.runsInApp && got === 'null' ? 'Run this from the Habit Rings Sync shortcut: it sends your Apple Health numbers here.'
    : `No numbers found. The shortcut sent: ${String(got).slice(0, 200)}`);
  Script.complete(); return;
}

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
// ---- MyFitnessPal diary: read in a web view that keeps your MyFitnessPal sign-in (this script never sees the password)
// Runs inside the diary page; the same table python-myfitnesspal reads: tr.meal_header, then one row per food.
function mfpPage(){
  const heads = [...document.querySelectorAll('tr.meal_header')];
  if (!heads.length) return JSON.stringify({signedIn: false, url: location.href});
  // headings may carry units ("Calories kcal", "Carbs g"): match the nutrient name, not the whole text
  const key = t => { t = t.toLowerCase(); const m = t.match(/calor|kcal|kilojoule|kj\b|carb|fat|protein/); return !m ? t.trim() : m[0].startsWith('calor') || m[0] === 'kcal' ? 'calories'
    : m[0].startsWith('kilo') || m[0] === 'kj' ? 'kilojoules' : m[0] === 'carb' ? 'carbs' : m[0]; };
  const cols = [...heads[0].querySelectorAll('td')].slice(1).map(td => key(td.textContent || ''));
  const val = td => { const v = td && (td.querySelector('.macro-value') || td); const x = v ? parseFloat(String(v.textContent).replace(/[^0-9.\-]/g, '')) : NaN; return Number.isFinite(x) ? x : null; };
  const stop = r => /meal_header|bottom|total|spacer/.test(r.className || '');
  const seen = [];
  const meals = heads.map(h => {
    const td0 = h.querySelector('td'), items = [];
    for (let r = h.nextElementSibling; r && !stop(r); r = r.nextElementSibling) {
      const tds = [...r.querySelectorAll('td')]; if (tds.length < 2) continue;
      const name = ((tds[0].querySelector('a') || tds[0]).textContent || '').replace(/\s+/g, ' ').trim();
      if (seen.length < 4) seen.push(`${r.className || '-'}: ${name.slice(0, 30)} | ${tds.slice(1, 3).map(t => String(t.textContent).trim().slice(0, 12)).join(' | ')}`);
      if (name) items.push({name, ...Object.fromEntries(cols.map((c, i) => [c, val(tds[i + 1])]))});
    }
    return {meal: (td0 ? td0.textContent : '').replace(/\s+/g, ' ').trim(), items};
  });
  return JSON.stringify({signedIn: true, meals, debug: {cols, rows: seen, heads: heads.length}});
}
// page result → [{meal, name, portion, kcal, protein, carbs, fat}]; "Eggs - Whole, 2 large" → name "Eggs - Whole", portion "2 large"
function mfpItems(page){
  const r1 = x => x == null ? undefined : Math.round(x * 10) / 10, out = [];
  for (const m of page.meals || []) for (const x of m.items || []) {
    const kcal = x.calories ?? (x.kilojoules != null ? x.kilojoules / 4.184 : null);
    if (kcal == null) continue;
    const cut = x.name.match(/^(.*\S),\s*((?:\d|[½¼¾⅓]).*)$/);
    const item = {meal: m.meal || 'Food', name: cut ? cut[1] : x.name, portion: cut ? cut[2] : undefined, kcal: Math.round(kcal),
      protein: r1(x.protein), carbs: r1(x.carbohydrates ?? x.carbs), fat: r1(x.fat)};
    out.push(Object.fromEntries(Object.entries(item).filter(([, v]) => v !== undefined)));
  }
  return out;
}
const mfpRead = async (wv, date) => { await wv.loadURL(`${MFP_DIARY}?date=${date}`); return JSON.parse(await wv.evaluateJavaScript(`(${mfpPage})()`)); };
// a page that never finishes loading must not hold up the rest of the shortcut
function within(ms, work){
  let timer;
  const late = new Promise((_, no) => { timer = Timer.schedule(ms, false, () => no(new Error('the diary did not open in time'))); });
  return Promise.race([work, late]).finally(() => timer.invalidate());
}
// read the diary for these dates (newest first) and save what changed
// → {saved: [dates], items: count, all: every date was read} or {signedIn: false}
async function mfpSync(dates, wv = new WebView()){
  const byDate = {}, until = Date.now() + 30e3; let lastDebug = null, all = true;
  for (const date of [...dates].sort().reverse()) {
    if (Date.now() > until) { all = false; break; }
    let page;
    try { page = await within(15e3, mfpRead(wv, date)); }
    catch (e) { if (!Object.keys(byDate).length) throw e; all = false; break; }   // keep the days already read
    if (!page.signedIn) return {signedIn: false};
    byDate[date] = mfpItems(page);
    lastDebug ??= page.debug;
  }
  let saved = [];
  await apply('log.json', d => {
    d = d || {}; d.days = d.days || {}; saved = [];
    for (const [date, items] of Object.entries(byDate)) {
      const day = d.days[date];
      if (!day && !items.length) continue;
      if (JSON.stringify(day?.mfp?.items || []) === JSON.stringify(items)) continue;
      d.days[date] = {...(day || {}), mfp: {items, updated: stamp}}; saved.push(date);
    }
    return saved.length ? d : false;
  }, `MyFitnessPal diary: ${Object.keys(byDate).sort().join(', ')}`);
  const items = Object.values(byDate).reduce((s, x) => s + x.length, 0);
  // nothing read although the diary opened: say what the page looked like, so the reader can be fixed
  const why = !items && lastDebug ? ` (page: ${lastDebug.heads} meals, columns ${lastDebug.cols.join('/')}, rows ${lastDebug.rows.join(' ; ') || 'none'})` : '';
  return {signedIn: true, saved, items, why, all, today: (byDate[today] || []).length, todayKcal: (byDate[today] || []).reduce((s, x) => s + x.kcal, 0)};
}
const ymdOf = x => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
const daysBack = n => Array.from({length: n}, (_, i) => { const x = new Date(); x.setDate(x.getDate() - (n - 1 - i)); return ymdOf(x); });

// opened in Scriptable: turn MyFitnessPal food names on (sign in once), or off
if (setup) {
  try {
    const wv = new WebView();
    let page = await mfpRead(wv, today);
    if (!page.signedIn) {
      const a = new Alert(); a.title = 'MyFitnessPal food names';
      a.message = 'Apple Health only gets each meal\'s calories. To show what you ate, sign in to MyFitnessPal on the next page. When your food diary shows, tap Close (top left). The sign-in stays in Scriptable; your password is never saved by Habit Rings.';
      a.addAction('Sign in'); a.addCancelAction('Not now');
      if (await a.present() === -1) { await out('Run this from the Habit Rings Sync shortcut: it sends your Apple Health numbers here.'); Script.complete(); return; }
      await wv.loadURL(MFP_DIARY); await wv.present(true);
      page = await mfpRead(wv, today);
    }
    if (!page.signedIn) { await out('MyFitnessPal: not signed in yet. Run this script again to try once more.'); Script.complete(); return; }
    Keychain.set(MFP_KEY, 'on');
    const r = await mfpSync(daysBack(3), wv);
    if (!r.signedIn) { await out('MyFitnessPal: signed out while reading. Run this script again.'); Script.complete(); return; }
    await out(`MyFitnessPal connected ✓ ${r.items} food item${r.items === 1 ? '' : 's'} in the last 3 days${r.why}${r.saved.length ? `, saved ${r.saved.join(', ')}` : ''}. Every sync now brings today's and yesterday's food names.`);
  } catch (e) { await out('MyFitnessPal: ' + e.message); }
  Script.complete(); return;
}

// what this run read, for the app's sync panel: status.json {health|food|scale: {at, ok, ...}}. Never fails the sync.
const sent = {health: Object.keys(health).length > 0, food: MACROS.some(m => p[m] != null || p[m + '7'] != null), scale: p.weight != null};
async function saveStatus(ok, extra = {}, which = Object.keys(sent).filter(k => sent[k])){
  if (!which.length) return;
  const at = new Date().toISOString();
  try { await apply('status.json', d => { d = d || {}; for (const k of which) d[k] = {at, ok, ...(extra[k] || {})}; return d; }, `Status: ${which.join(', ')} ${ok ? 'checked' : 'failed'}`); } catch (e) {}
}

const same = (a, b, keys) => !!a && keys.every(k => a[k] === b[k]);
const list = o => Object.keys(o).sort();

try {
  const parts = [];
  // 1. log.json: activity and food per date, only what changed
  let changed = [], foodChanged = [];
  const dayHealth = {}, foodInfo = {};
  if (Object.keys(health).length || Object.keys(nutrition).length || unread.length || Object.keys(bodyByDate).length) await apply('log.json', d => {
    d = d || {}; d.days = d.days || {}; changed = []; foodChanged = [];
    for (const [date, h] of Object.entries(health)) {
      const day = d.days[date] = d.days[date] || {};
      if (!same(day.health, h, Object.keys(h))) { day.health = {...(day.health || {}), ...h, updated: stamp}; changed.push(date); }
      dayHealth[date] = day.health;
    }
    for (const [date, n] of Object.entries(nutrition)) {
      const day = d.days[date] = d.days[date] || {};
      const newMeals = n.meals && JSON.stringify(day.nutrition?.meals) !== JSON.stringify(n.meals);   // older shortcuts send no meals
      if (!same(day.nutrition, n, MACROS) || newMeals) { day.nutrition = {...n, source: 'apple-health', updated: stamp}; changed.push(date); foodChanged.push(date); }
    }
    // food moved to another day (or deleted) in the food app: Health sent the week without that day, so its old total goes
    // (only the current shortcut, which sends meals, always sends the whole week)
    if (Object.keys(nutrition).length && p.mealKcal != null) for (const [date, day] of Object.entries(d.days))
      if (date >= since(KEEP_DAYS.food) && date <= today && day.nutrition?.source === 'apple-health' && !nutrition[date]) { delete day.nutrition; changed.push(date); foodChanged.push(date); }
    const day = d.days[dayOf] || {};
    if (unread.length) { if (day.scaleUnread !== unread.join(' · ')) { day.scaleUnread = unread.join(' · '); d.days[dayOf] = day; changed.push(dayOf); } }
    else if (Object.keys(bodyByDate).length && day.scaleUnread) { delete day.scaleUnread; changed.push(dayOf); }
    return changed.length ? d : false;
  }, `Health: ${[...new Set([...list(health), ...list(nutrition)])].join(', ') || dayOf}`);

  // 2. weight.json: one weigh-in per date. A weigh-in you typed keeps its kg but gets the scale's body values;
  // an Apple Health one is updated to the latest reading. Weights from apps in settings.health.ignoreWeightFrom
  // (default: MyFitnessPal, which only echoes the weight you type there) are skipped.
  let habitsFile = null;
  const habitsData = async () => habitsFile ??= ((await read('habits.json')).data || {});
  const newWeigh = [];
  if (Object.keys(weighins).length || Object.keys(bodyByDate).length) {
    const ignore = ((await habitsData()).settings?.health?.ignoreWeightFrom || ['MyFitnessPal']).map(s => s.toLowerCase());
    const ignored = w => w.source && ignore.some(s => w.source.toLowerCase().includes(s));
    for (const [date, all] of Object.entries(weighAll)) { const w = all.find(x => !ignored(x)); if (w) weighins[date] = w; else delete weighins[date]; }
    await apply('weight.json', wf => {
      wf = wf && Array.isArray(wf.entries) ? wf : {version: 1, entries: []};
      wf.entries.sort((a, b) => a.date.localeCompare(b.date));
      let dirty = false; newWeigh.length = 0;
      // an older shortcut sends the latest weigh-in of the last 30 days without its date: an identical reading to the
      // last Apple Health weigh-in is that old one, not a new one for today
      const undated = p.weight != null && !String(p.weight).includes('=');
      const prev = wf.entries.filter(e => e.date < dayOf && e.source === 'apple-health').at(-1);
      if (undated && weighins[dayOf] && !wf.entries.some(e => e.date === dayOf) && prev && prev.kg === weighins[dayOf].kg &&
          BODY.every(f => bodyByDate[dayOf]?.[f] == null || prev[f] === bodyByDate[dayOf][f])) { delete weighins[dayOf]; delete bodyByDate[dayOf]; }
      for (const date of [...new Set([...list(weighins), ...list(bodyByDate)])]) {
        const w = weighins[date], body = bodyByDate[date] || {}, old = wf.entries.find(e => e.date === date);
        if (old) {
          const next = {...old, ...body, ...(w && old.source === 'apple-health' ? {kg: w.kg} : {})};
          if (JSON.stringify(next) !== JSON.stringify(old)) { Object.assign(old, next); dirty = true; newWeigh.push(date); }
        } else if (w) {
          wf.entries.push({date, kg: w.kg, ...body, source: 'apple-health', ...(w.source ? {via: w.source} : {})});
          dirty = true; newWeigh.push(date);
        }
      }
      wf.entries.sort((a, b) => a.date.localeCompare(b.date));
      return dirty ? wf : false;
    }, `Weight: ${list(weighins).join(', ') || list(bodyByDate).join(', ')} (Apple Health)`);
  }

  // 3. tick habits whose health goals are met, on each day we got numbers for
  let ticked = 0;
  if (Object.keys(health).length) {
    const habits = (await habitsData()).habits || [];
    const metOn = date => habits.filter(h => h.health && !(h.end && date > h.end) && !(h.start && date < h.start) &&
      Object.entries(h.health).every(([f, goal]) => ((dayHealth[date] || health[date])[f] ?? -1) >= goal)).map(h => h.id);
    const met = Object.fromEntries(list(health).map(date => [date, metOn(date)]).filter(([, ids]) => ids.length));
    if (Object.keys(met).length) await apply('checks.json', c => {
      c = c || {}; ticked = 0;
      for (const [date, ids] of Object.entries(met)) {
        const s = new Set(c[date] || []), add = ids.filter(id => !s.has(id));
        if (add.length) { add.forEach(id => s.add(id)); c[date] = [...s]; ticked += add.length; }
      }
      return ticked ? c : false;
    }, `Health: auto-tick habits on ${Object.keys(met).join(', ')}`);
  }

  // summary: the latest day of activity (today on a normal run), food, weigh-in
  const latest = list(health).at(-1), h = latest ? (dayHealth[latest] || health[latest]) : null;
  if (h) {
    const bits = [];
    if (h.steps != null) bits.push(`${h.steps.toLocaleString()} steps`);
    if (h.activeKcal != null) bits.push(`${h.activeKcal} active kcal`);
    if (h.exerciseMin != null) bits.push(`${h.exerciseMin} exercise min`);
    if (h.cyclingKm) bits.push(`${h.cyclingKm} km cycling`);
    parts.push(`${latest === today ? 'today' : latest}: ${bits.join(' · ')}`);
  }
  const food = nutrition[today] ? today : list(nutrition).at(-1);
  if (food) { const n = nutrition[food]; parts.push(`food ${food === today ? 'today' : food}: ${n.kcal.toLocaleString()} kcal${n.protein != null ? ` · ${n.protein} g protein` : ''}`); }
  const wd = list(weighins).filter(d => newWeigh.includes(d)).at(-1);
  if (wd) { const b = bodyByDate[wd] || {}; parts.push(`${wd === today ? '' : wd + ' '}${weighins[wd].kg} kg${b.bodyFat ? ` · ${b.bodyFat}% fat` : ''}`); }
  else if (series(p.weight).length) parts.push('no new weigh-in today');
  else if (newWeigh.length) parts.push('body composition added');
  if (unread.length) parts.push(`couldn't read ${unread.join(', ')}`);
  // streak restore earned today? (same rules as core.js restoreRules: settings.streakRestore.earn)
  if (health[today]) {
    const settings = (habitsFile || {}).settings || {};
    const rules = settings.streakRestore?.earn?.length ? settings.streakRestore.earn : [{name: '15k steps', steps: 15000}, {name: '5 km cycling', cyclingKm: 5}];
    const nums = r => Object.entries(r).filter(([f, v]) => FIELDS.includes(f) && typeof v === 'number');
    const won = rules.find(r => nums(r).length && nums(r).every(([f, v]) => ((dayHealth[today] || health[today])[f] ?? -1) >= v));
    if (won) parts.push(`♻️ streak restore earned (${won.name || 'extra effort'})`);
  }
  // MyFitnessPal food names (never fails the Health sync)
  const readDiary = async (dates, catchUp = false) => {
    try {
      const r = await mfpSync(dates);
      foodInfo.diary = r.signedIn ? 'read' : 'signed-out';
      if (!r.signedIn) { parts.push('MyFitnessPal signed out: run Habit Rings Health in Scriptable to sign in again'); return; }
      foodInfo.items = r.today; foodInfo.kcal = nutrition[today]?.kcal || r.todayKcal;
      if (catchUp && r.all) fm.writeString(lastDiaryFile, today);
      changed.push(...r.saved); parts.push(`${r.items} MyFitnessPal item${r.items === 1 ? '' : 's'}${r.why}`);
    } catch (e) { Object.assign(foodInfo, {ok: false, diary: 'failed', note: 'the MyFitnessPal diary did not open'}); parts.push('MyFitnessPal items: ' + e.message); }
  };
  const diaryOn = Keychain.contains(MFP_KEY), hasFood = Object.keys(nutrition).length > 0;
  if (diaryOn && hasFood) await readDiary([...new Set([...foodChanged, ...daysBack(2)])]);
  await saveStatus(true, {food: {kcal: nutrition[today]?.kcal || 0, ...foodInfo}});
  fm.writeString(lastRunFile, String(Date.now()));   // reached the data repo: start the 30-minute cooldown
  // on the activity run, after its own numbers are safe: when Apple Health has no food the shortcut stops before its food step
  if (diaryOn && !hasFood && sent.health) {
    const last = fm.fileExists(lastDiaryFile) ? fm.readString(lastDiaryFile).trim() : '';
    await readDiary(daysBack(7).filter(d => d >= last || daysBack(2).includes(d)), true);
    await saveStatus(true, {food: {kcal: 0, ...foodInfo}}, ['food']);
  }
  const days = [...new Set([...changed, ...newWeigh])].length;
  await out(`${days ? `Saved ${days} day${days > 1 ? 's' : ''}` : 'Up to date'}${parts.length ? ': ' + parts.join(' · ') : ''}${ticked ? ` · ticked ${ticked} habit${ticked > 1 ? 's' : ''} ✓` : ''}`);
} catch (e) {
  await saveStatus(false);
  await out('Habit Rings Health failed: ' + e.message);
}
Script.complete();
