// Habit Rings widget for the Scriptable app (iOS).
// Don't paste this file into Scriptable: paste the short loader (widget-loader.js), which always runs the
// latest version of this file from the website. Runs inside an async function, so `return` ends it.
// Supports: Home Screen small / medium / large, Lock Screen circular / rectangular / inline.

const SITE = 'https://naveendas96.github.io/habit-rings/';
const DATA_REPO = 'naveendas96/habit-rings-data';     // private: habits.json, checks.json, food.json, weight.json
const TOKEN_KEY = 'habit-rings-token';

/* ---------- storage + network ---------- */
const fm = FileManager.local();
const dir = fm.joinPath(fm.documentsDirectory(), 'habit-rings');
if (!fm.fileExists(dir)) fm.createDirectory(dir, true);
const cachePath = n => fm.joinPath(dir, n);
async function cached(name, load){            // fresh copy when online, last good copy when not
  try {
    const v = await load();
    fm.writeString(cachePath(name), typeof v === 'string' ? v : JSON.stringify(v));
    return {v, fresh: true};
  } catch (e) {
    if (!fm.fileExists(cachePath(name))) throw e;
    const s = fm.readString(cachePath(name));
    return {v: name.endsWith('.json') ? JSON.parse(s) : s, fresh: false};
  }
}
async function getText(url, headers){
  const r = new Request(url); if (headers) r.headers = headers;
  const s = await r.loadString();
  if (r.response.statusCode !== 200) throw new Error(`${r.response.statusCode} for ${url.split('?')[0].split('/').pop()}`);
  return s;
}
const ghFile = (repo, path, token) => getText(`https://api.github.com/repos/${repo}/contents/${path}?t=${Date.now()}`,
  {Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.raw+json'}).then(JSON.parse);

/* ---------- token setup (run the script inside Scriptable once) ---------- */
async function askToken(){
  const a = new Alert();
  a.title = 'Habit Rings widget';
  a.message = 'Paste the same GitHub token you use in the Habit Rings app. It needs access to habit-rings and habit-rings-data. It is stored in this iPhone’s Keychain.';
  a.addSecureTextField('github_pat_…', '');
  a.addAction('Save');
  a.addCancelAction('Cancel');
  if (await a.present() === -1) return null;
  const t = a.textFieldValue(0).trim();
  if (t) Keychain.set(TOKEN_KEY, t);
  return t || null;
}
let token = Keychain.contains(TOKEN_KEY) ? Keychain.get(TOKEN_KEY) : null;
if (config.runsInApp && !token) token = await askToken();

/* ---------- load data ---------- */
let core, data, checks = {}, snoozes = {}, problem = null, stale = false;
let FD = null, food = null, weightFile = null, logFile = null;     // food.js + food.json / weight.json / log.json
const loadModule = src => { const names = [...src.matchAll(/^export (?:const|function) (\w+)/gm)].map(m => m[1]);
  return new Function(src.replace(/^export /gm, '') + `\nreturn {${names.join(',')}};`)(); };
try {
  const src = await cached('core.js', () => getText(SITE + 'core.js?t=' + Date.now()));
  core = loadModule(src.v);
  if (token){                                  // habits and ticks both live in the private repo
    const h = await cached('habits.json', () => ghFile(DATA_REPO, 'habits.json', token));
    data = h.v; stale = stale || !h.fresh;
    try { const c = await cached('checks.json', () => ghFile(DATA_REPO, 'checks.json', token)); checks = c.v; stale = stale || !c.fresh; }
    catch (e) { problem = 'Can’t read ticks: ' + e.message; }
    try { snoozes = (await cached('snoozes.json', () => ghFile(DATA_REPO, 'snoozes.json', token))).v; } catch {}   // optional file
    // food: calories left today. Same maths as the app (food.js); missing files just mean nothing logged yet.
    try {
      FD = loadModule((await cached('food.js', () => getText(SITE + 'food.js?t=' + Date.now()))).v);
      const opt = async n => { try { const r = await cached(n, () => ghFile(DATA_REPO, n, token)); stale = stale || !r.fresh; return r.v; } catch { return null; } };
      [food, weightFile, logFile] = await Promise.all([opt('food.json'), opt('weight.json'), opt('log.json')]);
    } catch (e) { FD = null; }
  } else problem = 'Open Scriptable to add your token';
} catch (e) {
  problem = 'Offline: ' + e.message;
}

/* ---------- look ---------- */
// the app's Bento look: porcelain page, tinted tiles; follows the phone's light/dark by itself
const dyn = (light, dark) => Color.dynamic(new Color(light), new Color(dark));
const BG = dyn('#f3f5fa', '#10131c');
const TEXT = dyn('#151a2d', '#f3f5fa');
const MUTED = dyn('#4d5468', '#b9bfd0');
const ACCENT = dyn('#0b59ea', '#8db4ff');
const ORANGE = dyn('#9a4a00', '#ffb35c');
const RED = dyn('#b3261e', '#ff9d94');
const GREEN = dyn('#17693a', '#5fd68a');
const TILE = {rings: dyn('#dbe6ff', '#2a3350'), kcal: dyn('#fff0bd', '#3b3018'), protein: dyn('#ffe1d6', '#472a22'), plain: dyn('#ffffff', '#1e2232')};

const now = new Date();
const today = core ? core.keyOf(now) : '';
const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
const S = core && data ? core.daySummary(data, checks, today, hhmm, snoozes) : null;
// ring theme (Settings → Ring style): recolour categories from the palette; habits.json colours stay as they are.
// Widgets can't follow light/dark inside an image, so use the dark palette when iOS reports dark mode, else the deeper one.
if (S && core.ringColor){
  let dark = false; try { dark = Device.isUsingDarkAppearance(); } catch {}
  const order = (data.categories || []).map(c => c.id);
  for (const x of S.byCat) x.color = core.ringColor(data.settings?.ringTheme, order.indexOf(x.id), x.color, dark);
}
const pct = S ? Math.round(S.pct * 100) : 0;
// today's food: totals, targets (protein can follow weight), what's left, day of the cut
const FOOD = (() => {
  if (!FD || !core) return null;
  const extra = FD.habitFoodEntries && data ? FD.habitFoodEntries(data, {[today]: checks[today] || []}, core.plannedOn || core.scheduled, today, core.habitOn) : [];   // shakes & supplements ticked
  if (FD.holidayEntries) extra.push(...FD.holidayEntries(food, logFile, extra, data?.settings?.holidays, today));      // a number typed for today
  const t = FD.sumTotals(FD.allFoodEntries(food, logFile, extra).filter(e => e.date === today));
  const g = FD.targetsOf(food, logFile, FD.weightOn(FD.weightSeries(weightFile, logFile), today), today);
  if (!g.kcal && !t.entries) return null;                       // not tracking food: keep the habit-only layout
  return {t, g, ...FD.dayStatus(t, g), cut: FD.cutDay(food, today)};
})();
const fmt = n => Math.round(n).toLocaleString('en-US');
const kcalLine = () => FOOD.kcalLeft == null ? `${fmt(FOOD.t.kcal)} kcal eaten`
  : FOOD.kcalLeft >= 0 ? `${fmt(FOOD.kcalLeft)} kcal left` : `${fmt(-FOOD.kcalLeft)} kcal over`;
const kcalColor = () => FOOD.kcalLeft != null && FOOD.kcalLeft < 0 ? RED : TEXT;

function dueLabel(d){
  if (d.done) return 'done ✓';
  if (d.inDays > 1) return `in ${d.inDays} days`;
  if (d.inDays === 1) return 'tomorrow';
  if (d.inDays === 0) return 'today';
  return `${-d.inDays}d late`;
}
const dueColor = d => d.done ? GREEN : d.inDays > 0 ? ACCENT : d.inDays === 0 ? ORANGE : RED;
const openTasks = () => S.due.filter(d => !d.done);

// rings drawn as an image: one ring per category, outermost first
function ringsImage(size, {mono = false, label = false} = {}){
  const ctx = new DrawContext();
  ctx.size = new Size(size, size);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const c = size / 2;
  const rings = mono || !S || !S.byCat.length
    ? [{color: mono ? '#ffffff' : '#8e8e93', frac: S ? S.pct : 0}]
    : S.byCat.map(x => ({color: x.color, frac: x.done / x.total}));
  const outer = size / 2 - 1, inner = size * (mono ? 0.3 : 0.2);
  const step = Math.min(size * (mono ? 0.2 : 0.095), (outer - inner) / rings.length);
  const w = step * (mono ? 0.75 : 0.64);                  // thinner rings, visible gaps
  rings.forEach((g, i) => {
    const r = outer - w / 2 - i * step;
    arc(ctx, c, r, 1, mono ? new Color(g.color, 0.3) : new Color('#8e8e93', 0.2), w);       // neutral track: colour only where there is progress
    if (g.frac > 0) arc(ctx, c, r, Math.min(1, g.frac), new Color(g.color), w, true);
  });
  if (label){
    ctx.setFont(Font.boldRoundedSystemFont(size * 0.26));
    ctx.setTextColor(Color.white());
    ctx.setTextAlignedCenter();
    ctx.drawTextInRect(`${pct}`, new Rect(0, c - size * 0.17, size, size * 0.34));
  }
  return ctx.getImage();
}
function arc(ctx, c, r, frac, color, width, caps){
  const steps = Math.max(8, Math.ceil(160 * frac));
  const pt = i => { const a = -Math.PI / 2 + 2 * Math.PI * frac * i / steps; return new Point(c + r * Math.cos(a), c + r * Math.sin(a)); };
  const p = new Path();
  p.move(pt(0));
  for (let i = 1; i <= steps; i++) p.addLine(pt(i));
  ctx.addPath(p); ctx.setStrokeColor(color); ctx.setLineWidth(width); ctx.strokePath();
  if (caps){                                   // round ends
    ctx.setFillColor(color);
    for (const q of [pt(0), pt(steps)]) ctx.fillEllipse(new Rect(q.x - width / 2, q.y - width / 2, width, width));
  }
}
function text(stack, s, size, color = TEXT, weight = 'regular', lines = 1){
  const t = stack.addText(s);
  t.font = weight === 'bold' ? Font.boldRoundedSystemFont(size) : weight === 'semibold' ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor = color; t.lineLimit = lines; t.minimumScaleFactor = 0.7;
  return t;
}
// iOS centres every line of a vertical stack on its own width, so lines of different length
// end up at different x positions. Each line goes in its own row with a trailing spacer to
// stretch it to full width, which keeps everything flush left.
function row(parent){ const r = parent.addStack(); r.layoutHorizontally(); r.centerAlignContent(); return r; }
function line(parent, ...args){ const r = row(parent); const t = text(r, ...args); r.addSpacer(); return t; }
// slim rounded progress bar as an image
function barImage(frac, color, width, height = 6){
  const ctx = new DrawContext();
  ctx.size = new Size(width, height); ctx.opaque = false; ctx.respectScreenScale = true;
  const fill = (w, c) => { const p = new Path(); p.addRoundedRect(new Rect(0, 0, w, height), height / 2, height / 2); ctx.addPath(p); ctx.setFillColor(c); ctx.fillPath(); };
  fill(width, new Color(color, 0.22));
  if (frac > 0) fill(Math.max(height, width * Math.min(1, frac)), new Color(color));
  return ctx.getImage();
}
const stars = () => S.bonus?.points ? ` · +${S.bonus.points} ⭐` : '';
const nextText = () => S.next ? `${S.next.icon} ${S.next.name} · ${S.next.left} left` : S.total ? 'All done 🎉' : core.restDay && core.restDay(today) ? core.isHoliday?.(today) ? 'Holiday · rest day 🏖️' : 'Sunday · rest day ⭐' : 'Nothing today';
const label = (stack, s) => line(stack, s.toUpperCase(), 10, MUTED, 'semibold');

// weight and workout, only when they are tracked at all
const WEIGHT = (() => {
  if (!FD || !core) return null;
  const e = FD.weightSeries(weightFile, logFile).filter(x => x.date <= today).at(-1);
  return e ? {kg: e.kg, when: e.date === today ? 'today' : shortDay(e.date), fat: e.bodyFat} : null;
})();
const WORKOUT = (() => {
  const days = logFile?.days || {}, has = k => days[k]?.workout?.length || days[k]?.session || days[k]?.cardio?.length;
  const last = Object.keys(days).filter(k => k <= today && has(k)).sort().at(-1);
  if (!last) return null;
  const d = days[last], sets = (d.workout || []).reduce((n, e) => n + (e.sets?.length || 0), 0);
  const min = (d.cardio || []).reduce((n, c) => n + (c.minutes || 0), 0);
  if (!d.workout?.length && !d.session) return {name: 'Cardio', sets: 0, min, today: last === today, when: last === today ? 'today' : shortDay(last)};
  return {name: d.session?.name || `${(d.workout || []).length} exercises`, sets, today: last === today, when: last === today ? 'today' : shortDay(last)};
})();
function shortDay(k){ const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'}); }

/* ---------- widget layouts: the app's Bento, rings on the left and small tiles beside them ---------- */
// iOS gives each phone its own widget size; tiles need real numbers to line up
function sizeOf(family){
  let sw = 375, sh = 812; try { const z = Device.screenSize(); sw = Math.min(z.width, z.height); sh = Math.max(z.width, z.height); } catch {}
  const [m, h, l] = sw >= 428 ? [364, 170, 382] : sw >= 414 ? (sh >= 896 ? [360, 169, 379] : [348, 157, 351]) : sw >= 390 ? [338, 158, 354] : sw >= 375 ? (sh >= 812 ? [329, 155, 345] : [321, 148, 324]) : [292, 141, 311];
  return {w: family === 'small' ? h : m, h: family === 'large' || family === 'extraLarge' ? l : h};
}
const PAD = 10, GAP = 7;
function tile(parent, w, h, color, url){
  const t = parent.addStack();
  t.layoutVertically(); t.size = new Size(w, h); t.cornerRadius = 14; t.backgroundColor = color; const v = h < 62 ? 5 : 8; t.setPadding(v, 10, v, 10);
  if (url) t.url = SITE + url;
  return t;
}
// name, one number, one hint
function metric(parent, w, h, color, name, value, hint, {tone = MUTED, bar = null} = {}){
  const t = tile(parent, w, h, color);
  line(t, name, 10, MUTED, 'semibold');
  t.addSpacer();
  line(t, value, h > 75 ? 20 : h < 62 ? 15 : 16, TEXT, 'bold');
  if (bar){ t.addSpacer(3); const b = row(t); b.addImage(barImage(bar[0], bar[1], w - 20, 5)).imageSize = new Size(w - 20, 5); b.addSpacer(); t.addSpacer(3); }
  line(t, hint, 10, tone, 'semibold');
  return t;
}
const kcalTile = (p, w, h) => { const over = FOOD.kcalLeft != null && FOOD.kcalLeft < 0;
  return metric(p, w, h, TILE.kcal, '🔥 Calories', FOOD.kcalLeft == null ? fmt(FOOD.t.kcal) : fmt(Math.abs(FOOD.kcalLeft)), FOOD.kcalLeft == null ? 'kcal eaten' : over ? 'kcal over' : 'kcal left',
    {tone: over ? RED : MUTED, bar: FOOD.g.kcal && h > 75 ? [FOOD.t.kcal / FOOD.g.kcal, over ? '#d9534a' : '#c98200'] : null}); };
const proteinTile = (p, w, h) => { const g = FOOD.g.protein;
  return metric(p, w, h, TILE.protein, '💪 Protein', `${fmt(FOOD.t.protein)} g`, !g ? 'eaten' : FOOD.proteinMet ? 'goal met ✓' : `${FOOD.proteinToGo} g to go`,
    {tone: FOOD.proteinMet ? GREEN : MUTED, bar: g && h > 75 ? [FOOD.t.protein / g, '#d2552b'] : null}); };
const weightTile = (p, w, h) => metric(p, w, h, TILE.plain, '⚖️ Weight', WEIGHT ? `${WEIGHT.kg} kg` : '–', WEIGHT ? WEIGHT.when : 'no weigh-in yet');
const workoutTile = (p, w, h) => metric(p, w, h, TILE.plain, '🏋️ Workout', !WORKOUT ? '–' : WORKOUT.name, !WORKOUT ? 'none yet' : [WORKOUT.sets ? `${WORKOUT.sets} sets` : WORKOUT.min ? `${WORKOUT.min} min` : '', WORKOUT.when].filter(Boolean).join(' · '), {tone: WORKOUT?.today ? GREEN : MUTED});
const nextTile = (p, w, h) => { const t = tile(p, w, h, TILE.plain); label(t, 'Up next'); t.addSpacer(); line(t, nextText(), 13, S.next ? TEXT : GREEN, 'semibold', 2); return t; };
const taskTile = (p, w, h) => { const d = openTasks()[0], t = tile(p, w, h, TILE.plain); line(t, '📌 ' + dueLabel(d), 10, dueColor(d), 'semibold'); t.addSpacer(); line(t, d.name, 13, TEXT, 'semibold', 2); return t; };
const cutText = () => FOOD?.cut && !FOOD.cut.done ? `day ${FOOD.cut.n}/${FOOD.cut.of}` : '';
function ringsTile(parent, w, h){
  const t = tile(parent, w, h, TILE.rings);
  const d = Math.min(w - 20, h - 48);
  const r = row(t); r.addSpacer(); r.addImage(ringsImage(130)).imageSize = new Size(d, d); r.addSpacer();
  t.addSpacer();
  const n = row(t); n.bottomAlignContent(); n.addSpacer(); text(n, `${pct}%`, 17, TEXT, 'bold'); n.addSpacer(4); text(n, `${S.done}/${S.total}${stars()}`, 11, MUTED, 'semibold'); n.addSpacer();
  if (cutText()){ const c = row(t); c.addSpacer(); text(c, cutText(), 10, MUTED, 'semibold'); c.addSpacer(); }
}
// a grid of tiles, two per row; a last one alone takes the whole row
function grid(parent, makers, w, h, rowsWanted){
  const rows = []; for (let i = 0; i < makers.length; i += 2) rows.push(makers.slice(i, i + 2));
  const n = Math.min(rows.length, rowsWanted), th = Math.floor((h - GAP * (n - 1)) / n);
  rows.slice(0, n).forEach((r, i) => {
    if (i) parent.addSpacer(GAP);
    const line = parent.addStack(); line.layoutHorizontally();
    const tw = Math.floor((w - GAP * (r.length - 1)) / r.length);
    r.forEach((make, j) => { if (j) line.addSpacer(GAP); make(line, tw, th); });
  });
}
function small(w){
  w.setPadding(12, 12, 12, 12);
  const top = row(w); top.addSpacer();
  const side = sizeOf('small').w, sz = side < 150 ? (FOOD ? 64 : 84) : FOOD ? 78 : 96, bw = Math.min(120, side - 26); top.addImage(ringsImage(110)).imageSize = new Size(sz, sz);
  top.addSpacer();
  w.addSpacer();
  const r = row(w); r.bottomAlignContent(); r.addSpacer();
  text(r, `${pct}%`, FOOD ? 18 : 22, TEXT, 'bold'); r.addSpacer(5);
  text(r, `${S.done}/${S.total}${stars()}`, 12, MUTED, 'semibold');
  r.addSpacer();
  if (FOOD){
    w.addSpacer(4);
    const f = row(w); f.addSpacer(); text(f, '🔥 ' + kcalLine(), 13, kcalColor(), 'semibold'); f.addSpacer();
    if (FOOD.g.kcal){ w.addSpacer(3); const b = row(w); b.addSpacer(); b.addImage(barImage(FOOD.t.kcal / FOOD.g.kcal, '#ff9f0a', bw, 5)).imageSize = new Size(bw, 5); b.addSpacer(); }
  }
}
function medium(w, note){
  w.setPadding(PAD, PAD, PAD, PAD);
  const z = sizeOf('medium'), h = z.h - 2 * PAD - (note ? 13 : 0), left = Math.round((z.w - 2 * PAD) * .36), rest = z.w - 2 * PAD - left - GAP;
  const r = w.addStack(); r.layoutHorizontally();
  ringsTile(r, left, h);
  r.addSpacer(GAP);
  const col = r.addStack(); col.layoutVertically(); col.size = new Size(rest, h);
  const makers = FOOD ? [kcalTile, proteinTile] : [openTasks().length ? taskTile : nextTile];
  if (WEIGHT || WORKOUT) makers.splice(FOOD ? 2 : 0, 0, weightTile, workoutTile);
  grid(col, makers, rest, h, 2);
}
function large(w, note){
  w.setPadding(PAD, PAD, PAD, PAD);
  const z = sizeOf('large'), W = z.w - 2 * PAD, half = Math.floor((W - GAP) / 2), left = z.h - 2 * PAD - (note ? 13 : 0);
  const body = WEIGHT || WORKOUT, footH = 48, rowH = body ? 56 : 0;
  let cats = S.byCat.slice(0, body ? 3 : 5), listH, topH;
  for (;;){                                                       // a small phone: fewer category bars, never squeezed tiles
    listH = cats.length ? 16 + cats.length * 17 : 0;
    topH = left - footH - GAP - (cats.length ? listH + GAP : 0) - (body ? rowH + GAP : 0);
    if (topH >= 120 || !cats.length) break;
    cats = cats.slice(0, -1);
  }
  const top = w.addStack(); top.layoutHorizontally();
  ringsTile(top, half, topH); top.addSpacer(GAP);
  const col = top.addStack(); col.layoutVertically(); col.size = new Size(half, topH);
  if (FOOD){ const th = Math.floor((topH - GAP) / 2); kcalTile(col, half, th); col.addSpacer(GAP); proteinTile(col, half, th); }
  else { const t = tile(col, half, topH, TILE.plain); label(t, now.toLocaleDateString(undefined, {weekday: 'long', day: 'numeric', month: 'short'})); t.addSpacer(); line(t, `${pct}%`, 34, TEXT, 'bold'); line(t, `${S.done} of ${S.total} habits`, 12, MUTED, 'semibold'); }
  if (body){ w.addSpacer(GAP); const b = w.addStack(); b.layoutHorizontally(); weightTile(b, half, rowH); b.addSpacer(GAP); workoutTile(b, half, rowH); }
  w.addSpacer(GAP);
  const list = cats.length ? tile(w, W, listH, TILE.plain) : null;   // one slim bar per category
  cats.forEach((c, i) => {
    if (i) list.addSpacer(3);
    const r = row(list);
    const name = r.addStack(); name.size = new Size(140, 14); text(name, `${c.icon} ${c.name}`, 11, TEXT, 'semibold'); name.addSpacer();
    r.addSpacer(6);
    r.addImage(barImage(c.done / c.total, c.color, 90)).imageSize = new Size(90, 6);
    r.addSpacer();
    text(r, `${c.done}/${c.total}`, 11, MUTED, 'semibold');
  });
  if (list) w.addSpacer(GAP);
  const foot = w.addStack(); foot.layoutHorizontally();
  if (openTasks().length){ nextTile(foot, half, footH); foot.addSpacer(GAP); taskTile(foot, half, footH); } else nextTile(foot, W, footH);
}
function lockCircular(w){
  w.addAccessoryWidgetBackground = true;
  const r = row(w); r.addSpacer();
  const img = r.addImage(ringsImage(64, {mono: true, label: true}));
  img.imageSize = new Size(60, 60);
  r.addSpacer();
}
function lockRect(w){
  const r = row(w);
  r.addImage(ringsImage(64, {mono: true})).imageSize = new Size(44, 44);
  r.addSpacer(10);
  const col = r.addStack(); col.layoutVertically();
  line(col, `${pct}%`, 20, Color.white(), 'bold');
  line(col, FOOD ? '🔥 ' + kcalLine() : nextText(), 12, Color.white());
}

function build(family){
  const w = new ListWidget();
  w.url = SITE;
  // ask iOS to refresh in 5 min (it decides; usually 5–15 min). Tapping the widget opens the app.
  w.refreshAfterDate = new Date(Date.now() + (FOOD ? 5 : 15) * 60e3);
  const lock = family.startsWith('accessory');
  if (!lock) w.backgroundColor = BG;
  if (!S){
    line(w, lock ? '◎ –' : 'Habit Rings', lock ? 14 : 15, lock ? Color.white() : TEXT, 'bold');
    if (!lock) line(w, problem || 'No data yet', 12, MUTED, 'regular', 3);
    return w;
  }
  if (family === 'accessoryInline'){ text(w, FOOD ? `◎ ${pct}% · 🔥 ${kcalLine()}` : `◎ ${pct}% · ${S.done}/${S.total} habits`, 12, Color.white()); return w; }
  if (family === 'accessoryCircular') lockCircular(w);
  else if (family === 'accessoryRectangular') lockRect(w);
  else if (family === 'small') small(w);
  else if (family === 'large' || family === 'extraLarge') large(w, problem || stale);
  else medium(w, problem || stale);
  if (!lock && (problem || stale)){
    w.addSpacer(2); const f = row(w); f.addSpacer();
    text(f, problem ? '⚠︎ ' + problem : 'offline · last saved', 9, problem ? ORANGE : MUTED);
  }
  return w;
}

/* ---------- run ---------- */
if (config.runsInWidget){
  Script.setWidget(build(config.widgetFamily || 'medium'));
  Script.complete();
  return;
}
// inside the Scriptable app: preview menu
while (true){
  const a = new Alert();
  a.title = 'Habit Rings widget';
  a.message = S ? `Today: ${pct}% (${S.done}/${S.total})${FOOD ? `\n🔥 ${kcalLine()}${FOOD.g.kcal ? ' of ' + fmt(FOOD.g.kcal) : ''}` : ''}${problem ? '\n⚠︎ ' + problem : ''}` : (problem || 'No data');
  ['Preview small', 'Preview medium', 'Preview large', 'Preview Lock Screen', 'Change token'].forEach(x => a.addAction(x));
  a.addCancelAction('Done');
  const i = await a.present();
  if (i === -1) break;
  if (i === 4){ await askToken(); a.message = 'Token saved. Run the script again to reload.'; break; }
  const fam = ['small', 'medium', 'large', 'accessoryRectangular'][i];
  const w = build(fam);
  if (fam === 'small') await w.presentSmall(); else if (fam === 'large') await w.presentLarge(); else await w.presentMedium();
}
Script.complete();
