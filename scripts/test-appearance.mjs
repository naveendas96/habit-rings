// Look preferences (appearance.js) and palettes (themes.css): the values agree and every accent is readable.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const store = new Map(), root = {dataset: {}};
const localStorage = new Proxy({getItem: k => store.get(k) ?? null, setItem: (k, v) => { store.set(k, String(v)); }}, {ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: () => ({enumerable: true, configurable: true})});
const run = () => { const window = {addEventListener(){}, dispatchEvent(){}}; root.dataset = {};
  vm.runInNewContext(fs.readFileSync('appearance.js', 'utf8'), {window, localStorage, Event: class {}, matchMedia: () => ({matches: false, addEventListener(){}}), document: {documentElement: root, querySelectorAll: () => []}}); return window.HRLook; };

let L = run();
assert.equal(L.look.layout, 'bento', 'new install');
assert.equal(run().look.layout, 'bento', 'and it is remembered');
store.clear(); store.set('ht.checks', '{}');
L = run(); assert.equal(L.look.layout, 'classic', 'existing user'); assert.equal(store.size, 1, 'nothing written for an existing user');
L.preview({layout: 'zen'}); assert.equal(store.size, 1, 'a preview is not stored'); L.commit(); assert.equal(run().look.layout, 'zen');
store.set('ht.syncRepo', '"a/b"'); L = run(); assert.equal(L.look.layout, 'zen', 'a newly synced device keeps its look');
L.preview({layout: 'mono'}); L.commit(); store.set('ht.syncRepo', '"c/d"'); assert.equal(run().look.layout, 'zen', 'looks are kept per profile');
const j = x => JSON.parse(JSON.stringify(x));
assert.deepEqual(j(L.cleanLook({layout: 'constructor', palette: 'toString', tiles: ['steps', 'steps', 'nope', 'weight', 'streak']})), {...j(L.CLASSIC), tiles: ['steps', 'weight']});
assert.equal(L.cleanPresets(Array.from({length: 40}, (_, i) => ({name: 'p' + i}))).length, 12);

const css = fs.readFileSync('themes.css', 'utf8'), html = fs.readFileSync('index.html', 'utf8');
assert.ok(html.indexOf('appearance.js') < html.indexOf('<body'), 'the look is known before the first paint');
const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
const CARDS = {light: ['#ffffff', '#f5f1e5', '#f7eeed'], dark: ['#1c1c1e', '#1e2232', '#213024', '#3c2539', '#302535']};
for (const [id, [name, light, dark]] of Object.entries(L.PALETTES)){
  if (id === 'original') continue;
  assert.ok(css.includes(`[data-palette=${id}]{--pl:${light};--pd:${dark}}`), `${name}: themes.css and appearance.js differ`);
  for (const [mode, c, on] of [['light', light, '#ffffff'], ['dark', dark, '#11151a']]){
    assert.ok(ratio(c, on) >= 4.5, `${name} ${mode}: text on the accent ${ratio(c, on).toFixed(2)}`);
    for (const bg of [...CARDS[mode], ...Object.values(L.LAYOUTS).map(x => x.paper[mode === 'light' ? 0 : 1])]) assert.ok(ratio(c, bg) >= 4.5, `${name} ${mode} on ${bg}: ${ratio(c, bg).toFixed(2)}`);
  }
}
console.log('appearance tests passed');
