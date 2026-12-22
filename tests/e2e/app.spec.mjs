// P1-05 browser regression suite: startup, habits, nutrition, daily log, sync failures, backup, responsive UI.
// Every GitHub call goes to the in-memory fake (helpers.mjs); data is synthetic. This simulates a browser, not an
// iPhone: Shortcuts, Apple Health, Scriptable and push notifications are NOT exercised here (see docs/TESTING).
import { test, expect } from '@playwright/test';
import { fakeGitHub, seedDevice, synced, sampleHabits, TODAY, REPO, TOKEN, toastText } from './helpers.mjs';

const ls = (page, k) => page.evaluate(key => JSON.parse(localStorage.getItem(key) || 'null'), k);
const errors = page => { const out = []; page.on('pageerror', e => out.push(e.message)); page.on('console', m => m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text()) && out.push(m.text())); return out; };
const habit = (page, id) => page.locator(`#groups .habit[data-id="${id}"]`).first();
const tab = (page, v) => page.click(`.tab[data-view="${v}"]`);
const YESTERDAY = '2026-12-15', TOMORROW = '2026-12-17';

/* ---------- A. startup ---------- */
test.describe('startup', () => {
  test('fresh install shows the demo list and a sync banner, no errors', async ({page}) => {
    const errs = errors(page);
    await page.clock.setFixedTime(new Date(TODAY + 'T10:00:00+05:30'));
    await page.goto('/');
    await expect(page.locator('#groups .habit').first()).toBeVisible();
    await expect(page.locator('#syncBanner')).toContainText(/sync/i);
    expect(errs).toEqual([]);
  });
  test('existing local data (no sync) renders from this device', async ({page}) => {
    await seedDevice(page, {'ht.fileCache': sampleHabits(), 'ht.checks': {[TODAY]: ['water']}});
    await page.goto('/');
    await expect(habit(page, 'water')).toHaveAttribute('aria-checked', 'true');
  });
  test('synced data loads from GitHub', async ({page}) => {
    await fakeGitHub(page, {'checks.json': {[TODAY]: ['walk']}});
    await seedDevice(page, synced());
    await page.goto('/');
    await expect(habit(page, 'walk')).toHaveAttribute('aria-checked', 'true');
  });
  test('network down: cached data shows, status says so, nothing crashes', async ({page}) => {
    const errs = errors(page);
    await page.context().route(/api\.github\.com/, r => r.abort('internetdisconnected'));
    await seedDevice(page, synced({'ht.fileCache': sampleHabits(), 'ht.checks': {[TODAY]: ['water']}}));
    await page.goto('/');
    await expect(habit(page, 'water')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#syncBtn')).toHaveAttribute('data-state', /failed|partial|offline/);
    expect(errs).toEqual([]);
  });
  test('failed GitHub request (500) keeps the cache and reports it', async ({page}) => {
    const repo = await fakeGitHub(page);
    repo.fail['habits.json'] = 500;
    await seedDevice(page, synced({'ht.fileCache': sampleHabits()}));
    await page.goto('/');
    await expect(habit(page, 'water')).toBeVisible();
    await tab(page, 'settings');
    await expect(page.locator('#view-settings')).toContainText('GitHub error 500');
  });
  test('slow GitHub: the cached list shows before the response', async ({page}) => {
    await page.context().route(/api\.github\.com/, async r => { await new Promise(x => setTimeout(x, 4000)); r.abort(); });
    await seedDevice(page, synced({'ht.fileCache': sampleHabits()}));
    const t = Date.now();
    await page.goto('/');
    await expect(habit(page, 'water')).toBeVisible({timeout: 3000});
    expect(Date.now() - t).toBeLessThan(3500);
  });
  test('corrupted local records don\'t break the app', async ({page}) => {
    const errs = errors(page);
    await page.clock.setFixedTime(new Date(TODAY + 'T10:00:00+05:30'));
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.setItem('ht.checks', '{not json');
      localStorage.setItem('ht.food', JSON.stringify({entries: 'oops'}));
      localStorage.setItem('ht.weight', JSON.stringify([1, 2]));
      localStorage.setItem('ht.log', JSON.stringify({days: 'x'}));
      localStorage.setItem('ht.ops', JSON.stringify('garbage'));
    });
    await page.goto('/');
    for (const v of ['today', 'food', 'log', 'habits', 'stats', 'settings']) { await tab(page, v); await page.waitForTimeout(100); }
    expect(errs).toEqual([]);
  });
});

/* ---------- B. habits ---------- */
test.describe('habits', () => {
  test.beforeEach(async ({page}) => { await seedDevice(page, {'ht.fileCache': sampleHabits()}); await page.goto('/'); });

  test('tick and untick', async ({page}) => {
    await habit(page, 'water').click();
    await expect(habit(page, 'water')).toHaveAttribute('aria-checked', 'true');
    expect((await ls(page, 'ht.checks'))[TODAY]).toContain('water');
    await habit(page, 'water').click();
    await expect(habit(page, 'water')).toHaveAttribute('aria-checked', 'false');
  });
  test('future days can\'t be ticked', async ({page}) => {
    await page.click(`.day[data-k="${TOMORROW}"]`);
    await habit(page, 'water').click();
    expect((await ls(page, 'ht.checks'))?.[TOMORROW]).toBeFalsy();
  });
  test('add, edit, stop and resume a habit', async ({page}) => {
    await tab(page, 'habits');
    await page.click('#addBtn');
    await page.fill('#habitForm input[name="name"]', 'Floss');
    await page.click('#habitSave');
    await expect(page.locator('#view-habits')).toContainText('Floss');
    const id = (await ls(page, 'ht.local')).habits.find(h => h.name === 'Floss').id;
    await page.locator(`[data-edit="${id}"]`).first().click();
    await page.fill('#habitForm input[name="name"]', 'Floss teeth');
    await page.click('#habitSave');
    await expect(page.locator('#view-habits')).toContainText('Floss teeth');
    page.once('dialog', d => d.accept());
    await page.locator(`[data-edit="water"]`).first().click();
    await page.click('#deleteHabit');
    await expect(page.locator('#toast')).toContainText('Stopped');
    await tab(page, 'today');
    await expect(habit(page, 'water')).toHaveCount(0);
    await tab(page, 'habits');
    await page.click('details.ended summary');                         // stopped habits are folded away
    await page.locator(`[data-edit="water"]`).first().click();
    await expect(page.locator('#deleteHabit')).toContainText('Resume');
    await page.click('#deleteHabit');
    await tab(page, 'today');
    await expect(habit(page, 'water')).toBeVisible();
  });
  test('snooze and undo snooze', async ({page}) => {
    await habit(page, 'water').locator('xpath=..').locator('[data-more]').first().click().catch(async () => {
      await page.locator('[data-more="water"]').first().click();
    });
    await expect(page.locator('#moreSheet')).toBeVisible();
    await page.locator('#moreList [data-snz]').first().click();
    await expect(page.locator('#toast')).toContainText('Snoozed');
    expect(Object.keys((await ls(page, 'ht.snoozes'))[TODAY])).toContain('water');
    await page.locator('[data-more="water"]').first().click();
    await page.click('#moreList [data-snz=""]');
    await expect(page.locator('#toast')).toContainText('Moved back');
    expect((await ls(page, 'ht.snoozes'))[TODAY]).toBeFalsy();
  });
});

test('weekly goal, monthly goal, bonus habit and recurring task show on Today', async ({page}) => {
  const f = sampleHabits();
  f.habits.push({id: 'swim', name: 'Swim', category: 'health', perWeek: 3},
    {id: 'call', name: 'Call family', category: 'health', perMonth: 2},
    {id: 'guitar', name: 'Guitar', category: 'health', bonus: true, points: 2},
    {id: 'rent', name: 'Pay rent', category: 'health', every: 'month', due: '2026-12-16'});
  await seedDevice(page, {'ht.fileCache': f, 'ht.checks': {[YESTERDAY]: ['swim']}});
  await page.goto('/');
  await expect(page.locator('#groups')).toContainText('1/3 this week');
  await expect(page.locator('#groups')).toContainText('0/2 this month');
  await habit(page, 'guitar').click();
  await expect(page.locator('#groups')).toContainText('+2 ⭐');
  await habit(page, 'rent').click();
  await expect(habit(page, 'rent')).toHaveAttribute('aria-checked', 'true');
  expect((await ls(page, 'ht.local')).cdone.rent['2026-12-16']).toBe(true);
});

test('earn, spend and undo a streak restore', async ({page}) => {
  // 15k steps on Dec 14 earns one; water missed Dec 15 breaks a streak of Dec 10–14
  const days = ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-14'];
  await seedDevice(page, {'ht.fileCache': sampleHabits(), 'ht.checks': Object.fromEntries(days.map(d => [d, ['water']])),
    'ht.log': {days: {'2026-12-14': {health: {steps: 16000}}}}});
  await page.goto('/');
  await page.locator('[data-more="water"]').first().click();
  const spend = page.locator('#moreList [data-rst][data-on="1"]');
  await expect(spend).toBeVisible();
  await spend.click();
  await expect(page.locator('#toast')).toContainText('kept');
  expect((await ls(page, 'ht.restores'))[YESTERDAY]).toContain('water');
  await page.click(`.day[data-k="${YESTERDAY}"]`);                 // undo is offered on the restored day
  await page.locator('[data-more="water"]').first().click();
  await page.click('#moreList [data-rst][data-on="0"]');
  await expect(page.locator('#toast')).toContainText('given back');
  expect((await ls(page, 'ht.restores'))[YESTERDAY]).toBeFalsy();
});

/* ---------- C. nutrition ---------- */
test.describe('nutrition', () => {
  test.beforeEach(async ({page}) => { await seedDevice(page, {'ht.fileCache': sampleHabits()}); await page.goto('/'); await tab(page, 'food'); });

  test('add and remove food; totals follow', async ({page}) => {
    await page.click('#addBtn');
    await page.fill('#foodForm input[name="q"]', 'Test oats');
    await page.fill('#foodForm input[name="kcal"]', '350');
    await page.fill('#foodForm input[name="protein"]', '12');
    await page.click('#foodForm .save');
    await expect(page.locator('#view-food')).toContainText('350');
    const e = (await ls(page, 'ht.food')).entries;
    expect(e).toHaveLength(1); expect(e[0].items[0]).toMatchObject({name: 'Test oats', kcal: 350, protein: 12});
    page.once('dialog', d => d.accept());
    await page.click(`[data-act="fdel"][data-id="${e[0].id}"]`);
    await expect.poll(async () => (await ls(page, 'ht.food')).entries.length).toBe(0);
  });
  test('weight: record, keep body composition, remove', async ({page}) => {
    await page.evaluate(d => localStorage.setItem('ht.weight', JSON.stringify({version: 1, entries: [{date: d, kg: 86, bodyFat: 24, leanKg: 65.4}]})), TODAY);
    await page.reload(); await tab(page, 'food');
    await expect(page.locator('#view-food')).toContainText('Body fat');
    const box = page.locator('input[data-act="weight"]');
    await box.fill('85.5'); await box.blur();
    await expect.poll(async () => (await ls(page, 'ht.weight')).entries[0]).toMatchObject({kg: 85.5, bodyFat: 24, leanKg: 65.4});
    await box.fill(''); await box.blur();
    await expect.poll(async () => (await ls(page, 'ht.weight')).entries.length).toBe(0);
  });
  test('invalid weight is refused', async ({page}) => {
    const box = page.locator('input[data-act="weight"]');
    await box.fill('5'); await box.blur();
    await expect(page.locator('#toast')).toContainText('20–400');
    expect((await ls(page, 'ht.weight'))?.entries?.length ?? 0).toBe(0);
  });
  test('food targets', async ({page}) => {
    await tab(page, 'settings');
    const kcal = page.locator('input[data-target="kcal"]');
    await kcal.fill('1750'); await kcal.blur();
    await expect.poll(async () => (await ls(page, 'ht.food'))?.targets?.kcal).toBe(1750);
  });
});

test('habit food and MyFitnessPal: ticked shake adds food; a MyFitnessPal day isn\'t double counted', async ({page}) => {
  const f = sampleHabits();
  f.habits.push({id: 'shake', name: 'Protein shake', category: 'health', food: {kcal: 130, protein: 23}});
  await seedDevice(page, {'ht.fileCache': f, 'ht.checks': {[YESTERDAY]: ['shake']},
    'ht.log': {days: {[TODAY]: {nutrition: {kcal: 1200, protein: 90, updated: '20:00'}, mfp: {items: [{meal: 'Lunch', name: 'Rice', kcal: 400, protein: 8}], updated: '20:00'}}}}});
  await page.goto('/'); await tab(page, 'food');
  await expect(page.locator('#view-food')).toContainText('MyFitnessPal');
  await page.click(`.day[data-k="${YESTERDAY}"]`);
  await expect(page.locator('#view-food')).toContainText('130');
});

/* ---------- D. daily log ---------- */
test('daily log: add exercise, sets, remove; work hours, focus; Health and Trainerize fields survive', async ({page}) => {
  await seedDevice(page, {'ht.fileCache': sampleHabits(),
    'ht.log': {days: {[TODAY]: {health: {steps: 7000}, session: {source: 'trainerize', name: 'Upper'}}}}});
  await page.goto('/'); await tab(page, 'log');
  await page.click('[data-act="addex"]');
  await page.fill('#exForm input[name="q"]', 'Goblet squat');
  await page.click('#exForm .save');
  await expect(page.locator('#view-log')).toContainText('Goblet squat');
  await page.click('[data-act="addset"][data-i="0"]');
  await page.click('[data-act="hours"][data-d="0.5"]');
  await page.click('[data-act="focus"][data-v="4"]');
  const d = (await ls(page, 'ht.log')).days[TODAY];
  expect(d.workout[0].name).toBe('Goblet squat');
  expect(d.work.focus).toBe(4); expect(typeof d.work.hours).toBe('number');
  expect(d.health).toEqual({steps: 7000}); expect(d.session.source).toBe('trainerize');
  await page.click('[data-act="exdel"][data-i="0"]');
  await expect.poll(async () => (await ls(page, 'ht.log')).days[TODAY].workout ?? []).toEqual([]);
});

/* ---------- E. sync failures ---------- */
test('invalid token: sign-in needed, data stays', async ({page}) => {
  await fakeGitHub(page);
  await seedDevice(page, {'ht.gh': {repo: REPO, token: 'github_pat_WRONG'}, 'ht.syncRepo': REPO, 'ht.fileCache': sampleHabits(), 'ht.checks': {[TODAY]: ['water']}});
  await page.goto('/');
  await expect(page.locator('#syncBtn')).toHaveAttribute('data-state', 'auth');
  await expect(habit(page, 'water')).toHaveAttribute('aria-checked', 'true');
});
test('failed PUT keeps the change queued; it uploads on retry', async ({page}) => {
  const repo = await fakeGitHub(page, {'checks.json': {}});
  await seedDevice(page, synced());
  await page.goto('/');
  await page.context().route(/contents\/checks\.json/, r => r.request().method() === 'PUT' ? r.fulfill({status: 500, body: '{}'}) : r.fallback());
  await habit(page, 'water').click();
  await expect.poll(async () => (await ls(page, 'ht.ops')).length, {timeout: 8000}).toBe(1);
  await page.waitForTimeout(2500);
  expect(repo.files['checks.json']).toEqual({});
  await page.context().unroute(/contents\/checks\.json/);
  await page.click('#syncBtn');
  await expect.poll(() => repo.files['checks.json'][TODAY] ?? []).toContain('water');
  expect(await ls(page, 'ht.ops')).toEqual([]);
});
test('a stale read finishing after an upload doesn\'t undo the tick', async ({page}) => {
  const repo = await fakeGitHub(page, {'checks.json': {}});
  await seedDevice(page, synced());
  let slow = true;
  await page.context().route(/contents\/checks\.json/, async r => {
    if (r.request().method() === 'GET' && slow) { slow = false; const resp = await r.fetch(); await new Promise(x => setTimeout(x, 2500)); return r.fulfill({response: resp}); }
    return r.fallback();
  });
  await page.goto('/');
  await habit(page, 'water').click();
  await expect.poll(() => repo.files['checks.json'][TODAY] ?? []).toContain('water');
  await page.waitForTimeout(2600);
  await expect(habit(page, 'water')).toHaveAttribute('aria-checked', 'true');
});
test('offline edits with the app open upload when back online', async ({page, context}) => {
  const repo = await fakeGitHub(page, {'checks.json': {}});
  await seedDevice(page, synced());
  await page.goto('/');
  await context.setOffline(true);
  await habit(page, 'water').click();
  await page.waitForTimeout(1800);
  await context.setOffline(false);
  await expect.poll(() => repo.files['checks.json'][TODAY] ?? [], {timeout: 10000}).toContain('water');
});
test('storage full: the user is told, nothing claims "saved"', async ({page}) => {
  await seedDevice(page, {'ht.fileCache': sampleHabits()});
  await page.goto('/');
  await page.evaluate(() => { Storage.prototype.setItem = function(){ throw new DOMException('full', 'QuotaExceededError'); }; });
  await habit(page, 'water').click();
  await expect(page.locator('#toast')).toContainText(/could not save/i);
  await expect(habit(page, 'water')).toHaveAttribute('aria-checked', 'false');
});
test('reconnect to the same repo is not a first sync; a different repo keeps the old data in Recovery', async ({page}) => {
  const repo = await fakeGitHub(page, {'checks.json': {}, 'weight.json': {version: 1, entries: [{date: '2026-12-01', kg: 90}]},
    'tester/other-data:habits.json': sampleHabits()});
  repo.scoped = ['tester/other-data'];                                 // the other repo has only habits.json
  await seedDevice(page, synced());
  await page.goto('/');
  await expect.poll(async () => (await ls(page, 'ht.weight'))?.entries?.length).toBe(1);
  await tab(page, 'settings');
  page.on('dialog', d => d.accept());
  await page.click('#disconnect');
  await page.fill('#ghRepo', 'tester/other'); await page.fill('#ghToken', TOKEN);
  await page.click('#connect');
  await expect.poll(async () => (await ls(page, 'ht.recovery') || []).some(x => /switching/.test(x.reason || ''))).toBe(true);
  await expect.poll(async () => (await ls(page, 'ht.weight'))?.entries?.length ?? 0).toBe(0);      // the other repo's data isn't mixed in
  expect(JSON.stringify(await ls(page, 'ht.recovery'))).toContain('"kg":90');                   // the old repo's data is kept
});

/* ---------- F. backup ---------- */
test('legacy (v1) backup imports; an invalid one is refused and changes nothing', async ({page}) => {
  await seedDevice(page, {'ht.fileCache': sampleHabits(), 'ht.checks': {[TODAY]: ['walk']}});
  await page.goto('/'); await tab(page, 'settings');
  page.on('dialog', d => d.accept());
  const v1 = {app: 'habit-rings', exported: '2026-11-01T00:00:00Z', file: sampleHabits(), local: {habits: [], categories: [], hidden: [], settings: {}, cdone: {}}, checks: {'2026-11-30': ['water']}};
  await page.setInputFiles('#importFile', {name: 'v1.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(v1))});
  await expect.poll(async () => await ls(page, 'ht.checks')).toEqual({[TODAY]: ['walk'], '2026-11-30': ['water']});
  await page.setInputFiles('#importFile', {name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"habit-rings","backupVersion":2,"data":{"food":{"entries":"x"}}}')});
  await expect(page.locator('#toast')).toContainText('Not imported');
  await page.setInputFiles('#importFile', {name: 'cut.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"habit-ri')});   // interrupted download
  await expect(page.locator('#toast')).toContainText('not valid JSON');
  expect(await ls(page, 'ht.checks')).toEqual({[TODAY]: ['walk'], '2026-11-30': ['water']});
});

/* ---------- H. responsive UI ---------- */
for (const scheme of ['light', 'dark']) test(`all six tabs, ${scheme}: no page overflow, primary actions reachable`, async ({page}) => {
  const errs = errors(page);
  await page.emulateMedia({colorScheme: scheme});
  await seedDevice(page, {'ht.fileCache': sampleHabits()});
  await page.goto('/');
  for (const v of ['today', 'food', 'log', 'habits', 'stats', 'settings']) {
    await tab(page, v); await page.waitForTimeout(150);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over, v + ' overflows').toBeLessThanOrEqual(1);
    for (const sel of ['#addBtn', '#syncBtn', `.tab[data-view="${v}"]`]) {
      const b = page.locator(sel);
      if (await b.count() && await b.isVisible()) { const box = await b.boundingBox(); expect(box.width * box.height, sel).toBeGreaterThan(20 * 20); }
    }
  }
  expect(errs).toEqual([]);
});
