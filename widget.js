// Habit Rings widget for the Scriptable app (iOS).
// Don't paste this file into Scriptable: paste the short loader (widget-loader.js), which always runs the
// latest version of this file from the website. Runs inside an async function, so `return` ends it.
// Supports: Home Screen small / medium / large, Lock Screen circular / rectangular / inline.

const SITE = 'https://naveendas96.github.io/habit-rings/';
const REPO = 'naveendas96/habit-rings';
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
let core, data, checks = {}, problem = null, stale = false;
try {
  const src = await cached('core.js', () => getText(SITE + 'core.js?t=' + Date.now()));
  const names = [...src.v.matchAll(/^export (?:const|function) (\w+)/gm)].map(m => m[1]);
  core = new Function(src.v.replace(/^export /gm, '') + `\nreturn {${names.join(',')}};`)();
  const h = await cached('habits.json', () => token ? ghFile(REPO, 'habits.json', token) : getText(SITE + 'habits.json?t=' + Date.now()).then(JSON.parse));
  data = h.v; stale = stale || !h.fresh;
  if (token){
    try { const c = await cached('checks.json', () => ghFile(REPO + '-data', 'checks.json', token)); checks = c.v; stale = stale || !c.fresh; }
    catch (e) { problem = 'Can’t read ticks: ' + e.message; }
  } else problem = 'Open Scriptable to add your token';
} catch (e) {
  problem = 'Offline: ' + e.message;
}

/* ---------- look ---------- */
const BG = Color.dynamic(new Color('#ffffff'), new Color('#1c1c1e'));
const TEXT = Color.dynamic(new Color('#000000'), new Color('#ffffff'));
const MUTED = new Color('#8e8e93');
const ACCENT = new Color('#0a84ff');
const ORANGE = new Color('#ff9f0a');
const RED = new Color('#ff453a');
const GREEN = new Color('#30d158');

const now = new Date();
const today = core ? core.keyOf(now) : '';
const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
const S = core && data ? core.daySummary(data, checks, today, hhmm) : null;
const pct = S ? Math.round(S.pct * 100) : 0;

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
  const w = step * (mono ? 0.75 : 0.8);
  rings.forEach((g, i) => {
    const r = outer - w / 2 - i * step;
    arc(ctx, c, r, 1, new Color(g.color, mono ? 0.3 : 0.22), w);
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
  t.font = weight === 'bold' ? Font.boldSystemFont(size) : weight === 'semibold' ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor = color; t.lineLimit = lines; t.minimumScaleFactor = 0.7;
  return t;
}
function nextLine(stack, size){
  if (!S.next){ text(stack, S.total ? 'All habits done 🎉' : 'Nothing scheduled', size, GREEN, 'semibold'); return; }
  text(stack, `${S.next.icon} ${S.next.name} · ${S.next.left} left`, size, TEXT, 'semibold');
}
function taskLine(stack, d, size){
  const row = stack.addStack(); row.centerAlignContent();
  text(row, `📌 ${d.icon ? d.icon + ' ' : ''}${d.name}`, size, TEXT);
  row.addSpacer(4);
  text(row, dueLabel(d), size, dueColor(d), 'semibold');
}

/* ---------- widget layouts ---------- */
function small(w){
  w.setPadding(12, 12, 12, 12);
  const top = w.addStack(); top.addSpacer();
  const img = top.addImage(ringsImage(96)); img.imageSize = new Size(88, 88);
  top.addSpacer();
  w.addSpacer(6);
  const r = w.addStack(); r.addSpacer();
  text(r, `${pct}%`, 17, TEXT, 'bold'); r.addSpacer(4);
  text(r, `${S.done}/${S.total}`, 13, MUTED); r.addSpacer();
  const t = openTasks()[0];
  if (t){ w.addSpacer(2); const x = w.addStack(); x.addSpacer(); text(x, `📌 ${t.name} · ${dueLabel(t)}`, 10, dueColor(t), 'semibold'); x.addSpacer(); }
}
function medium(w){
  w.setPadding(14, 14, 14, 16);
  const row = w.addStack(); row.centerAlignContent();
  const img = row.addImage(ringsImage(130)); img.imageSize = new Size(122, 122);
  row.addSpacer(14);
  const col = row.addStack(); col.layoutVertically();
  const h = col.addStack(); h.bottomAlignContent();
  text(h, `${pct}%`, 28, TEXT, 'bold'); h.addSpacer(6);
  text(h, `${S.done} of ${S.total}`, 13, MUTED);
  col.addSpacer(6);
  nextLine(col, 13);
  if (S.next) text(col, S.next.items.filter(i => !i.done).slice(0, 3).map(i => `${i.icon} ${i.name}`.trim()).join(' · '), 11, MUTED, 'regular', 2);
  const tasks = openTasks().slice(0, 2);
  if (tasks.length){ col.addSpacer(6); tasks.forEach(d => taskLine(col, d, 11)); }
  col.addSpacer();
}
function large(w){
  w.setPadding(16, 16, 14, 16);
  const head = w.addStack(); head.centerAlignContent();
  const img = head.addImage(ringsImage(110)); img.imageSize = new Size(96, 96);
  head.addSpacer(14);
  const hc = head.addStack(); hc.layoutVertically();
  text(hc, now.toLocaleDateString(undefined, {weekday: 'long', day: 'numeric', month: 'short'}).toUpperCase(), 11, MUTED, 'semibold');
  text(hc, `${pct}%`, 30, TEXT, 'bold');
  text(hc, `${S.done} of ${S.total} habits`, 12, MUTED);
  hc.addSpacer(4);
  const legend = hc.addStack();
  S.byCat.slice(0, 5).forEach(c => { text(legend, '●', 10, new Color(c.color)); text(legend, `${c.done}/${c.total} `, 10, MUTED); });
  w.addSpacer(10);

  let budget = 13;                               // lines that fit under the header
  const tasks = openTasks();
  if (tasks.length){
    text(w, '📌 Due', 12, MUTED, 'semibold'); budget--;
    for (const d of tasks.slice(0, 3)){ taskLine(w, d, 12); budget--; }
    w.addSpacer(6);
  }
  for (const p of S.parts){
    if (budget < 2) break;
    const hr = w.addStack();
    text(hr, `${p.icon} ${p.name}${p.time ? ' · ' + p.time : ''}`, 12, MUTED, 'semibold');
    hr.addSpacer();
    text(hr, p.left ? `${p.items.length - p.left}/${p.items.length}` : 'done ✓', 12, p.left ? MUTED : GREEN, 'semibold');
    budget--;
    if (!p.left) continue;                         // finished routines collapse to one line
    const show = p.items.slice(0, Math.max(0, budget - 1));
    // two habits per line to fit more
    for (let i = 0; i < show.length; i += 2){
      const line = w.addStack();
      for (const it of show.slice(i, i + 2)){
        const cell = line.addStack(); cell.size = new Size(150, 0);
        text(cell, `${it.done ? '✓' : '○'} ${it.icon ? it.icon + ' ' : ''}${it.name}`, 12, it.done ? MUTED : TEXT);
      }
      budget--;
    }
    if (p.items.length > show.length){ text(w, `+${p.items.length - show.length} more`, 11, MUTED); budget--; }
  }
  w.addSpacer();
}
function lockCircular(w){
  w.addAccessoryWidgetBackground = true;
  const img = w.addImage(ringsImage(64, {mono: true, label: true}));
  img.imageSize = new Size(60, 60); img.centerAlignImage();
}
function lockRect(w){
  text(w, `◎ ${pct}%  ·  ${S.done}/${S.total}`, 15, Color.white(), 'bold');
  if (S.next) text(w, `${S.next.icon} ${S.next.name} · ${S.next.left} left`, 12, Color.white());
  else text(w, S.total ? 'All done 🎉' : 'Nothing today', 12, Color.white());
  const t = openTasks()[0];
  if (t) text(w, `📌 ${t.name} · ${dueLabel(t)}`, 12, Color.white());
}

function build(family){
  const w = new ListWidget();
  w.url = SITE;
  w.refreshAfterDate = new Date(Date.now() + 15 * 60e3);
  const lock = family.startsWith('accessory');
  if (!lock) w.backgroundColor = BG;
  if (!S){
    text(w, lock ? '◎ –' : 'Habit Rings', lock ? 14 : 15, lock ? Color.white() : TEXT, 'bold');
    if (!lock) text(w, problem || 'No data yet', 12, MUTED, 'regular', 3);
    return w;
  }
  if (family === 'accessoryInline'){ text(w, `◎ ${pct}% · ${S.done}/${S.total} habits`, 12, Color.white()); return w; }
  if (family === 'accessoryCircular') lockCircular(w);
  else if (family === 'accessoryRectangular') lockRect(w);
  else if (family === 'small') small(w);
  else if (family === 'large' || family === 'extraLarge') large(w);
  else medium(w);
  if (!lock && (problem || stale)){
    const f = w.addStack(); f.addSpacer();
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
  a.message = S ? `Today: ${pct}% (${S.done}/${S.total})${problem ? '\n⚠︎ ' + problem : ''}` : (problem || 'No data');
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
