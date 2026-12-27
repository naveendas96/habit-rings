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
