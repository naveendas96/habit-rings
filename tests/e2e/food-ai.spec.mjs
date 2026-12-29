// Food sheet → AI apps, Google and photo estimates. Nothing leaves the browser: every outside call is intercepted.
import { test, expect } from '@playwright/test';
import { fakeGitHub, seedDevice, synced, TODAY, toastText } from './helpers.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const photo = {name: 'lunch.png', mimeType: 'image/png', buffer: PNG};
const REPLY = '```json\n{"source":"photo","confidence":"medium","note":"1 tsp oil","items":[{"name":"Test dal","grams":150,"portion":"1 katori","kcal":180,"protein":9,"carbs":24,"fat":5}]}\n```';

// record where the app tries to go instead of going there
async function open(page, {standalone = false, key} = {}){
  await page.addInitScript(({standalone, key}) => {
    window.__left = []; window.__opened = [];
    window.open = u => { window.__opened.push(u); return null; };
    document.addEventListener('click', e => { const a = e.target.closest?.('a[href^="x-safari-"]'); if (a){ e.preventDefault(); window.__left.push(a.getAttribute('href')); } }, true);
    Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText: async t => { window.__copied = t; }, readText: async () => window.__clip || ''}});
    if (standalone){ Object.defineProperty(navigator, 'standalone', {value: true}); Object.defineProperty(navigator, 'userAgent', {value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)'}); }
    if (key) localStorage.setItem('ht.claudeKey', key);
  }, {standalone, key});
  const repo = await fakeGitHub(page, {'food.json': {version: 1, targets: {kcal: 2000}, entries: [], days: {}, meals: []}});
  await seedDevice(page, synced());
  await page.goto('/');
  await page.click('.tab[data-view="food"]');
  await page.click('#addBtn');
  await expect(page.locator('#foodSheet')).toBeVisible();
  return repo;
}
const query = u => new URL(u.replace(/^x-safari-/, '')).searchParams.get('q');

test('Home Screen app: AI and Google open outside, never in a layer over the app', async ({page}) => {
  await open(page, {standalone: true});
  await page.fill('#foodForm [name=q]', '2 idli with sambar');
  for (const ai of ['claude', 'chatgpt', 'gemini', 'google']) await page.click(`[data-ai="${ai}"]`);
  await expect.poll(() => page.evaluate(() => window.__left.length)).toBe(4);
  expect(await page.evaluate(() => window.__opened)).toEqual([]);
  const left = await page.evaluate(() => window.__left);
  expect(left.every(u => u.startsWith('x-safari-https://'))).toBe(true);
  for (const u of [left[0], left[1], left[3]]) expect(query(u)).toMatch(/2 idli with sambar[\s\S]*"items"/);
  await expect(page.locator('#aiAway a')).toHaveAttribute('href', /^https:\/\/www\.google\.com/);
  await expect(page.locator('#foodForm [name=q]')).toHaveValue('2 idli with sambar');     // still there on return
});
test('in a normal browser they open a new tab', async ({page}) => {
  test.skip(test.info().project.name !== 'chromium');
  await open(page);
  await page.fill('#foodForm [name=q]', 'poha');
  await page.click('[data-ai="google"]');
  await expect.poll(() => page.evaluate(() => window.__opened.length)).toBe(1);
  expect(query(await page.evaluate(() => window.__opened[0]))).toMatch(/poha[\s\S]*do not ask[\s\S]*"items"/);
});
test('app closed by iOS meanwhile: the sheet comes back; cancelled: it does not', async ({page}) => {
  await open(page, {standalone: true});
  await page.click('#mealSeg [data-meal="dinner"]');
  await page.fill('#foodForm [name=q]', 'poha');
  await page.click('[data-ai="claude"]');
  await expect.poll(() => page.evaluate(() => window.__left.length)).toBe(1);
  await page.reload();
  await expect(page.locator('#foodSheet')).toBeVisible();
  await expect(page.locator('#foodForm [name=q]')).toHaveValue('poha');
  await expect(page.locator('#mealSeg .on')).toHaveAttribute('data-meal', 'dinner');
  await page.click('#foodSheet [data-close]');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('ht.foodDraft'))).toBeNull();
  await page.reload();
  await expect(page.locator('#groups .habit').first()).toBeVisible();
  await expect(page.locator('#foodSheet')).toBeHidden();
});
test('with an API key a photo gives the numbers, and one tap adds them', async ({page}) => {
  let sent;
  await page.context().route(/api\.anthropic\.com/, async r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({status: 204, headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}});
    sent = r.request().postDataJSON();
    await r.fulfill({status: 200, contentType: 'application/json', headers: {'access-control-allow-origin': '*'},
      body: JSON.stringify({id: 'msg_test', type: 'message', role: 'assistant', model: 'test', stop_reason: 'end_turn', content: [{type: 'text', text: REPLY}], usage: {input_tokens: 1, output_tokens: 1}})});
  });
  const repo = await open(page, {key: 'TEST-not-a-real-key'});
  await page.setInputFiles('#aiFile', photo);
  await expect(page.locator('#aiPreview')).toContainText('Test dal');
  expect(sent.messages[0].content.map(c => c.type)).toEqual(['image', 'text']);
  expect(sent.messages[0].content[1].text).toMatch(/do not ask/);
  expect(repo.files['food.json'].entries).toEqual([]);                   // nothing saved before you tap Add
  await page.click('[data-act="aiadd"]');
  await expect.poll(() => repo.files['food.json'].entries.map(e => [e.date, e.source, e.items[0].kcal])).toEqual([[TODAY, 'photo', 180]]);
});
test('a rejected key says so and offers another try', async ({page}) => {
  await page.context().route(/api\.anthropic\.com/, r => r.request().method() === 'OPTIONS'
    ? r.fulfill({status: 204, headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}})
    : r.fulfill({status: 401, contentType: 'application/json', headers: {'access-control-allow-origin': '*'}, body: '{"type":"error","error":{"type":"authentication_error","message":"bad key"}}'}));
  await open(page, {key: 'TEST-not-a-real-key'});
  await page.setInputFiles('#aiFile', photo);
  await expect(page.locator('#aiPhoto')).toContainText('key was rejected');
  await expect(page.locator('[data-act="airetry"]')).toBeVisible();
});
test('without a key the photo and the question go to the share sheet; the reply pastes back', async ({page}) => {
  await page.addInitScript(() => {
    navigator.canShare = () => true;
    navigator.share = async d => { window.__shared = {files: d.files.map(f => f.name), text: d.text, copiedFirst: window.__copied}; };
  });
  const repo = await open(page, {standalone: true});
  await page.setInputFiles('#aiFile', photo);
  await page.click('[data-act="aishare"]');
  await expect.poll(() => page.evaluate(() => window.__shared)).toMatchObject({files: ['lunch.png'], copiedFirst: expect.stringMatching(/photo attached[\s\S]*"items"/)});
  await page.evaluate(t => { window.__clip = t; }, REPLY);
  await page.click('[data-act="aipaste"]');
  await page.click('[data-act="aiadd"]');
  await expect.poll(() => repo.files['food.json'].entries.length).toBe(1);
  expect(await toastText(page)).toMatch(/180 kcal/);
});

// a slow copy, as on the phone: the share list must wait for it
const slowShare = () => {
  navigator.canShare = () => true; window.__shares = [];
  navigator.clipboard.writeText = t => new Promise(r => setTimeout(() => { window.__copied = t; r(); }, 100));
  navigator.share = async d => { window.__shares.push({files: d.files.map(f => f.name), text: d.text, copied: window.__copied}); };
};
// the photo copy, as Safari does it: the promise inside the ClipboardItem is awaited; `ok` false = refused
const photoCopy = ok => {
  window.ClipboardItem = class { constructor(o){ this.o = o; } };
  navigator.clipboard.write = async ([item]) => { if (!ok) throw new DOMException('x', 'NotAllowedError'); const b = await item.o['image/png']; window.__photo = {type: b.type, size: b.size}; };
};
test('after a photo Claude and ChatGPT open at once with the photo copied, no share list', async ({page}) => {
  await open(page, {standalone: true});
  await page.evaluate(slowShare); await page.evaluate(photoCopy, true);
  await page.setInputFiles('#aiFile', photo);
  for (const [i, ai] of ['claude', 'chatgpt'].entries()){
    await page.evaluate(() => { window.__photo = null; });
    await page.click(`[data-ai="${ai}"]`);
    await expect.poll(() => page.evaluate(() => window.__left.length)).toBe(i + 1);
    expect(await page.evaluate(() => window.__photo)).toMatchObject({type: 'image/png'});
    expect(query(await page.evaluate(() => window.__left.at(-1)))).toMatch(/photo attached[\s\S]*"items"/);
  }
  expect(await page.evaluate(() => window.__shares)).toEqual([]);
  await expect(page.locator('#aiAway')).toContainText('tap Paste');
});
test('a saved chat is opened for every photo; public and foreign links are not taken', async ({page}) => {
  await open(page, {standalone: true});
  await page.evaluate(slowShare); await page.evaluate(photoCopy, true);
  await page.click('#aiChats summary');
  await page.click('[data-act="chatintro"]');
  await expect.poll(() => page.evaluate(() => window.__copied)).toMatch(/all the meals of one day[\s\S]*"items"/);
  for (const bad of ['https://chatgpt.com/share/abc-1', 'https://chatgpt.com.example.com/c/abc-1', 'javascript:alert(1)']){
    await page.fill('#aiChatLink', bad);
    expect(await page.evaluate(() => localStorage.getItem('ht.aiChats'))).toBeNull();
  }
  await page.fill('#aiChatLink', 'https://chatgpt.com/c/abc-1?x=1');
  await page.fill('#aiChatLink', 'https://gemini.google.com/app/def2');
  await expect(page.locator('#aiChatList')).toContainText('ChatGPT'); await expect(page.locator('#aiChatList')).toContainText('Gemini');
  await page.setInputFiles('#aiFile', photo);
  await page.click('[data-ai="chatgpt"]');
  await expect.poll(() => page.evaluate(() => window.__left)).toEqual(['x-safari-https://chatgpt.com/c/abc-1']);
  await page.click('[data-ai="gemini"]');
  await expect.poll(() => page.evaluate(() => window.__left.at(-1))).toBe('x-safari-https://gemini.google.com/app/def2');
  await page.click('[data-forget-chat="chatgpt"]');
  await page.click('[data-ai="chatgpt"]');
  await expect.poll(() => page.evaluate(() => window.__left.at(-1))).toMatch(/^x-safari-https:\/\/chatgpt\.com\/\?q=/);
});
test('Google and Gemini without a saved chat use the share list, with the question already copied', async ({page}) => {
  await open(page, {standalone: true});
  await page.evaluate(slowShare); await page.evaluate(photoCopy, true);
  await page.setInputFiles('#aiFile', photo);
  for (const [i, ai] of ['gemini', 'google'].entries()){
    await page.evaluate(() => { window.__copied = undefined; });
    await page.click(`[data-ai="${ai}"]`);
    await expect.poll(() => page.evaluate(() => window.__shares.length)).toBe(i + 1);
    expect(await page.evaluate(() => window.__shares.at(-1))).toEqual({files: ['lunch.png'], copied: expect.stringMatching(/photo attached[\s\S]*"items"/)});
  }
  expect(await page.evaluate(() => [window.__left, window.__opened])).toEqual([[], []]);
});
test('photo copy refused: falls back to the share list; list refused: says to tap again', async ({page}) => {
  await open(page, {standalone: true});
  await page.evaluate(slowShare); await page.evaluate(photoCopy, false);
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('no'); }; });
  await page.setInputFiles('#aiFile', photo);
  await page.click('[data-ai="chatgpt"]');
  await expect.poll(() => page.evaluate(() => window.__shares[0]?.text)).toMatch(/"items"/);
  await page.evaluate(() => { navigator.share = async () => { throw new DOMException('x', 'NotAllowedError'); }; });
  await page.click('[data-ai="chatgpt"]');
  await expect(page.locator('#aiAway')).toContainText('once more');
  expect(await page.evaluate(() => window.__left)).toEqual([]);
});
test('a browser that cannot share files says so instead of dropping the photo', async ({page}) => {
  await open(page);
  await page.evaluate(() => { navigator.canShare = () => false; }); await page.evaluate(photoCopy, false);
  await page.setInputFiles('#aiFile', photo);
  await page.click('[data-ai="chatgpt"]');
  await expect(page.locator('#aiAway')).toContainText('add the photo there');
  expect(await page.evaluate(() => window.__opened)).toEqual([]);
});

const DAY = '{"source":"photo","confidence":"medium","note":"home portions","items":[' + [['breakfast', 'Test dosa', 300], ['lunch', 'Test rice', 260], ['lunch', 'Test dal', 180], ['dinner', 'Test roti', 220]]
  .map(([meal, name, kcal]) => JSON.stringify({meal, name, grams: 200, kcal, protein: 9, carbs: 40, fat: 5})).join(',') + ']}';
test('a whole day in one reply goes to its meals; a second paste warns', async ({page}) => {
  const repo = await open(page, {standalone: true});
  const paste = async t => { await page.evaluate(x => { window.__clip = x; }, t); await page.click('[data-act="aipaste"]'); };
  await paste(DAY);
  await expect(page.locator('[data-act="aiadd"]')).toContainText('breakfast, lunch, dinner');
  await expect(page.locator('#aiPreview')).not.toContainText('already has');
  await page.click('[data-act="aiadd"]');
  await expect.poll(() => repo.files['food.json'].entries.map(e => [e.meal, e.items.length, e.date])).toEqual([['breakfast', 1, TODAY], ['lunch', 2, TODAY], ['dinner', 1, TODAY]]);
  await page.click('#addBtn');
  await paste(REPLY.replace('"name":"Test dal"', '"meal":"lunch","name":"Test dal"'));
  await expect(page.locator('#aiPreview')).toContainText('already has 440 kcal in lunch');
  await page.click('#mealSeg [data-meal="snack"]');                     // your own choice wins, the preview follows
  await expect(page.locator('[data-act="aiadd"]')).toContainText('Add to snacks');
  await expect(page.locator('#aiPreview')).not.toContainText('already has');
  await page.click('[data-act="aiadd"]');
  await expect.poll(() => repo.files['food.json'].entries.filter(e => e.meal === 'snack').length).toBe(1);
});
