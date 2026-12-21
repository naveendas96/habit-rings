// P1-04 in the app: a schedule edit keeps the old rules in habits.json history, and an agent's edit to another field
// of the same habit, made meanwhile, survives (field-level upload). Fake GitHub, synthetic data.
import { test, expect } from '@playwright/test';
import { fakeGitHub, seedDevice, synced, TODAY } from './helpers.mjs';

test('changing a habit\'s days keeps the old days for past dates; a concurrent agent edit survives', async ({page}) => {
  const repo = await fakeGitHub(page);
  await seedDevice(page, synced());
  await page.goto('/');
  await page.click('.tab[data-view="habits"]');
  await page.locator('[data-edit="walk"]').first().click();
  repo.files['habits.json'].habits.find(h => h.id === 'walk').icon = '🚶';          // an AI agent edits habits.json meanwhile
  await page.click('#habitForm [data-r="daily"]');
  await page.click('#habitSave');
  await expect.poll(() => repo.files['habits.json'].habits.find(h => h.id === 'walk').history?.length ?? 0).toBe(1);
  const walk = repo.files['habits.json'].habits.find(h => h.id === 'walk');
  expect(Array.isArray(walk.days)).toBe(false);                                  // every day now
  expect(walk.history[0]).toMatchObject({until: '2026-12-15', days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat']});
  expect(walk.icon).toBe('🚶');
  expect(walk.name).toBe('Walk');
});
