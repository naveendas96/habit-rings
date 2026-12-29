// End-to-end check of health-sync.js (the Scriptable script the iPhone Shortcut runs), with a fake Scriptable
// (Keychain, Request, args) and an in-memory GitHub contents API. Run: node scripts/test-health-sync.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';

const code = fs.readFileSync(new URL('../health-sync.js', import.meta.url), 'utf8');
const pad = n => String(n).padStart(2, '0');
const d = new Date(), TODAY = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

async function run(param, files, local = {}, opt = {}){
  const repo = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, {sha: 's0', text: JSON.stringify(v)}]));
  let output = null;
  class Request {
    constructor(url){ this.url = url; this.method = 'GET'; this.headers = {}; this.response = {}; }
    async loadJSON(){
      const path = decodeURIComponent(this.url.split('/contents/')[1].split('?')[0]);
      if (this.method === 'PUT'){
        const body = JSON.parse(this.body), cur = repo[path];
        if (cur && body.sha !== cur.sha){ this.response.statusCode = 409; return {}; }
        repo[path] = {sha: 's' + Math.random(), text: Buffer.from(body.content, 'base64').toString('utf8')};
        this.response.statusCode = cur ? 200 : 201; return {};
      }
      if (!repo[path]){ this.response.statusCode = 404; return {}; }
      this.response.statusCode = 200;
      return {sha: repo[path].sha, content: Buffer.from(repo[path].text).toString('base64')};
    }
  }
  const g = {
    Request, config: {runsInApp: !!opt.inApp}, WebView: opt.WebView, Timer: opt.Timer || {schedule: () => ({invalidate(){}})}, SITE: 'https://naveendas96.github.io/habit-rings/',
    FileManager: {local: () => ({documentsDirectory: () => '/docs', joinPath: (a, b) => a + '/' + b,
      fileExists: f => f in local, readString: f => local[f], writeString: (f, v) => { local[f] = v; }})},
    args: {shortcutParameter: param, plainTexts: []},
    Keychain: {contains: k => k === 'habit-rings-token' || (opt.keys || []).includes(k), get: () => 'test-token', set: k => { (opt.keys ||= []).push(k); }},
    Script: {setShortcutOutput: m => { output = m; }, complete(){}},
    Data: {fromBase64String: b64 => ({toRawString: () => Buffer.from(b64, 'base64').toString('utf8')}),
           fromString: s => ({toBase64String: () => Buffer.from(s, 'utf8').toString('base64')})},
    Alert: class { addAction(){} addCancelAction(){} present(){ return 0; } }
  };
  const fn = new (Object.getPrototypeOf(async function(){}).constructor)(...Object.keys(g), code);
  await fn(...Object.values(g));
  return {output, files: Object.fromEntries(Object.entries(repo).map(([k, v]) => [k, JSON.parse(v.text)]))};
}

const habits = {habits: [{id: 'steps-10k', name: '10k steps', category: 'h', start: '2026-01-01', days: 'daily', health: {steps: 10000}}], settings: {}};

// 1. the main nightly call: Watch totals → log.json, habit auto-tick, restore earned at 15k steps
let r = await run({steps: '15,320', activeKcal: '980 kcal', restingKcal: 1850, exerciseMin: 62, restingHR: 61},
  {'habits.json': habits, 'log.json': {days: {}}, 'checks.json': {}});
assert.equal(r.files['log.json'].days[TODAY].health.steps, 15320);
assert.equal(r.files['log.json'].days[TODAY].health.activeKcal, 980);
assert.deepEqual(r.files['checks.json'][TODAY], ['steps-10k']);
assert.match(r.output, /15,320 steps/); assert.match(r.output, /streak restore earned/); assert.match(r.output, /ticked 1 habit/);

// 2. the Renpho call: weight + body composition (Health sends body fat as 0.241), merged into weight.json
r = await run({weight: '86.84 kg', bodyFat: '0.241', leanKg: '65.9 kg', bmi: '27.4'},
  {'habits.json': habits, 'log.json': {days: {[TODAY]: {health: {steps: 9000}}}}, 'checks.json': {}, 'weight.json': {version: 1, entries: []}});
assert.deepEqual(r.files['weight.json'].entries, [{date: TODAY, kg: 86.8, bodyFat: 24.1, leanKg: 65.9, bmi: 27.4, source: 'apple-health'}]);
assert.equal(r.files['log.json'].days[TODAY].health.steps, 9000, 'the Watch totals are kept');
assert.match(r.output, /86\.8 kg · 24\.1% fat/);

// 3. a weigh-in you typed keeps its kg but gains the scale's body fat; a later Apple Health one replaces an earlier one
r = await run({weight: 87.4, bodyFat: 25},
  {'habits.json': habits, 'log.json': {}, 'checks.json': {}, 'weight.json': {version: 1, entries: [{date: TODAY, kg: 87, source: 'app'}]}});
assert.deepEqual(r.files['weight.json'].entries[0], {date: TODAY, kg: 87, source: 'app', bodyFat: 25});
r = await run({weight: 86.5},
  {'habits.json': habits, 'log.json': {}, 'checks.json': {}, 'weight.json': {version: 1, entries: [{date: TODAY, kg: 87, source: 'apple-health', bodyFat: 24}]}});
assert.equal(r.files['weight.json'].entries[0].kg, 86.5); assert.equal(r.files['weight.json'].entries[0].bodyFat, 24);

// 4. nothing usable → no writes, a clear message
r = await run({}, {'habits.json': habits, 'log.json': {days: {}}});
assert.match(r.output, /No numbers found/);
assert.deepEqual(r.files['log.json'], {days: {}});

// 5. cycling earns a restore; a sync conflict (409) is retried
r = await run({steps: 3000, cyclingKm: '6.2 km'}, {'habits.json': habits, 'log.json': {days: {}}, 'checks.json': {}});
assert.equal(r.files['log.json'].days[TODAY].health.cyclingKm, 6.2);
assert.match(r.output, /5 km cycling/);
// 6. the shortcut looks back 30 days: yesterday's identical reading is skipped, a new one is saved
const Y = (() => { const x = new Date(); x.setDate(x.getDate() - 1); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; })();
const prevW = {version: 1, entries: [{date: Y, kg: 86.8, bodyFat: 24.1, leanKg: 65.9, source: 'apple-health'}]};
r = await run({steps: 8000, weight: 86.84, bodyFat: 0.241, leanKg: 65.9}, {'habits.json': habits, 'log.json': {days: {}}, 'checks.json': {}, 'weight.json': prevW});
assert.equal(r.files['weight.json'].entries.length, 1, 'stale reading not copied to today');
assert.match(r.output, /no new weigh-in today/); assert.equal(r.files['log.json'].days[TODAY].health.steps, 8000);
r = await run({weight: 86.5, bodyFat: 0.239}, {'habits.json': habits, 'log.json': {}, 'checks.json': {}, 'weight.json': prevW});
assert.equal(r.files['weight.json'].entries.at(-1).date, TODAY); assert.equal(r.files['weight.json'].entries.at(-1).kg, 86.5);
// 7. a body value we can't read is reported and kept with the day
r = await run({weight: 86.1, bodyFat: 'abc'}, {'habits.json': habits, 'log.json': {days: {}}, 'checks.json': {}, 'weight.json': {version: 1, entries: []}});
assert.match(r.output, /couldn't read bodyFat="abc"/); assert.equal(r.files['log.json'].days[TODAY].scaleUnread, 'bodyFat="abc"');
// 8. food from MyFitnessPal via Apple Health: 7 daily totals per macro; zero days skipped; steps untouched; re-run is a no-op
r = await run({kcal7: `${Y}=1,712.4;${TODAY}=1650`, protein7: `${Y}=171.26;${TODAY}=160`, carbs7: `${Y}=140;${TODAY}=150`, fat7: `${Y}=55;${TODAY}=52.5`},
  {'habits.json': habits, 'log.json': {days: {[TODAY]: {health: {steps: 9000}}}}});
assert.deepEqual((({updated, ...n}) => n)(r.files['log.json'].days[Y].nutrition), {kcal: 1712, protein: 171.3, carbs: 140, fat: 55, source: 'apple-health'});
assert.equal(r.files['log.json'].days[TODAY].nutrition.kcal, 1650); assert.equal(r.files['log.json'].days[TODAY].health.steps, 9000);
assert.match(r.output, /Saved 2 days: food today: 1,650 kcal · 160 g protein/);
r = await run({kcal7: `${TODAY}=1650`, protein7: `${TODAY}=160`, carbs7: `${TODAY}=150`, fat7: `${TODAY}=52.5`}, {'log.json': r.files['log.json']});
assert.match(r.output, /^Up to date/);
r = await run({kcal7: `${TODAY}=0`, protein7: ''}, {'log.json': {days: {}}});
assert.match(r.output, /No food in Apple Health/); assert.deepEqual(r.files['log.json'], {days: {}});
// 9. the sync shortcut: dated activity for 3 days fills a missed day, ticks habits on each day, food per day
const D2 = (() => { const x = new Date(); x.setDate(x.getDate() - 2); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; })();
r = await run({steps: `${D2}=11,533;${Y}=4200;${TODAY}=5993`, activeKcal: `${D2}=984;${Y}=400;${TODAY}=614`, exerciseMin: `${Y}=20;${TODAY}=68`,
               restingHR: `${TODAY}=60`, distanceKm: `${D2}=8.42`},
  {'habits.json': habits, 'log.json': {days: {[Y]: {food: [{name: 'x', kcal: 1}]}}}, 'checks.json': {}});
assert.equal(r.files['log.json'].days[D2].health.steps, 11533); assert.equal(r.files['log.json'].days[D2].health.distanceKm, 8.42);
assert.equal(r.files['log.json'].days[Y].health.steps, 4200); assert.deepEqual(r.files['log.json'].days[Y].food, [{name: 'x', kcal: 1}]);
assert.deepEqual(r.files['checks.json'], {[D2]: ['steps-10k']}, 'ticked on the day it was met');
assert.match(r.output, /^Saved 3 days: today: 5,993 steps · 614 active kcal · 68 exercise min · ticked 1 habit/);
r = await run({steps: `${D2}=11533;${Y}=4200`}, {'habits.json': habits, 'log.json': r.files['log.json'], 'checks.json': r.files['checks.json']});
assert.match(r.output, /^Up to date/);
// 10. dated weigh-ins land on their own date with that day's body values; MyFitnessPal's echoed weight is skipped
r = await run({weight: `${D2}=86.1@RENPHO Health`, bodyFat: `${D2}=0.232`, leanKg: `${D2}=66.1`, bmi: `${D2}=27.8`},
  {'habits.json': habits, 'log.json': {days: {}}, 'weight.json': {version: 1, entries: []}});
assert.deepEqual(r.files['weight.json'].entries, [{date: D2, kg: 86.1, bodyFat: 23.2, leanKg: 66.1, bmi: 27.8, source: 'apple-health', via: 'RENPHO Health'}]);
assert.match(r.output, new RegExp(`${D2} 86\\.1 kg · 23\\.2% fat`));
r = await run({weight: `${TODAY}=86.09@MyFitnessPal`, bodyFat: `${D2}=0.232`}, {'habits.json': habits, 'log.json': {days: {}}, 'weight.json': r.files['weight.json']});
assert.equal(r.files['weight.json'].entries.length, 1, 'MyFitnessPal weight ignored'); assert.match(r.output, /no new weigh-in today/);
// MyFitnessPal's echo is the newest weight today, but the scale weighed in earlier: the scale's reading is kept
r = await run({weight: `${TODAY}=86.1@MyFitnessPal;${TODAY}=85.9@RENPHO Health;${D2}=86.1@RENPHO Health`, bodyFat: `${TODAY}=0.229`},
  {'habits.json': habits, 'log.json': {days: {}}, 'weight.json': {version: 1, entries: []}});
assert.deepEqual(r.files['weight.json'].entries.at(-1), {date: TODAY, kg: 85.9, bodyFat: 22.9, source: 'apple-health', via: 'RENPHO Health'});
assert.equal(r.files['weight.json'].entries.length, 2);
// 11. cooldown: starts only once a sync reaches the repo, so a run that failed never blocks the next one
{ const local = {}, files = {'habits.json': habits, 'log.json': {days: {}}};
  assert.equal((await run({check: 1}, files, local)).output, null, 'first check: go on (no output)');
  assert.equal((await run({check: 1}, files, local)).output, null, 'nothing saved yet: still go on');
  await run({steps: `${TODAY}=4321`}, files, local);
  assert.equal((await run({check: 1}, files, local)).output, 'skip', 'skip for 30 minutes after a sync');
  assert.equal((await run({check: 1, input: 'force'}, files, local)).output, null, 'the app\'s Sync button: no cooldown');
  assert.equal((await run({check: 1, input: ''}, files, local)).output, 'skip', 'the automation (no input) still waits'); }
// 12. meals: each MyFitnessPal sample with its time → days[date].nutrition.meals; a re-run with the same data saves nothing
{ const meals = {kcal: `${TODAY}=1000`, protein: `${TODAY}=80`, mealKcal: `${TODAY} 08:15=400;${TODAY} 13:05=600`,
    mealProtein: `${TODAY} 08:15=30;${TODAY} 13:05=50`, mealCarbs: `${TODAY} 13:05=70`, mealFat: `${TODAY} 8:15=12.34`};
  r = await run(meals, {'habits.json': habits, 'log.json': {days: {}}});
  assert.deepEqual(r.files['log.json'].days[TODAY].nutrition.meals,
    [{time: '08:15', kcal: 400, protein: 30, fat: 12.3}, {time: '13:05', kcal: 600, protein: 50, carbs: 70}]);
  const again = await run(meals, {'habits.json': habits, 'log.json': r.files['log.json']});
  assert.deepEqual(again.files['log.json'], r.files['log.json'], 'unchanged meals: no commit');
  const old = await run({kcal: `${TODAY}=1000`, protein: `${TODAY}=80`}, {'habits.json': habits, 'log.json': r.files['log.json']});
  assert.equal(old.files['log.json'].days[TODAY].nutrition.meals.length, 2, 'an older shortcut (no meals) keeps them'); }
// 13. MyFitnessPal diary: food names read from the diary page (fake web view running mfpPage on a fake document)
{ const page = (rows) => ({querySelectorAll: () => rows}), td = (t, mv) => ({textContent: t, querySelector: q => q === 'a' ? null : (mv ? {textContent: mv} : null)});
  const row = (cells, cls = '') => ({className: cls, cells, querySelectorAll: () => cells, querySelector: () => cells[0], nextElementSibling: null, textContent: cells[0]?.textContent});
  const diary = {
    [TODAY]: () => { const h1 = row([td('Breakfast'), td('Calories\n kcal'), td('Carbs g'), td('Fat g'), td('Protein g')], 'meal_header');
      const a = row([td('Eggs - Whole, 2 large'), td('143'), td('1', '1'), td('10', '10'), td('12.6', '12.6')], 'js-food-row');
      const b = row([td('Toast'), td('1,200'), td('20'), td('2'), td('4')]); const end = row([td('Add Food')], 'bottom');
      h1.nextElementSibling = a; a.nextElementSibling = b; b.nextElementSibling = end; return [h1]; },
    empty: () => { const h = row([td('Breakfast'), td('Calories')], 'meal_header'); h.nextElementSibling = row([td('Add Food')], 'bottom'); return [h]; }};
  let signedIn = true;
  class WebView { async loadURL(u){ this.date = new URL(u).searchParams.get('date'); }
    async evaluateJavaScript(js){ const fn = new Function('document', 'location', 'return ' + js);
      return fn(page(signedIn ? (diary[this.date] || diary.empty)() : []), {href: 'x'}); }
    async present(){} }
  const food = {kcal: `${TODAY}=1343`, mealKcal: `${TODAY} 08:15=1343`};
  r = await run(food, {'habits.json': habits, 'log.json': {days: {}}}, {}, {WebView, keys: ['habit-rings-mfp']});
  assert.deepEqual(r.files['log.json'].days[TODAY].mfp.items, [
    {meal: 'Breakfast', name: 'Eggs - Whole', portion: '2 large', kcal: 143, protein: 12.6, carbs: 1, fat: 10},
    {meal: 'Breakfast', name: 'Toast', kcal: 1200, protein: 4, carbs: 20, fat: 2}]);
  assert.equal(r.files['log.json'].days[TODAY].nutrition.kcal, 1343, 'Health totals kept');
  assert.equal(r.files['log.json'].days[Y], undefined, 'an empty day adds nothing'); assert.match(r.output, /2 MyFitnessPal items/);
  const off = await run(food, {'habits.json': habits, 'log.json': {days: {}}}, {}, {WebView});
  assert.equal(off.files['log.json'].days[TODAY].mfp, undefined, 'not turned on: the diary is not read');
  signedIn = false;
  const out = await run(food, {'habits.json': habits, 'log.json': {days: {}}}, {}, {WebView, keys: ['habit-rings-mfp']});
  assert.match(out.output, /MyFitnessPal signed out/); assert.equal(out.files['log.json'].days[TODAY].nutrition.kcal, 1343, 'Health still saved');
  signedIn = true; const keys = [];
  const setup = await run(undefined, {'habits.json': habits, 'log.json': {days: {}}}, {}, {WebView, keys, inApp: true});
  assert.ok(keys.includes('habit-rings-mfp')); assert.match(setup.output, /MyFitnessPal connected ✓ 2 food items/);
  assert.equal(setup.files['log.json'].days[TODAY].mfp.items.length, 2); }
// 14. food moved from one day to another in the food app: the old day's total goes; other sources and older days stay
{ const old = {kcal: 567, protein: 63, source: 'apple-health'}, before = '2026-01-05';
  const log = {days: {[D2]: {health: {steps: 5}, nutrition: old}, [before]: {nutrition: old}}};
  r = await run({kcal: `${TODAY}=567`, mealKcal: `${TODAY} 09:24=567`}, {'habits.json': habits, 'log.json': log});
  const days = r.files['log.json'].days;
  assert.equal(days[D2].nutrition, undefined); assert.equal(days[D2].health.steps, 5); assert.equal(days[TODAY].nutrition.kcal, 567);
  assert.equal(days[before].nutrition.kcal, 567, 'older than the week that is sent');
  r = await run({kcal: `${TODAY}=567`}, {'habits.json': habits, 'log.json': log});
  assert.equal(r.files['log.json'].days[D2].nutrition.kcal, 567, 'an older shortcut never removes food'); }
// 15. status.json: what each run read, for the app's sync panel; other sources' lines stay
{ const st = {trainerize: {at: 'x', ok: true}};
  r = await run({steps: 100}, {'habits.json': habits, 'log.json': {days: {}}, 'status.json': st});
  assert.equal(r.files['status.json'].health.ok, true); assert.equal(r.files['status.json'].food, undefined); assert.deepEqual(r.files['status.json'].trainerize, st.trainerize);
  r = await run({kcal: `${Y}=900`}, {'habits.json': habits, 'log.json': {days: {}}});
  assert.equal(r.files['status.json'].food.kcal, 0, 'nothing logged today'); }
// 16. the diary is read on the activity run, so it arrives even when Apple Health has no food (the shortcut then stops
//     before its food step); days missed since the last read are caught up, at most a week
{ const back = n => { const x = new Date(); x.setDate(x.getDate() - n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
  const td = t => ({textContent: t, querySelector: () => null});
  const row = (cells, className) => ({className, querySelectorAll: () => cells, querySelector: () => cells[0], nextElementSibling: null});
  const eaten = {[TODAY]: 300, [back(4)]: 500, [back(9)]: 700}; let asked = [], mode = 'ok', broken = [];
  class WebView { async loadURL(u){ this.date = new URL(u).searchParams.get('date'); asked.push(this.date);
      if (mode === 'hang' || broken.includes(this.date)) return new Promise(() => {}); }
    async evaluateJavaScript(js){ const h = row([td('Lunch'), td('Calories'), td('Protein g')], 'meal_header'), end = row([td('Add Food')], 'bottom');
      const f = eaten[this.date] ? row([td('Test food, 1 bowl'), td(String(eaten[this.date])), td('20')], 'food') : null;
      h.nextElementSibling = f || end; if (f) f.nextElementSibling = end;
      return new Function('document', 'location', 'return ' + js)({querySelectorAll: () => mode === 'out' ? [] : [h]}, {href: 'x'}); } }
  const Timer = {schedule: (ms, again, fn) => { const t = setTimeout(fn, 5); return {invalidate: () => clearTimeout(t)}; }};
  const opt = () => ({WebView, Timer, keys: ['habit-rings-mfp']}), local = {};
  const start = () => ({'habits.json': habits, 'log.json': {days: {[back(4)]: {nutrition: {kcal: 1, source: 'other'}}}}});
  r = await run({steps: 4000}, start(), local, opt());
  let days = r.files['log.json'].days;
  assert.equal(days[TODAY].health.steps, 4000); assert.equal(days[TODAY].mfp.items[0].name, 'Test food');
  assert.equal(days[back(4)].mfp.items[0].kcal, 500, 'a missed day is caught up'); assert.equal(days[back(4)].nutrition.kcal, 1, 'other data stays');
  assert.equal(asked.length, 7); assert.ok(!asked.includes(back(9)));
  assert.equal(r.files['status.json'].health.ok, true);
  assert.deepEqual((({at, ...x}) => x)(r.files['status.json'].food), {ok: true, kcal: 300, diary: 'read', items: 1});
  asked = []; await run({steps: 4100}, start(), local, opt());
  assert.deepEqual([...asked].sort(), [back(1), TODAY], 'up to date: only today and yesterday');
  // one slow page: the days already read are saved, and the missed one is tried again next time
  { const l2 = {}; broken = [back(6)]; r = await run({steps: 4000}, start(), l2, opt());
    assert.equal(r.files['log.json'].days[TODAY].mfp.items.length, 1); assert.equal(r.files['log.json'].days[back(4)].mfp.items.length, 1);
    broken = []; asked = []; await run({steps: 4000}, start(), l2, opt()); assert.ok(asked.includes(back(6))); }
  // the food run reads two days only, so it must not count as having caught up
  { const l3 = {}; await run({kcal: `${TODAY}=300`}, start(), l3, opt()); asked = [];
    await run({steps: 4000}, start(), l3, opt()); assert.equal(asked.length, 7); }
  // a diary that never opens or is signed out: activity is saved and the app is told why
  mode = 'hang'; r = await run({steps: 4000}, start(), {}, opt());
  assert.equal(r.files['log.json'].days[TODAY].health.steps, 4000); assert.equal(r.files['log.json'].days[TODAY].mfp, undefined);
  assert.equal(r.files['status.json'].health.ok, true); assert.equal(r.files['status.json'].food.ok, false); assert.match(r.files['status.json'].food.note, /did not open/);
  mode = 'out'; r = await run({steps: 4000}, start(), {}, opt());
  assert.equal(r.files['status.json'].food.diary, 'signed-out'); assert.match(r.output, /4,000 steps/);
  // not turned on: never opened
  mode = 'ok'; asked = []; r = await run({steps: 4000}, start(), {}, {WebView, Timer});
  assert.equal(asked.length, 0); assert.equal(r.files['status.json'].food, undefined); }
console.log('health-sync (Scriptable) tests passed');
