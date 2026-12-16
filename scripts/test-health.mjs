// Runs health-sync.js (the Scriptable Apple Health sync) with mocked Scriptable + GitHub and checks what it commits.
import fs from 'node:fs'; import assert from 'node:assert/strict';
const code = fs.readFileSync(new URL('../health-sync.js', import.meta.url), 'utf8');
async function run(param, repo){
  const outMsgs = [], puts = [];
  class Request { constructor(u){ this.url = u; this.method = 'GET'; this.headers = {}; this.response = {}; }
    async loadJSON(){ const path = decodeURIComponent(this.url.split('/contents/')[1].split('?')[0]);
      if (this.method === 'PUT'){ const b = JSON.parse(this.body); repo[path] = JSON.parse(Buffer.from(b.content, 'base64').toString()); puts.push({path, message: b.message}); this.response.statusCode = 200; return {}; }
      if (!(path in repo)){ this.response.statusCode = 404; return {}; }
      this.response.statusCode = 200; return {sha: 's', content: Buffer.from(JSON.stringify(repo[path])).toString('base64')}; } }
  const Data = {fromBase64String: s => ({toRawString: () => Buffer.from(s, 'base64').toString()}), fromString: s => ({toBase64String: () => Buffer.from(s).toString('base64')})};
  const g = {Request, Data, Keychain: {contains: () => true, get: () => 't'}, args: {shortcutParameter: param}, config: {runsInApp: false},
    Script: {setShortcutOutput: m => outMsgs.push(m), complete(){}}, Alert: class {}};
  await new (Object.getPrototypeOf(async function(){}).constructor)(...Object.keys(g), code)(...Object.values(g));
  return {outMsgs, puts};
}
const d = '2026-12-16';
// 1. Health + workout, empty day
let repo = {'log.json': {days: {}}, 'habits.json': {habits: [{id: 'walk', health: {steps: 8000}}]}, 'checks.json': {}};
let r = await run({date: d, steps: '9,120', activeKcal: 512.6, restingKcal: 1795, exerciseMin: 61, restingHR: 63, weight: 86.94,
  workoutName: 'Traditional Strength Training', workoutMin: 58.4, workoutKcal: 301, workouts: 1}, repo);
assert.deepEqual(repo['log.json'].days[d].session, {name: 'Traditional Strength Training', minutes: 58, kcal: 301, source: 'apple-health'});
assert.equal(repo['log.json'].days[d].health.steps, 9120);
assert.deepEqual(repo['weight.json'].entries, [{date: d, kg: 86.9, source: 'apple-health'}]);
assert.deepEqual(repo['checks.json'][d], ['walk']);
console.log('1 ✓', r.outMsgs[0]);
// 2. a Trainerize screenshot session (with sets) is never replaced
repo = {'log.json': {days: {[d]: {workout: [{name: 'Leg Press', sets: [{reps: 10, kg: 60}]}], session: {name: 'Leg Day', minutes: 73, source: 'trainerize'}}}}, 'habits.json': {habits: []}};
await run({date: d, steps: 4000, workoutName: 'Strength', workoutMin: 70}, repo);
assert.equal(repo['log.json'].days[d].session.source, 'trainerize'); assert.equal(repo['log.json'].days[d].workout.length, 1);
console.log('2 ✓ Trainerize session kept');
// 3. no workout today: no session written; JSON-text parameter (how some Shortcuts send it)
repo = {'log.json': {days: {}}, 'habits.json': {habits: []}};
await run(JSON.stringify({date: d, steps: 3000, workoutMin: 0}), repo);
assert.equal(repo['log.json'].days[d].session, undefined);
console.log('3 ✓ no workout → no session');
// 4. Duration handed over in seconds / as h:mm:ss / as text
for (const [v, want] of [[3480, 58], ['1:12:00', 72], ['45 min', 45], ['1.5 hr', 90]]){
  repo = {'log.json': {days: {}}, 'habits.json': {habits: []}};
  await run({date: d, steps: 1000, workoutMin: v}, repo);
  assert.equal(repo['log.json'].days[d].session.minutes, want, String(v));
}
console.log('4 ✓ duration in seconds / h:mm:ss / text');
console.log('health sync tests passed');
