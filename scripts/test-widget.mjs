// Runs widget.js against a mock of the Scriptable API for every widget size, then writes
// .preview/widget-preview.html (an approximate rendering) so layouts can be eyeballed in a browser.
// Usage: node scripts/test-widget.mjs   (local files are served in place of the website / GitHub)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { keyOf } from '../core.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const code = fs.readFileSync(path.join(root, 'widget.js'), 'utf8');
const loader = fs.readFileSync(path.join(root, 'widget-loader.js'), 'utf8');
const today = keyOf(new Date());
const fixtureChecks = {[today]: ['vitamin-d', 'omega-3', 'meditate', 'water-3l', 'family-time']};
// food today: 270 + 750 + 100 = 1,120 kcal of 2,200 → "1,080 kcal left"; protein 1.8 g/kg × 87 kg = 157 g target
const fixtureFood = {version: 1, targets: {kcal: 2200, proteinPerKg: 1.8}, cut: {start: keyOf(new Date(Date.now() - 36 * 864e5)), days: 100},
  entries: [[270, 10, '08:15', 'breakfast'], [750, 35, '13:05', 'lunch'], [100, 17, '16:30', 'snack']].map(([kcal, protein, time, meal], i) =>
    ({id: `t${i}-test`, date: today, time, meal, source: 'app', items: [{name: 'x', kcal, protein}]}))};
const fixtureWeight = {version: 1, entries: [{date: today, kg: 87}]};
let foodMode = true;

/* ---------- Scriptable mock ---------- */
class Color { constructor(hex, a = 1){ this.hex = hex; this.a = a; } static dynamic(l, d){ return d; } static white(){ return new Color('#ffffff'); } }
class Size { constructor(w, h){ this.width = w; this.height = h; } }
class Point { constructor(x, y){ this.x = x; this.y = y; } }
class Rect { constructor(x, y, w, h){ Object.assign(this, {x, y, width: w, height: h}); } }
const Font = new Proxy({}, {get: (_, name) => size => ({name: String(name), size})});
class Path { constructor(){ this.pts = []; } move(p){ this.pts.push(['M', p]); } addLine(p){ this.pts.push(['L', p]); } addRoundedRect(r, rx){ this.rr = {r, rx}; } }
class LinearGradient {}
class DrawContext {
  constructor(){ this.ops = []; }
  addPath(p){ this.cur = p; } setStrokeColor(c){ this.stroke = c; } setLineWidth(w){ this.lw = w; }
  strokePath(){ this.ops.push(`<path d="${this.cur.pts.map(([m, p]) => `${m}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}" fill="none" stroke="${this.stroke.hex}" stroke-opacity="${this.stroke.a}" stroke-width="${this.lw}"/>`); }
  setFillColor(c){ this.fill = c; }
  fillPath(){ const {r, rx} = this.cur.rr; this.ops.push(`<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="${rx}" fill="${this.fill.hex}" fill-opacity="${this.fill.a}"/>`); }
  fillEllipse(r){ this.ops.push(`<circle cx="${r.x + r.width / 2}" cy="${r.y + r.height / 2}" r="${r.width / 2}" fill="${this.fill.hex}" fill-opacity="${this.fill.a}"/>`); }
  setFont(f){ this.font = f; } setTextColor(c){ this.tc = c; } setTextAlignedCenter(){}
  drawTextInRect(s, r){ this.ops.push(`<text x="${r.x + r.width / 2}" y="${r.y + r.height * 0.75}" text-anchor="middle" font-size="${this.font.size}" font-weight="700" fill="${this.tc.hex}">${s}</text>`); }
  getImage(){ return {svg: `<svg viewBox="0 0 ${this.size.width} ${this.size.height}" width="100%" height="100%">${this.ops.join('')}</svg>`}; }
}
class Stack {
  constructor(){ this.children = []; this.dir = 'row'; }
  layoutVertically(){ this.dir = 'column'; } layoutHorizontally(){ this.dir = 'row'; }
  centerAlignContent(){ this.align = 'center'; } bottomAlignContent(){ this.align = 'flex-end'; } topAlignContent(){ this.align = 'flex-start'; }
  addSpacer(n){ this.children.push({t: 'spacer', n}); }
  addText(s){ const t = {t: 'text', s: String(s)}; this.children.push(t); return t; }
  addImage(img){ const i = {t: 'img', img, centerAlignImage(){}, leftAlignImage(){}}; this.children.push(i); return i; }
  addStack(){ const s = new Stack(); this.children.push(s); return s; }
  setPadding(...p){ this.pad = p; }
}
class ListWidget extends Stack { constructor(){ super(); this.dir = 'column'; } async presentSmall(){} async presentMedium(){} async presentLarge(){} }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-widget-'));
const serve = url => {
  const u = url.split('?')[0];
  if (u.endsWith('/core.js')) return fs.readFileSync(path.join(root, 'core.js'), 'utf8');
  if (u.endsWith('/widget.js')) return code;
  if (u.endsWith('/habits.json')) return fs.readFileSync(path.join(root, 'habits.sample.json'), 'utf8');
  if (u.endsWith('/checks.json')) return JSON.stringify(fixtureChecks);
  if (u.endsWith('/snoozes.json')) return '{}';
  if (u.endsWith('/food.js')) return fs.readFileSync(path.join(root, 'food.js'), 'utf8');
  if (u.endsWith('/food.json')) { if (!foodMode) throw new Error('404'); return JSON.stringify(fixtureFood); }
  if (u.endsWith('/weight.json')) { if (!foodMode) throw new Error('404'); return JSON.stringify(fixtureWeight); }
  if (u.endsWith('/log.json')) return '{}';
  throw new Error('unexpected URL ' + url);
};
class Request { constructor(url){ this.url = url; this.response = {statusCode: 200}; } async loadString(){ return serve(this.url); } }
let captured = null;
Object.assign(globalThis, {
  Color, Size, Point, Rect, Font, Path, DrawContext, ListWidget, Request, LinearGradient,
  Keychain: {contains: () => true, get: () => 'test-token', set(){}},
  FileManager: {local: () => ({documentsDirectory: () => tmp, joinPath: path.join, fileExists: fs.existsSync,
    createDirectory: p => fs.mkdirSync(p, {recursive: true}), writeString: (p, s) => fs.writeFileSync(p, s), readString: p => fs.readFileSync(p, 'utf8')})},
  Script: {setWidget(w){ captured = w; }, complete(){}},
  Alert: class { addAction(){} addCancelAction(){} addSecureTextField(){} async present(){ return -1; } textFieldValue(){ return ''; } },
  args: {}
});

/* ---------- render the captured widget tree to HTML ---------- */
const weight = n => /bold/i.test(n) ? 700 : /semibold/i.test(n) ? 600 : 400;
function html(n, parentDir = 'column'){
  if (n.t === 'spacer') return n.n != null ? `<div style="flex:0 0 ${n.n}px"></div>` : `<div style="flex:1 1 0"></div>`;
  if (n.t === 'text') return `<span style="font-size:${n.font?.size}px;font-weight:${weight(n.font?.name || '')};color:${n.textColor?.hex};white-space:${n.lineLimit > 1 ? 'normal' : 'nowrap'};overflow:hidden;text-overflow:ellipsis;min-width:0">${n.s}</span>`;
  if (n.t === 'img') return `<div style="flex:none;width:${n.imageSize?.width}px;height:${n.imageSize?.height}px;align-self:center">${n.img.svg}</div>`;
  const pad = n.pad ? `padding:${n.pad[0]}px ${n.pad[3]}px ${n.pad[2]}px ${n.pad[1]}px;` : '';
  const size = n.size?.width ? `width:${n.size.width}px;flex:none;` : '';
  // like iOS: vertical stacks centre each child horizontally; horizontal stacks top-align by default;
  // the widget itself centres its content vertically
  const align = n.dir === 'column' ? 'center' : (n.align || 'flex-start');
  const justify = n instanceof ListWidget ? 'justify-content:center;' : '';
  // a flexible spacer makes the stack fill its parent along the stack's own direction
  const fills = n.children.some(c => c.t === 'spacer' && c.n == null);
  const grow = !fills ? '' : n.dir === parentDir ? 'flex:1 1 auto;' : 'align-self:stretch;';
  return `<div style="display:flex;flex-direction:${n.dir};align-items:${align};${justify}${grow}min-width:0;${pad}${size}">${n.children.map(c => html(c, n.dir)).join('')}</div>`;
}
const FAMILIES = {small: [155, 155], medium: [329, 155], large: [321, 324], accessoryCircular: [72, 72], accessoryRectangular: [160, 72], accessoryInline: [200, 24]};
const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
let out = '';
const texts = n => n.t === 'text' ? [n.s] : (n.children || []).flatMap(texts);
for (foodMode of [true, false]) for (const [fam, [w, h]] of Object.entries(FAMILIES)){
  captured = null;
  globalThis.config = {runsInWidget: true, runsInApp: false, widgetFamily: fam};
  await new AsyncFunction(fam === 'small' ? loader : code)();     // also exercise the loader once
  if (!captured) throw new Error(`${fam}: no widget was set`);
  const lock = fam.startsWith('accessory');
  const box = h - (captured.pad ? captured.pad[0] + captured.pad[2] : 0);
  const all = texts(captured).join(' | ');
  const wantsFood = foodMode && fam !== 'accessoryCircular';
  if (wantsFood && !/1,080 kcal left/.test(all)) throw new Error(`${fam}: expected "1,080 kcal left", got: ${all}`);
  if (!foodMode && /kcal/.test(all)) throw new Error(`${fam}: shows calories although food isn't tracked: ${all}`);
  if (foodMode && (fam === 'medium' || fam === 'large') && !/day 37\/100/i.test(all)) throw new Error(`${fam}: expected cut day 37/100: ${all}`);
  if (foodMode && (fam === 'medium' || fam === 'large') && !/95 g protein to go/.test(all)) throw new Error(`${fam}: expected 157 − 62 = 95 g protein to go, got: ${all}`);
  if (foodMode && fam === 'medium') console.log('  medium text:', all);
  // per-row cache would otherwise leak food files between passes
  for (const f of ['food.json', 'weight.json', 'food.js', 'log.json']) fs.rmSync(path.join(tmp, 'habit-rings', f), {force: true});
  out += `<figure data-box="${box}"><figcaption>${fam}${foodMode ? ' · food' : ''}</figcaption><div class="w ${lock ? 'lock' : ''}" style="width:${w}px;height:${h}px;${lock ? '' : `background:${captured.backgroundGradient ? `linear-gradient(${captured.backgroundGradient.colors.map(c => c.hex).join(',')})` : captured.backgroundColor?.hex}`}">${html(captured)}</div></figure>`;
  console.log(`✓ ${fam}${foodMode ? ' (food)' : ''}`);
}
fs.mkdirSync(path.join(root, '.preview'), {recursive: true});
fs.writeFileSync(path.join(root, '.preview/widget-preview.html'), `<!doctype html><meta charset="utf-8"><title>Widget preview</title>
<style>body{background:#3a3a3c;font-family:-apple-system,system-ui;display:flex;flex-wrap:wrap;gap:24px;padding:20px;margin:0}
figure{margin:0}figcaption{color:#ccc;font-size:12px;margin-bottom:6px}.w{border-radius:22px;overflow:hidden;color:#fff;box-sizing:border-box;display:flex;flex-direction:column}
.w>div{flex:1}.lock{background:rgba(0,0,0,.35);border-radius:14px}</style>${out}`);
console.log('widget tests passed ✓ → .preview/widget-preview.html');
