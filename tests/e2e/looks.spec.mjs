// The layouts and Settings → Appearance (docs/APPEARANCE.md). The shared behaviour is covered by the other specs, which
// run in any layout with LOOK=bento|pulse|zen|journey|aura|mono; here: what is particular to a layout, the look
// preferences, and an audit of every layout × light/dark × tab (contrast, touch targets, overflow, errors).
import { test, expect } from '@playwright/test';
import { fakeGitHub, seedDevice, synced, sampleHabits, TODAY, toastText } from './helpers.mjs';

test.skip(!!process.env.LOOK, 'these tests choose their own layout');
const LAYOUTS = ['bento', 'pulse', 'zen', 'journey', 'aura', 'mono'], TABS = ['today', 'food', 'log', 'habits', 'stats', 'settings'];
const KEY = 'ht.ui.v1:local', look = l => ({[KEY]: {v: 1, look: typeof l === 'string' ? {layout: l} : l}});
const ls = (page, k) => page.evaluate(key => JSON.parse(localStorage.getItem(key) || 'null'), k);
const layout = page => page.evaluate(() => document.documentElement.dataset.layout);
const tab = (page, v) => page.click(`.tab[data-view="${v}"]`);
const errors = page => { const out = []; page.on('pageerror', e => out.push(e.message)); page.on('console', m => m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text()) && out.push(m.text())); return out; };
// a full synthetic day: every kind of habit, long names, many categories, food, weight, workout, health
function fullDay(){
  const f = sampleHabits(), days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  f.categories.push({id: 'mind', name: 'Mind & Spirit', icon: '🧘', color: '#ffd60a'}, {id: 'home', name: 'Home and family with a long name', icon: '🏡', color: '#0a84ff'});
  f.habits.push({id: 'read', name: 'Read 20 pages', icon: '📖', category: 'mind', days, part: 'evening', time: '20:00'},
    {id: 'mag', name: 'Magnesium', icon: '💊', category: 'mind', days, part: 'night'},
    {id: 'steps', name: 'Ten thousand steps', category: 'health', days, health: {steps: 10000}},
    {id: 'long', name: 'A habit with a really long name that has to wrap over several lines', category: 'home', days, part: 'morning'},
    {id: 'swim', name: 'Swim', category: 'health', perWeek: 3}, {id: 'call', name: 'Call family', category: 'home', perMonth: 2},
    {id: 'guitar', name: 'Guitar', category: 'mind', bonus: true, points: 2}, {id: 'rent', name: 'Pay rent', category: 'home', every: 'month', due: '2026-12-15'});
  const back = n => `2026-12-${String(16 - n).padStart(2, '0')}`, each = fn => Object.fromEntries(Array.from({length: 9}, (_, i) => [back(i), fn(i)]));
  return {'ht.fileCache': f, 'ht.checks': each(i => i ? ['water', 'walk', 'read', 'mag'] : ['water']),
    'ht.log': {days: each(i => ({health: {steps: 8420 - i * 300, activeKcal: 400, restingKcal: 1700, exerciseMin: 30, restingHR: 58}, ...(i ? {} : {workout: [{name: 'Squat', sets: [{reps: 5, kg: 80}, {reps: 5, kg: 80}]}], work: {hours: 8, focus: 4}})}))},
    'ht.food': {entries: Array.from({length: 9}, (_, i) => ({id: 'f' + i, date: back(i), time: '13:00', meal: 'lunch', source: 'text', confidence: 'low', items: [{name: 'Rice bowl', kcal: 900, protein: 62, carbs: 110, fat: 18, grams: 450}]})),
      meals: [], targets: {kcal: 2000, protein: 160, carbs: 200, fat: 65}, cut: {name: 'Test cut', start: '2026-12-08', days: 100}},
    'ht.weight': {entries: Array.from({length: 9}, (_, i) => ({date: back(i), kg: 80 + i / 10, bodyFat: 21, source: 'app'}))}};
}
const row = (page, id) => page.locator(`#groups .habit[data-id="${id}"]`);

/* ---------- which look, and where it is kept ---------- */
test('a new install gets Bento and keeps it; a device already in use stays on Classic', async ({page, browser}) => {
  await page.clock.setFixedTime(new Date(TODAY + 'T10:00:00+05:30'));
  await page.goto('/');
  expect(await layout(page)).toBe('bento');
  await page.reload();
  expect(await layout(page)).toBe('bento');
  const p2 = await (await browser.newContext()).newPage();
  await seedDevice(p2, {'ht.ui.v1:local': null, 'ht.fileCache': sampleHabits(), 'ht.checks': {}});
  await p2.goto('/');
  expect(await layout(p2)).toBe('classic');
  expect(await p2.evaluate(() => 'ui' in document.documentElement.dataset)).toBe(false);
  await p2.context().close();
});
for (const [name, rec] of [['unknown values', {v: 1, look: {layout: 'neon', mode: 7, palette: '__proto__', tiles: ['x', 'steps', 'steps'], density: null}}], ['another version', {v: 9, look: {layout: 'mono'}}], ['not an object', 'junk']])
  test(`a damaged look record (${name}) falls back to Classic and the app works`, async ({page}) => {
    const err = errors(page);
    await seedDevice(page, {...fullDay(), [KEY]: rec});
    await page.goto('/');
    expect(await layout(page)).toBe('classic');
    await expect(row(page, 'water')).toBeVisible();
    expect(err).toEqual([]);
  });
test('no appearance.js, no layouts’ art: the app still opens', async ({page}) => {
  await page.context().route(/appearance\.js|\/art\//, r => r.abort());
  await seedDevice(page, fullDay());
  await page.goto('/');
  await row(page, 'walk').click();
  expect((await ls(page, 'ht.checks'))[TODAY]).toContain('walk');
  await tab(page, 'settings');
  await expect(page.locator('#exportBtn')).toBeVisible();
});

test('preview, cancel, apply, reset: only the look changes and nothing is sent', async ({page}) => {
  const day = fullDay(), repo = await fakeGitHub(page, {'habits.json': day['ht.fileCache'], 'checks.json': day['ht.checks'], 'log.json': day['ht.log'], 'food.json': day['ht.food'], 'weight.json': day['ht.weight']});
  await seedDevice(page, synced({...day, [KEY]: {v: 1, look: {layout: 'classic'}}}));
  await page.goto('/');
  await expect.poll(() => page.locator('#syncBtn').getAttribute('data-state')).toBe('synced');
  const data = () => page.evaluate(() => Object.fromEntries(['ht.fileCache', 'ht.checks', 'ht.log', 'ht.food', 'ht.weight', 'ht.gh', 'ht.local', 'ht.ops', 'ht.snoozes'].map(k => [k, localStorage.getItem(k)])));
  const before = await data();
  await page.click('.day[data-k="2026-12-15"]');
  await page.click('#lookBtn');
  for (const l of LAYOUTS){ await page.click(`[data-look=layout][data-v=${l}]`); expect(await layout(page)).toBe(l); }
  await expect(page.locator('#lookBar')).toContainText('Previewing Mono');
  await page.click('#lookCancel');
  expect(await layout(page)).toBe('classic');
  await page.click('[data-look=layout][data-v=aura]');
  await page.reload();
  expect(await layout(page)).toBe('classic');                        // a preview is not saved
  await tab(page, 'settings');
  await page.click('[data-look=layout][data-v=pulse]'); await page.click('[data-look=mode][data-v=dark]'); await page.click('[data-look=palette][data-v=ocean]');
  await page.click('.tab[data-view=today]');                          // look around while previewing
  await expect(page.locator('#legend button').first()).toBeVisible();
  await page.click('#lookApply');
  await expect(page.locator('#lookBar')).toBeHidden();
  await page.reload();
  expect(await page.evaluate(() => ({...document.documentElement.dataset}))).toMatchObject({layout: 'pulse', theme: 'dark', palette: 'ocean'});
  await tab(page, 'settings');
  await page.click('[data-look=reset]'); await page.click('#lookApply');
  expect(await layout(page)).toBe('classic');
  expect(await data()).toEqual(before);
  expect(repo.puts).toEqual([]);
});
test('a half-typed sync form survives trying every look', async ({page}) => {
  await seedDevice(page, {...fullDay(), ...look('classic')});
  await page.goto('/'); await tab(page, 'settings');
  await page.fill('#ghRepo', 'someone/half-typed');
  for (const l of LAYOUTS) await page.click(`[data-look=layout][data-v=${l}]`);
  expect(await page.inputValue('#ghRepo')).toBe('someone/half-typed');
});
test('the day you were on stays when the layout changes', async ({page}) => {
  await seedDevice(page, {...fullDay(), ...look('bento')});
  await page.goto('/');
  await page.click('.day[data-k="2026-12-15"]');
  await page.evaluate(() => window.HRLook.preview({layout: 'zen'}));
  await expect(page.locator('#title')).toHaveText('Yesterday');
  await expect(page.locator('.day.sel')).toHaveAttribute('data-k', '2026-12-15');
});
test('System follows the device while the app is open; Light and Dark do not', async ({page}) => {
  await page.emulateMedia({colorScheme: 'light'});
  await seedDevice(page, {...fullDay(), ...look('zen')});
  await page.goto('/');
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  expect(await theme()).toBe('light');
  await page.emulateMedia({colorScheme: 'dark'});
  await expect.poll(theme).toBe('dark');
  await page.evaluate(() => { window.HRLook.preview({mode: 'light'}); window.HRLook.commit(); });
  expect(await theme()).toBe('light');
});
test('presets: save, use, remove; storage full says so', async ({page}) => {
  await seedDevice(page, {...fullDay(), ...look({layout: 'mono', palette: 'jewel'})});
  await page.goto('/'); await tab(page, 'settings');
  page.on('dialog', d => d.accept(d.type() === 'prompt' ? 'My look' : undefined));
  await page.click('[data-look=savepreset]');
  await page.click('[data-look=usepreset][data-v="Pulse · dark"]');
  expect(await layout(page)).toBe('pulse');
  await page.click('[data-look=usepreset][data-v="My look"]');
  expect(await layout(page)).toBe('mono');
  await page.click('[data-look=delpreset][data-v="My look"]');
  await expect(page.locator('[data-v="My look"]')).toHaveCount(0);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await page.click('[data-look=layout][data-v=zen]'); await page.click('#lookApply');
  await expect(page.locator('#toast')).toContainText('Not saved');
  expect((await ls(page, KEY)).look.layout).toBe('mono');
});
test('ticks, theme changes and tab switches during a slow sync: every tick arrives, none is lost or undone', async ({page}) => {
  const day = fullDay(), repo = await fakeGitHub(page, {'habits.json': day['ht.fileCache'], 'checks.json': {}, 'log.json': day['ht.log'], 'food.json': day['ht.food'], 'weight.json': day['ht.weight']});
  await seedDevice(page, synced({...day, 'ht.checks': {}, [KEY]: {v: 1, look: {layout: 'bento'}}}));
  await page.goto('/');
  await expect.poll(() => page.locator('#syncBtn').getAttribute('data-state')).toBe('synced');
  repo.delay = 900;
  const ids = ['water', 'walk', 'long', 'read', 'mag'];
  for (const [i, id] of ids.entries()){
    await page.evaluate(l => { window.HRLook.preview({layout: l}); window.HRLook.commit(); }, LAYOUTS[i]);
    await page.evaluate(x => { document.querySelectorAll('#groups details').forEach(d => { d.open = true; });
      (document.querySelector(`#groups .habit[data-id="${x}"] [role=checkbox]`) || document.querySelector(`[data-tick="${x}"]`)).click(); }, id);
    await tab(page, TABS[i + 1]); await tab(page, 'today');
  }
  await expect.poll(() => [...(repo.files['checks.json'][TODAY] || [])].sort(), {timeout: 15000}).toEqual([...ids].sort());
  expect((await ls(page, 'ht.checks'))[TODAY].slice().sort()).toEqual([...ids].sort());
});
test('a backup has no look in it', async ({page}) => {
  await seedDevice(page, {...fullDay(), ...look('aura')});
  await page.goto('/'); await tab(page, 'settings');
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#exportBtn')]);
  const fs = await import('node:fs');
  expect(fs.readFileSync(await file.path(), 'utf8')).not.toMatch(/ht\.ui|"palette"|aura/);
});

/* ---------- ticking ---------- */
for (const l of LAYOUTS) test(`${l}: one tap is one tick, undo gives it back, keyboard and scroll stay put`, async ({page}) => {
  await seedDevice(page, {...fullDay(), ...look(l)});
  await page.goto('/');
  const has = async id => ((await ls(page, 'ht.checks'))[TODAY] || []).includes(id);
  if (l === 'journey'){                                               // the featured action: a double tap never unticks
    const id = await page.locator('[data-tick]').getAttribute('data-tick');
    await page.locator('[data-tick]').dblclick();
    expect(await has(id)).toBe(true);
    await expect(page.locator('#toast')).toContainText('done');
    await page.click('#toast button');
    expect(await has(id)).toBe(false);
    await expect(page.locator(`[data-tick="${id}"]`)).toBeVisible();
  }
  const id = await page.evaluate(() => [...document.querySelectorAll('#groups .habit:not(.done):not([data-due])')].filter(x => !x.closest('details:not([open])')).at(-1).dataset.id);
  await page.waitForTimeout(500);                                     // a redraw after the undo above is over
  const box = row(page, id).locator('[role=checkbox]');
  await box.scrollIntoViewIfNeeded(); await box.focus();
  const y = await page.evaluate(() => scrollY);
  await page.keyboard.press('Space');
  expect(await has(id)).toBe(true);
  const done = await page.textContent('#pct');
  await page.waitForTimeout(700);                                     // the list was redrawn
  expect(await page.evaluate(() => !!document.activeElement.closest('#groups'))).toBe(true);
  expect(Math.abs(await page.evaluate(() => scrollY) - y)).toBeLessThan(130);
  await page.click('#toast button');
  expect(await has(id)).toBe(false);
  expect(await page.textContent('#pct')).not.toBe(done);
});
for (const l of LAYOUTS) test(`${l}: every habit, goal and task of the day is on the page exactly once, the open task without unfolding`, async ({page}) => {
  await seedDevice(page, {...fullDay(), ...look(l)});
  await page.goto('/');
  await expect(row(page, 'rent')).toBeVisible();
  if (l === 'mono') await page.click('[data-lay=show][data-v=all]');
  const ids = await page.evaluate(() => [...document.querySelectorAll('#groups .habit, #groups [data-tick]')].map(x => x.dataset.id || x.dataset.tick).sort());
  expect(ids).toEqual(['call', 'guitar', 'long', 'mag', 'read', 'rent', 'steps', 'swim', 'walk', 'water']);
  for (const [k, w] of [['2026-12-13', 'rest day'], ['2026-12-17', 'future day'], ['2026-12-10', 'past day']]){
    const day = page.locator(`.day[data-k="${k}"]`); await day.click();
    await expect(page.locator('#groups .habit').first(), w).toBeAttached();
  }
});

/* ---------- what each layout adds ---------- */
test('Bento: tiles show real numbers, open their screen, swap without duplicates and can be hidden', async ({page}) => {
  await seedDevice(page, {...fullDay(), ...look('bento')});
  await page.goto('/');
  await expect(page.locator('.tile').nth(0)).toContainText('8,420'); await expect(page.locator('.tile').nth(0)).toContainText('of 10,000');
  await expect(page.locator('.tile').nth(1)).toContainText('62 / 160 g');
  await page.locator('.tile').nth(1).click();
  await expect(page.locator('#view-food')).toBeVisible();
  await tab(page, 'settings');
  await page.selectOption('#tile0', 'protein');                       // the other tile's metric: they trade places
  expect(await page.evaluate(() => window.HRLook.look.tiles)).toEqual(['protein', 'steps']);
  for (const [k, text] of [['calories', '900'], ['weight', '80'], ['workout', '2 sets'], ['streak', 'days']]){
    await page.selectOption('#tile0', k); await tab(page, 'today');
    await expect(page.locator('.tile').nth(0)).toContainText(text); await tab(page, 'settings');
  }
  await page.selectOption('#tile0', ''); await tab(page, 'today');
  await expect(page.locator('.tile')).toHaveCount(1);
});
test('Bento: a missing measurement says so, it is never zero', async ({page}) => {
  await seedDevice(page, {'ht.fileCache': sampleHabits(), 'ht.checks': {}, ...look({layout: 'bento', tiles: ['steps', 'weight']})});
  await page.goto('/');
  await expect(page.locator('.tile').nth(0)).toContainText('No steps yet'); await expect(page.locator('.tile').nth(1)).toContainText('No weigh-in yet');
});
// the rule for every layout: whatever is open and already due, or has no time, is on screen without a tap
const DUE_BY = {'05:00': ['steps', 'water', 'long'], '09:00': ['steps', 'water', 'long'], '14:00': ['steps', 'water', 'long'],
  '20:30': ['steps', 'water', 'long', 'walk', 'read'], '22:30': ['steps', 'water', 'long', 'walk', 'read', 'mag']};
for (const l of [...LAYOUTS, 'classic'])
  test(`${l}: nothing that is open now is hidden, at any time of day`, async ({page}) => {
    await seedDevice(page, {...fullDay(), 'ht.checks': {}, ...look(l)});
    for (const [time, ids] of Object.entries(DUE_BY)){
      await page.clock.setFixedTime(new Date(`${TODAY}T${time}:00+05:30`));
      await page.goto('/');
      for (const id of ids) await expect(row(page, id).or(page.locator(`.feature [data-tick="${id}"]`)), `${id} at ${time}`).toBeVisible();
    }
  });
test('Pulse: a category filters the list and lets go again', async ({page}) => {
  await seedDevice(page, {...fullDay(), ...look('pulse')});
  await page.goto('/');
  await page.click('#legend [data-v=mind]');
  await expect(page.locator('#legend [data-v=mind]')).toHaveAttribute('aria-pressed', 'true');
  await expect(row(page, 'read')).toBeVisible(); await expect(row(page, 'walk')).toHaveCount(0);
  await page.click('.chipx');
  await expect(row(page, 'walk')).toBeAttached();
});
test('Zen: the current routine is open, a finished one is folded with its count', async ({page}) => {
  const d = fullDay(); d['ht.checks'][TODAY] = ['water', 'long'];
  await seedDevice(page, {...d, ...look('zen')});
  await page.goto('/');
  await expect(page.locator('details[data-k=morning]')).not.toHaveAttribute('open', '');
  await expect(page.locator('details[data-k=morning] summary')).toContainText('2/2');
  await expect(page.locator('details.now[open]')).not.toHaveCount(0);
  await page.click('details[data-k=morning] summary');
  await expect(row(page, 'water')).toBeVisible();
});
test('Journey: snooze and options are the app’s own menu', async ({page}) => {
  await seedDevice(page, {...fullDay(), ...look('journey')});
  await page.goto('/');
  await page.click('.snooze');
  await expect(page.locator('#moreList [data-snz]').first()).toBeVisible();
  await page.locator('#moreList [data-snz]').first().click();
  await expect(page.locator('#toast')).toContainText('Snoozed');
});
test('Aura: Night and Anytime are one tap away; pictures go by meaning', async ({page}) => {
  await seedDevice(page, {...fullDay(), ...look('aura')});
  await page.goto('/');
  await page.click('details[data-k=night] summary');
  await expect(row(page, 'mag')).toBeVisible(); await expect(row(page, 'mag').locator('img')).toHaveAttribute('src', 'art/bottle.webp');
  await expect(row(page, 'steps')).toBeVisible();
});
for (const l of ['bento', 'pulse', 'aura']) test(`${l}: every part of the day is on screen, opens with a tap, folds when finished`, async ({page}) => {
  await page.clock.setFixedTime(new Date(TODAY + 'T09:00:00+05:30'));
  await seedDevice(page, {...fullDay(), ...look(l)});                 // water is ticked; 'long' is the last one of the morning
  await page.goto('/');
  const part = id => page.locator(`#groups details.part[data-k^="${id}"]`);
  await expect(page.locator('#groups select')).toHaveCount(0);
  for (const id of ['morning', 'evening', 'night', 'anytime']) await expect(part(id).locator('summary')).toBeVisible();
  await expect(part('morning').locator('summary')).toContainText('1/2');
  await expect(row(page, 'water')).toBeVisible();                     // a ticked one stays with its part
  await expect(row(page, 'mag')).toBeHidden();
  await part('night').locator('summary').click(); await expect(row(page, 'mag')).toBeVisible();
  await part('night').locator('summary').click(); await expect(row(page, 'mag')).toBeHidden();
  await part('morning').locator('summary').click(); await part('morning').locator('summary').click();     // an earlier tap does not keep it open
  await row(page, 'long').locator('[role=checkbox]').click();
  await expect(row(page, 'long')).toBeHidden();
  await expect(part('morning').locator('summary')).toContainText('2/2'); await expect(part('morning').locator('summary .ok')).toBeVisible();
  await part('morning').locator('summary').click(); await expect(row(page, 'long')).toBeVisible();
  await row(page, 'long').locator('[role=checkbox]').click();         // unticked by mistake: open again
  await expect(part('morning').locator('summary')).toContainText('1/2'); await expect(row(page, 'long')).toBeVisible();
});
test('Mono: Remaining, Done and All; rings by category on tap', async ({page}) => {
  await seedDevice(page, {...fullDay(), ...look('mono')});
  await page.goto('/');
  await expect(page.locator('.segs i')).toHaveCount(6); await expect(page.locator('.segs i.on')).toHaveCount(1);
  await expect(row(page, 'water')).toHaveCount(0);
  await page.click('[data-lay=show][data-v=done]'); await expect(row(page, 'water')).toBeVisible();
  await page.click('.rlink');
  await expect(page.locator('#ringList .hrow')).toHaveCount(3);
  await expect(page.locator('#ringSheet .arc')).toHaveCount(3);
});

/* ---------- audit ---------- */
function audit(opts){
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g = cv.getContext('2d', {willReadFrequently: true}), seen = new Map();
  const rgba = c => { if (!seen.has(c)){ g.clearRect(0, 0, 1, 1); g.fillStyle = c; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; seen.set(c, [d[0], d[1], d[2], d[3] / 255]); } return seen.get(c); };
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lum = c => { const [r, gr, b] = c.map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * gr + .0722 * b; };
  const out = [], where = e => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}.${String(e.className?.baseVal ?? e.className).split(' ').join('.')}`;
  const vis = e => e.checkVisibility?.({visibilityProperty: true, opacityProperty: true}) ?? !!e.offsetParent;
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (w.nextNode()){
    const e = w.currentNode.parentElement, text = w.currentNode.data.trim();
    if (!text || !/[\p{L}\p{N}]/u.test(text) || !vis(e) || e.closest('script,style,option,.mini,.vh,#toast,[aria-disabled=true],:disabled')) continue;
    if (e.closest('.top') && document.documentElement.dataset.layout === 'journey' && document.body.dataset.view === 'today') continue;   // on the picture, checked by eye
    const s = getComputedStyle(e), chain = []; for (let x = e; x; x = x.parentElement) chain.push(x);
    let bg = [255, 255, 255, 1]; for (const x of chain.reverse()) bg = over(rgba(getComputedStyle(x).backgroundColor), bg);
    const fg = over(rgba(e.closest('svg') ? s.fill : s.color), bg), a = lum(fg), b = lum(bg), ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    const big = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.6 && +s.fontWeight >= 700);
    if (ratio < (big ? 3 : 4.5) - .02) out.push(`contrast ${ratio.toFixed(2)} “${text.slice(0, 24)}” ${where(e)}`);
  }
  if (opts.targets) for (const e of document.querySelectorAll('button,summary,select,.habit [role=checkbox],a.row')){
    if (!vis(e) || e.closest('.heat')) continue;
    const r = e.getBoundingClientRect(); if (r.height < 43.5 || r.width < (e.closest('.strip,.wdays,.dgrid') ? 36 : 39.5)) out.push(`target ${Math.round(r.width)}×${Math.round(r.height)} ${where(e)} “${e.textContent.trim().slice(0, 16)}”`);
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push('page overflows sideways');
  return [...new Set(out)].slice(0, 12);
}
for (const l of LAYOUTS) for (const mode of ['light', 'dark']) test(`audit ${l} ${mode}: six tabs, contrast, touch targets, no overflow, no errors`, async ({page}) => {
  const err = errors(page), found = [];
  await page.setViewportSize({width: 390, height: 844});
  await page.emulateMedia({colorScheme: mode, reducedMotion: 'reduce'});
  await seedDevice(page, {...fullDay(), ...look(l)});
  await page.goto('/');
  for (const t of TABS){
    await tab(page, t); await page.waitForTimeout(t === 'settings' ? 250 : 80);
    if (t === 'today') await page.evaluate(() => document.querySelectorAll('#groups details').forEach(d => { d.open = true; }));
    found.push(...(await page.evaluate(audit, {targets: true})).map(x => `${t}: ${x}`));
  }
  await tab(page, 'today'); await page.click('#addBtn'); found.push(...(await page.evaluate(audit, {targets: true})).map(x => `habit sheet: ${x}`));
  await page.click('#habitSheet [data-close]');
  await tab(page, 'food'); await page.click('#addBtn'); found.push(...(await page.evaluate(audit, {targets: true})).map(x => `food sheet: ${x}`));
  expect([...new Set(found)]).toEqual([]);
  expect(err).toEqual([]);
});
for (const l of ['classic', ...LAYOUTS]) test(`${l}: 320 to 430 px, landscape and compact fit`, async ({page}) => {
  await seedDevice(page, {...fullDay(), ...look({layout: l, density: 'compact'})});
  await page.goto('/');
  for (const [width, height] of [[320, 568], [375, 812], [430, 932], [844, 390]]){
    await page.setViewportSize({width, height});
    for (const t of TABS){ await tab(page, t); await page.waitForTimeout(30);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${t} at ${width}`).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => [...document.querySelectorAll('.actions button, .tab')].filter(b => b.offsetParent && b.getBoundingClientRect().right > innerWidth + 1).length), `buttons ${t} at ${width}`).toBe(0); }
  }
});
