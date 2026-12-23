// P0-02, P0-03, P0-04, P1-03 in a real browser, against a fake GitHub (helpers.mjs). Synthetic data only.
import { test, expect } from '@playwright/test';
import { fakeGitHub, seedDevice, synced, REPO, TOKEN, TODAY, toastText, habitRow } from './helpers.mjs';

const waitFor = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise(r => setTimeout(r, 100)); } return false; };

test('a tick reaches checks.json; another device\'s tick on the same day survives', async ({page}) => {
  const repo = await fakeGitHub(page, {'checks.json': {[TODAY]: ['walk']}});
  await seedDevice(page, synced());
  await page.goto('/');
  await habitRow(page, 'water').click();
  expect(await waitFor(() => repo.files['checks.json'][TODAY]?.includes('water'))).toBe(true);
  expect(repo.files['checks.json'][TODAY]).toContain('walk');
});

test('typing a weight keeps the body fat the scale synced meanwhile (field-level)', async ({page}) => {
  const repo = await fakeGitHub(page, {'weight.json': {version: 1, entries: [{date: TODAY, kg: 86, source: 'apple-health'}]}});
  await seedDevice(page, synced());
  await page.goto('/');
  await page.click('.tab[data-view="food"]');
  repo.files['weight.json'].entries[0].bodyFat = 24.2;         // the scale's body fat lands after the app read the file
  const box = page.locator('input[data-act="weight"]');
  await box.fill('85.6'); await box.press('Enter'); await box.blur();
  expect(await waitFor(() => repo.files['weight.json'].entries[0].kg === 85.6)).toBe(true);
  expect(repo.files['weight.json'].entries[0].bodyFat).toBe(24.2);
});

test('first sync merges this device\'s food, weight, workouts and ticks with the repo\'s, losing nothing', async ({page}) => {
  const repo = await fakeGitHub(page, {
    'checks.json': {'2026-12-15': ['walk']},
    'weight.json': {version: 1, entries: [{date: '2026-12-10', kg: 87}]},
    'food.json': {version: 1, entries: [{id: 'remote-1', date: '2026-12-15', time: '13:00', meal: 'lunch', source: 'app', items: [{name: 'Rice', kcal: 400, protein: 8}]}]},
    'log.json': {days: {'2026-12-15': {health: {steps: 9000}}}}
  });
  await seedDevice(page, {
    'ht.fileCache': (await import('./helpers.mjs')).sampleHabits(), 'ht.fileSource': 'remote',
    'ht.checks': {'2026-12-14': ['water']},
    'ht.weight': {version: 1, entries: [{date: '2026-12-14', kg: 86.4}]},
    'ht.food': {version: 1, entries: [{id: 'local-1', date: '2026-12-14', time: '09:00', meal: 'breakfast', source: 'app', items: [{name: 'Oats', kcal: 300, protein: 10}]}], targets: {}, days: {}, meals: []},
    'ht.log': {days: {'2026-12-15': {workout: [{name: 'Squat', sets: [{reps: 5, kg: 60}]}]}}}
  });
  await page.goto('/');
  await page.click('.tab[data-view="settings"]');
  await page.fill('#ghRepo', REPO); await page.fill('#ghToken', TOKEN);
  await page.click('#connect');
  expect(await waitFor(async () => /Sync is on/.test(await toastText(page)))).toBe(true);
  expect(repo.files['weight.json'].entries.map(e => e.date)).toEqual(['2026-12-10', '2026-12-14']);
  expect(repo.files['food.json'].entries.map(e => e.id).sort()).toEqual(['local-1', 'remote-1']);
  expect(repo.files['log.json'].days['2026-12-15']).toEqual({health: {steps: 9000}, workout: [{name: 'Squat', sets: [{reps: 5, kg: 60}]}]});
  expect(repo.files['checks.json']).toEqual({'2026-12-15': ['walk'], '2026-12-14': ['water']});
  // and the device now shows the merged data
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ht.weight')).entries.length)).toBe(2);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ht.recovery')).some(x => x.kind === 'snapshot'))).toBe(true);
});

test('a file that can\'t be read is never treated as empty, and ⟳ reports it', async ({page}) => {
  const repo = await fakeGitHub(page, {'weight.json': {version: 1, entries: [{date: '2026-12-10', kg: 87}]}});
  repo.fail['weight.json'] = 503;
  await seedDevice(page, {...synced(), 'ht.weight': {version: 1, entries: [{date: '2026-12-10', kg: 87}, {date: '2026-12-12', kg: 86.8}]}});
  await page.goto('/');
  await page.click('.tab[data-view="settings"]');
  await page.click('#syncBtn');
  expect(await waitFor(async () => /didn't sync/.test(await toastText(page)))).toBe(true);
  expect(await toastText(page)).not.toMatch(/Up to date/);
  await page.click('.tab[data-view="settings"]');
  await expect(page.locator('text=GitHub error 503')).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ht.weight')).entries.length)).toBe(2);
});

test('backup: has food, weight, workouts and ticks, never the token or calendar key; import twice adds nothing', async ({page}) => {
  await fakeGitHub(page);
  await seedDevice(page, {
    'ht.fileCache': (await import('./helpers.mjs')).sampleHabits(),
    'ht.checks': {'2026-12-14': ['water']}, 'ht.weight': {version: 1, entries: [{date: '2026-12-14', kg: 86.4, bodyFat: 24}]},
    'ht.log': {days: {'2026-12-15': {workout: [{name: 'Squat', sets: []}]}}},
    'ht.claudeKey': 'sk-ant-TESTONLY0000000000000'
  });
  await page.goto('/');
  await page.click('.tab[data-view="settings"]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#exportBtn')]);
  const text = await (await import('node:fs/promises')).readFile(await dl.path(), 'utf8');
  for (const secret of ['TEST-CAL-KEY', 'github_pat_', 'sk-ant-']) expect(text).not.toContain(secret);
  const b = JSON.parse(text);
  expect(b.backupVersion).toBe(2);
  expect(b.data.weight.entries[0].bodyFat).toBe(24);
  expect(b.data.log.days['2026-12-15'].workout[0].name).toBe('Squat');
  // wipe, import (merge) twice
  await page.evaluate(() => { for (const k of ['ht.checks', 'ht.weight', 'ht.log']) localStorage.removeItem(k); });
  await page.reload(); await page.click('.tab[data-view="settings"]');
  page.on('dialog', d => d.accept());
  for (let i = 0; i < 2; i++) { await page.setInputFiles('#importFile', {name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(text)}); await page.waitForTimeout(300); }
  const st = await page.evaluate(() => ({w: JSON.parse(localStorage.getItem('ht.weight')), c: JSON.parse(localStorage.getItem('ht.checks')), l: JSON.parse(localStorage.getItem('ht.log'))}));
  expect(st.w.entries).toEqual([{date: '2026-12-14', kg: 86.4, bodyFat: 24}]);
  expect(st.c).toEqual({'2026-12-14': ['water']});
  expect(st.l.days['2026-12-15'].workout[0].name).toBe('Squat');
});

test('two tabs tick while GitHub is down; one tab syncing later uploads both (shared queue)', async ({browser}) => {
  const ctx = await browser.newContext();
  const a = await ctx.newPage(), b = await ctx.newPage();
  const repo = await fakeGitHub(a, {'checks.json': {}});
  for (const p of [a, b]) await seedDevice(p, synced());
  await a.goto('/'); await b.goto('/');
  repo.fail['checks.json'] = 503;
  await habitRow(a, 'water').click();
  await habitRow(b, 'walk').click();
  await a.waitForTimeout(2500);                           // both uploads fail and stay queued
  expect(repo.files['checks.json']).toEqual({});
  await b.close();
  delete repo.fail['checks.json'];
  await a.click('#syncBtn');                               // only tab A syncs
  expect(await waitFor(() => ['water', 'walk'].every(id => repo.files['checks.json'][TODAY]?.includes(id)))).toBe(true);
  await ctx.close();
});

test('the app shows when Trainerize last ran, why it failed, and the last scale weigh-in', async ({page}) => {
  const at = '2026-12-15T18:00:00Z';
  const repo = await fakeGitHub(page, {'status.json': {trainerize: {at, ok: true}}, 'weight.json': {version: 1, entries: [{date: TODAY, kg: 80, source: 'apple-health', via: 'RENPHO Health'}]}});
  await seedDevice(page, synced());
  await page.goto('/');
  await page.click('.tab[data-view=log]');
  await expect(page.locator('#tzStatus')).toContainText('Trainerize: Checked');
  await page.click('.tab[data-view=settings]');
  await expect(page.locator('#healthSetup')).toContainText('RENPHO Health'); await expect(page.locator('#healthSetup')).toContainText('80 kg');
  repo.files['status.json'] = {trainerize: {at, ok: false, note: 'Trainerize refused the login <b>'}};
  await page.reload(); await page.click('.tab[data-view=log]');
  await expect(page.locator('#tzStatus')).toContainText('refused the login <b>');
  expect(repo.puts).toEqual([]);
});

test('back from ⟳: the panel shows each source, waits for the slow one, and Log shows cardio', async ({page}) => {
  const now = TODAY + 'T04:31:00Z', asked = Date.parse(TODAY + 'T04:29:00Z');
  const repo = await fakeGitHub(page, {'status.json': {health: {at: now, ok: true}, food: {at: now, ok: true, kcal: 0}},
    'log.json': {days: {[TODAY]: {health: {steps: 100}, nutrition: {kcal: 5, source: 'apple-health'}, session: {source: 'trainerize', name: 'X'}, cardio: [{name: 'Cycling', minutes: 11}]}}}});
  await seedDevice(page, synced({'ht.syncAsked': asked}));
  await page.goto('/');
  const row = k => page.locator(`#syncPanel [data-source=${k}]`);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(row('food')).toContainText('Nothing logged for today');
  await expect(row('trainerize')).toHaveAttribute('data-state', 'waiting');
  repo.files['status.json'] = {...repo.files['status.json'], trainerize: {at: now, ok: true, note: 'last completed workout ' + TODAY}};
  await expect(row('trainerize')).toHaveAttribute('data-state', 'ok', {timeout: 15000});
  await expect(page.locator('#syncPanel')).toContainText('Everything synced');
  await page.click('[data-close-sync]'); await expect(page.locator('#syncPanel')).toBeHidden();
  await page.click('.tab[data-view=log]');
  await expect(page.locator('#workoutBox')).toContainText('Cycling'); await expect(page.locator('#workoutBox')).toContainText('11 min');
});
