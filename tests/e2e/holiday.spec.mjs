// The Holiday switch on Today (docs/PRODUCT_SPEC.md 3.3). Runs in every layout with LOOK=…
import { test, expect } from '@playwright/test';
import { fakeGitHub, seedDevice, synced, sampleHabits, TODAY, habitRow, ticked } from './helpers.mjs';

const YESTERDAY = '2026-12-15', SUNDAY = '2026-12-13';
const week = {'2026-12-10': ['water'], '2026-12-11': ['water'], '2026-12-12': ['water'], '2026-12-14': ['water']};       // Tuesday 15 missed

test('a missed day marked as a holiday keeps the streak; taking it back breaks it again', async ({page}) => {
  const f = sampleHabits(); f.settings.holidays = {'2026-11-02': true};
  const repo = await fakeGitHub(page, {'habits.json': f, 'checks.json': {...week, [TODAY]: ['water']}});
  await seedDevice(page, synced());
  await page.goto('/');
  await expect.poll(() => page.locator('#syncBtn').getAttribute('data-state')).toBe('synced');
  await expect(page.locator('#groups')).not.toContainText('🔥');
  await page.click(`.day[data-k="${YESTERDAY}"]`);
  await page.check('#holidaySw');
  await expect(page.locator('#toast')).toContainText('is a holiday');
  expect(repo.files['habits.json'].settings.holidays).toEqual({'2026-11-02': true, [YESTERDAY]: true});
  expect(repo.files['habits.json'].settings.calendarKey).toBe(f.settings.calendarKey);
  await page.click(`.day[data-k="${TODAY}"]`);
  await expect(page.locator('#holidaySw')).not.toBeChecked();              // only that day
  await expect(page.locator('#groups')).toContainText('🔥 5');
  await page.reload();
  await page.click(`.day[data-k="${YESTERDAY}"]`);
  await expect(page.locator('#holidaySw')).toBeChecked();
  await page.uncheck('#holidaySw');
  await expect(page.locator('#toast')).toContainText('counts again');
  await page.click(`.day[data-k="${TODAY}"]`);
  await expect(page.locator('#groups')).not.toContainText('🔥');
});

test('on a holiday every habit is still there and can be ticked; a Sunday has no switch', async ({page}) => {
  await seedDevice(page, {'ht.fileCache': sampleHabits(), 'ht.checks': week});
  await page.goto('/');
  await page.check('#holidaySw');
  await expect(page.locator('#groups')).toContainText('Nice to have');
  for (const id of ['water', 'walk']) await expect(habitRow(page, id)).toBeVisible();
  const box = page.locator('#groups [data-id="walk"]').first();
  await (await box.getAttribute('role') === 'checkbox' ? box : box.locator('[role=checkbox]')).click();
  await expect.poll(() => ticked(page, 'walk')).toBe('true');
  await page.click(`.day[data-k="${SUNDAY}"]`);
  await expect(page.locator('#holiday')).toBeHidden();
});

test('switched on and off while the upload is slow or fails: the last choice wins', async ({page}) => {
  const repo = await fakeGitHub(page);
  await seedDevice(page, synced());
  await page.goto('/');
  await expect.poll(() => page.locator('#syncBtn').getAttribute('data-state')).toBe('synced');
  repo.delay = 300;
  await page.check('#holidaySw'); await page.uncheck('#holidaySw');
  await expect.poll(() => repo.files['habits.json'].settings.holidays?.[TODAY]).toBe(false);
  repo.delay = 0; repo.fail['habits.json'] = 503;
  await page.check('#holidaySw');
  await expect(page.locator('#syncBtn')).not.toHaveAttribute('data-state', 'synced');
  await expect(page.locator('#holidaySw')).toBeChecked();
  delete repo.fail['habits.json'];
  await page.reload();
  await expect.poll(() => repo.files['habits.json'].settings.holidays?.[TODAY]).toBe(true);
  await expect(page.locator('#holidaySw')).toBeChecked();
});

/* ---------- holiday calories and the month ---------- */
const PAST = '2026-12-10';
const health = (a, r) => ({health: {activeKcal: a, restingKcal: r}});
const food = (date, kcal) => ({id: 'f-' + date, date, time: '13:00', meal: 'lunch', source: 'app', items: [{name: 'Test meal', kcal, protein: 100}]});
async function withFood(page, view){
  const f = sampleHabits(); f.settings.holidays = {[PAST]: true, [TODAY]: true};
  const days = Object.fromEntries(['08', '09', '10', '11', '12', '13', '14', '15', '16'].map(d => ['2026-12-' + d, health(600, d === '14' ? 700 : 2000)]));
  const repo = await fakeGitHub(page, {'habits.json': f, 'log.json': {days}, 'food.json': {version: 1, targets: {kcal: 2000, protein: 100}, days: {[PAST]: {note: 'Trip'}}, meals: [],
    entries: [food('2026-12-08', 1900), food('2026-12-09', 1800), food(PAST, 1000), food('2026-12-11', 2100), food('2026-12-12', 300), food('2026-12-14', 1900)]}});
  await seedDevice(page, synced());
  await page.goto('/');
  await expect.poll(() => page.locator('#syncBtn').getAttribute('data-state')).toBe('synced');
  await page.click(`.tab[data-view="${view}"]`);
  return repo;
}
test('a past holiday counts as 2,500 kcal, and the number can be changed and taken back', async ({page}) => {
  const repo = await withFood(page, 'food'), v = page.locator('#view-food');
  await expect(page.locator('#holidayKcal')).toContainText('From tomorrow');                 // today: nothing made up yet
  await expect(v).not.toContainText('Holiday estimate');
  await page.click(`.day[data-k="${PAST}"]`);
  await expect(v).toContainText('Holiday estimate'); await expect(v.locator('.meter').first()).toContainText('2,500');
  const box = page.locator('[data-act="daykcal"]');
  await box.fill('3100'); await box.blur();
  await expect(v.locator('.meter').first()).toContainText('3,100');
  await expect.poll(() => repo.files['food.json'].days[PAST]).toEqual({note: 'Trip', kcal: 3100});
  await box.fill('99999'); await box.blur();
  await expect(box).toHaveValue('3100');
  await box.fill(''); await box.blur();
  await expect(v.locator('.meter').first()).toContainText('2,500');
  await expect.poll(() => repo.files['food.json'].days[PAST]).toEqual({note: 'Trip'});
  expect(repo.files['food.json'].entries.length).toBe(6);                                     // the estimate is never saved as food
  await page.click('.day[data-k="2026-12-11"]');
  await expect(page.locator('#holidayKcal')).toHaveCount(0);
});
test('habits on a past holiday can still be ticked and unticked', async ({page}) => {
  const repo = await withFood(page, 'today');
  await page.click(`.day[data-k="${PAST}"]`);
  const box = page.locator('#groups [data-id="walk"]').first(), tap = async () => (await box.getAttribute('role') === 'checkbox' ? box : box.locator('[role=checkbox]')).click();
  await tap(); await expect.poll(() => repo.files['checks.json']?.[PAST]).toEqual(['walk']);
  await tap(); await expect.poll(() => repo.files['checks.json']?.[PAST] ?? []).toEqual([]);
});
test('the month adds up, and each day left out says why', async ({page}) => {
  await withFood(page, 'stats');
  const m = page.locator('#monthReport');
  await expect(m).toContainText('December 2026 so far');
  await expect(m).toContainText('Counts 4 of 15 finished days, 1 of them with holiday calories');
  await expect(m).toContainText('10,400'); await expect(m).toContainText('8,300'); await expect(m).toContainText('2,100');   // 4 × 2,600; 1,900 + 1,800 + 2,500 + 2,100
  await m.locator('summary').click();
  for (const why of ['no watch data', 'watch data incomplete', 'no food logged', 'food looks part logged']) await expect(m).toContainText('Not counted: ' + why);
  await expect(m.locator('[aria-label="Month after"]')).toBeDisabled(); await expect(m.locator('[aria-label="Month before"]')).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
