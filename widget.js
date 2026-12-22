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
const BG = Color.dynamic(new Color('#ffffff'), new Color('#1c1c1e'));
function background(){                          // soft top-to-bottom sheen
  const g = new LinearGradient();
  g.colors = [Color.dynamic(new Color('#ffffff'), new Color('#24242a')), Color.dynamic(new Color('#f2f2f7'), new Color('#0b0b0d'))];
  g.locations = [0, 1];
  g.startPoint = new Point(0, 0); g.endPoint = new Point(0, 1);
  return g;
}
const TEXT = Color.dynamic(new Color('#000000'), new Color('#ffffff'));
const MUTED = new Color('#8e8e93');
const ACCENT = new Color('#0a84ff');
const ORANGE = new Color('#ff9f0a');
const RED = new Color('#ff453a');
const GREEN = new Color('#30d158');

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
  const t = FD.sumTotals(FD.allFoodEntries(food, logFile, extra).filter(e => e.date === today));
  const g = FD.targetsOf(food, logFile, FD.weightOn(FD.weightSeries(weightFile, logFile), today), today);
  if (!g.kcal && !t.entries) return null;                       // not tracking food: keep the habit-only layout
  return {t, g, ...FD.dayStatus(t, g), cut: FD.cutDay(food, today)};
})();
const fmt = n => Math.round(n).toLocaleString('en-US');
const kcalLine = () => FOOD.kcalLeft == null ? `${fmt(FOOD.t.kcal)} kcal eaten`
  : FOOD.kcalLeft >= 0 ? `${fmt(FOOD.kcalLeft)} kcal left` : `${fmt(-FOOD.kcalLeft)} kcal over`;
const kcalColor = () => FOOD.kcalLeft != null && FOOD.kcalLeft < 0 ? RED : TEXT;
const proteinLine = () => FOOD.g.protein ? (FOOD.proteinMet ? `💪 ${fmt(FOOD.t.protein)} g protein ✓` : `💪 ${FOOD.proteinToGo} g protein to go`) : `💪 ${fmt(FOOD.t.protein)} g protein`;
const cutTag = () => FOOD.cut && !FOOD.cut.done ? ` · day ${FOOD.cut.n}/${FOOD.cut.of}` : '';
const asOf = () => stale ? 'offline' : hhmm;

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
const nextText = () => S.next ? `${S.next.icon} ${S.next.name} · ${S.next.left} left` : S.total ? 'All done 🎉' : core.restDay && core.restDay(today) ? 'Sunday · rest day ⭐' : 'Nothing today';
const label = (stack, s) => line(stack, s.toUpperCase(), 10, MUTED, 'semibold');

/* ---------- widget layouts: rings first, one number, one hint ---------- */
function small(w){
  w.setPadding(12, 12, 12, 12);
  const top = row(w); top.addSpacer();
  const img = top.addImage(ringsImage(110)); const sz = FOOD ? 78 : 96; img.imageSize = new Size(sz, sz);
  top.addSpacer();
  w.addSpacer();
  const r = row(w); r.bottomAlignContent(); r.addSpacer();
  text(r, `${pct}%`, FOOD ? 18 : 22, TEXT, 'bold'); r.addSpacer(5);
  text(r, `${S.done}/${S.total}${stars()}`, 12, MUTED, 'semibold');
  r.addSpacer();
  if (FOOD){
    w.addSpacer(4);
    const f = row(w); f.addSpacer(); text(f, '🔥 ' + kcalLine(), 13, kcalColor(), 'semibold'); f.addSpacer();
    if (FOOD.g.kcal){ w.addSpacer(3); const b = row(w); b.addSpacer(); b.addImage(barImage(FOOD.t.kcal / FOOD.g.kcal, '#ff9f0a', 120, 5)).imageSize = new Size(120, 5); b.addSpacer(); }
  }
}
// food block for medium / large: kcal left of the target, a bar, protein, freshness
function foodBlock(col, barW){
  label(col, `🔥 Calories${cutTag()} · ${asOf()}`);
  const r = row(col); r.bottomAlignContent();
  text(r, kcalLine(), 16, kcalColor(), 'bold');
  if (FOOD.g.kcal){ r.addSpacer(4); text(r, `of ${fmt(FOOD.g.kcal)}`, 11, MUTED, 'semibold'); }
  r.addSpacer();
  if (FOOD.g.kcal){ col.addSpacer(4); const b = row(col); b.addImage(barImage(FOOD.t.kcal / FOOD.g.kcal, FOOD.kcalLeft < 0 ? '#ff453a' : '#ff9f0a', barW, 6)).imageSize = new Size(barW, 6); b.addSpacer(); }
  col.addSpacer(6);
  line(col, proteinLine(), 11, FOOD.proteinMet ? GREEN : MUTED, 'semibold');
}
function medium(w){
  w.setPadding(16, 18, 16, 18);
  const r = row(w);
  const img = r.addImage(ringsImage(130)); img.imageSize = new Size(118, 118);
  r.addSpacer(20);
  const col = r.addStack(); col.layoutVertically();
  line(col, `${pct}%`, FOOD ? 28 : 38, TEXT, 'bold');
  line(col, `${S.done} of ${S.total} habits${stars()}`, 13, MUTED, 'semibold');
  if (FOOD){ col.addSpacer(8); foodBlock(col, 150); return; }       // calories take the "up next" slot
  col.addSpacer(12);
  const t = openTasks()[0];
  if (t){ label(col, '📌 ' + dueLabel(t)); line(col, t.name, 14, TEXT, 'semibold'); }
  else { label(col, 'Up next'); line(col, nextText(), 14, S.next ? TEXT : GREEN, 'semibold'); }
}
function large(w){
  w.setPadding(18, 18, 18, 18);
  const head = row(w);
  const img = head.addImage(ringsImage(130)); img.imageSize = new Size(112, 112);
  head.addSpacer(20);
  const hc = head.addStack(); hc.layoutVertically();
  label(hc, now.toLocaleDateString(undefined, {weekday: 'long', day: 'numeric', month: 'short'}));
  line(hc, `${pct}%`, 40, TEXT, 'bold');
  line(hc, `${S.done} of ${S.total} habits${stars()}`, 13, MUTED, 'semibold');
  w.addSpacer();
  // one slim bar per category
  if (FOOD){ foodBlock(w, 280); w.addSpacer(10); }
  for (const c of S.byCat.slice(0, FOOD ? 3 : 5)){
    const r = row(w);
    const name = r.addStack(); name.size = new Size(132, 0);
    text(name, `${c.icon} ${c.name}`, 12, TEXT, 'semibold'); name.addSpacer();
    r.addSpacer(8);
    r.addImage(barImage(c.done / c.total, c.color, 104)).imageSize = new Size(104, 6);
    r.addSpacer();
    text(r, `${c.done}/${c.total}`, 11, MUTED, 'semibold');
    w.addSpacer(9);
  }
  w.addSpacer();
  const t = openTasks()[0];
  const foot = row(w);
  const a = foot.addStack(); a.layoutVertically();
  label(a, 'Up next'); line(a, nextText(), 13, S.next ? TEXT : GREEN, 'semibold');
  if (t){
    foot.addSpacer(12);
    const b = foot.addStack(); b.layoutVertically();
    label(b, '📌 ' + dueLabel(t)); line(b, t.name, 13, TEXT, 'semibold');
  }
  foot.addSpacer();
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
  if (!lock){ w.backgroundColor = BG; w.backgroundGradient = background(); }
  if (!S){
    line(w, lock ? '◎ –' : 'Habit Rings', lock ? 14 : 15, lock ? Color.white() : TEXT, 'bold');
    if (!lock) line(w, problem || 'No data yet', 12, MUTED, 'regular', 3);
    return w;
  }
  if (family === 'accessoryInline'){ text(w, FOOD ? `◎ ${pct}% · 🔥 ${kcalLine()}` : `◎ ${pct}% · ${S.done}/${S.total} habits`, 12, Color.white()); return w; }
  if (family === 'accessoryCircular') lockCircular(w);
  else if (family === 'accessoryRectangular') lockRect(w);
  else if (family === 'small') small(w);
  else if (family === 'large' || family === 'extraLarge') large(w);
  else medium(w);
  if (!lock && (problem || stale)){
    const f = row(w); f.addSpacer();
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
