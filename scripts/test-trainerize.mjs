// trainerize-sync.js against a mocked Scriptable, Trainerize and GitHub: what lands in the data repo, and the status note.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const code = fs.readFileSync(new URL('../trainerize-sync.js', import.meta.url), 'utf8');
const Fn = Object.getPrototypeOf(async function(){}).constructor;
const SECRET = 'pw-synthetic', EMAIL = 'someone@example.test';
async function run({start = null, stats = 200, planned = '2026-12-21', files = {}, login = 200, calendar = 200, items = [], keys = {}, offline = false}){
  const kc = new Map(Object.entries({'habit-rings-token': 'test-token', 'trainerize-email': EMAIL, 'trainerize-password': SECRET, ...keys})), commits = []; let output = '';
  class Request {
    constructor(url){ this.url = url; this.response = {statusCode: 200}; this.headers = {}; }
    async loadJSON(){
      const u = this.url.split('?')[0], body = this.body && JSON.parse(this.body);
      if (u.includes('api.github.com')){
        const path = u.split('/contents/')[1];
        if (this.method === 'PUT'){ files[path] = JSON.parse(Buffer.from(body.content, 'base64').toString()); commits.push([path, body.message]); return {}; }
        if (!files[path]){ this.response.statusCode = 404; return {}; }
        return {sha: 'x', content: Buffer.from(JSON.stringify(files[path])).toString('base64')};
      }
      if (offline) throw new Error('offline');
      if (u.endsWith('user/login')){ this.response.statusCode = login; return login === 200 ? {token: {access_token: 'a'}, userid: 1} : {message: `bad password ${SECRET} for ${EMAIL}`}; }
      if (u.endsWith('calendar/getList')){ this.response.statusCode = calendar; return {calendar: [{date: planned, items}]}; }
      if (u.endsWith('dailyWorkout/get')) return {dailyWorkouts: [{id: 7, name: 'Push Day', startTime: start, duration: 3000, exercises: [{def: {name: 'Bench'}, stats: [{reps: 8, weight: 60}]}]}]};
      if (stats !== 200) this.response.statusCode = stats;
      return {points: [], unit: 'kg'};
    }
  }
  const env = {Request, Keychain: {contains: k => kc.has(k), get: k => kc.get(k), set: (k, v) => kc.set(k, v), remove: k => kc.delete(k)}, config: {runsInApp: false},
    Script: {setShortcutOutput: m => { output = m; }, complete(){}}, Alert: class {}, Data: {fromString: s => ({toBase64String: () => Buffer.from(s).toString('base64')}), fromBase64String: s => ({toRawString: () => Buffer.from(s, 'base64').toString()})}};
  await new Fn(...Object.keys(env), code)(...Object.values(env));
  return {files, commits, output, status: files['status.json']?.trainerize};
}
const tracked = [{id: 7, type: 'workoutRegular', status: 'tracked', title: 'Push Day'}];
let r = await run({items: tracked});
assert.equal(r.files['log.json'].days['2026-12-21'].workout[0].name, 'Bench');
assert.ok(r.status.ok && r.status.lastOk === r.status.at && /2026-12-21/.test(r.status.note));
const at = r.status.lastOk;
r = await run({files: r.files, items: tracked});
assert.deepEqual(r.commits.map(c => c[0]), ['status.json'], 'nothing new: only the status note is written');
r = await run({items: [{...tracked[0], status: 'scheduled'}]});
assert.equal(r.files['log.json'], undefined, 'a workout not marked complete is not copied');
assert.equal(r.status.note, 'no completed workouts');
r = await run({files: {'status.json': {trainerize: {at, ok: true, lastOk: at}, other: {kept: 1}}}, login: 401});
assert.deepEqual([r.status.ok, r.status.note, r.status.lastOk, r.files['status.json'].other.kept], [false, 'Trainerize refused the login', at, 1]);
assert.ok(!JSON.stringify([r.files, r.commits]).includes(SECRET) && !JSON.stringify([r.files, r.commits]).includes(EMAIL), 'the login never reaches the repo');
r = await run({calendar: 500}); assert.equal(r.status.note, 'Trainerize answered HTTP 500');
r = await run({offline: true, keys: {'trainerize-access': 'a', 'trainerize-user': '1'}}); assert.equal(r.status.ok, false);
// done on another day than planned: it goes on the day it was started, and the copy on the planned day is removed
const pad = n => String(n).padStart(2, '0'), ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, ago = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n); return d; };
const PLAN = ymd(ago(5)), DONE = ymd(ago(3)), utc = ago(3).toISOString().slice(0, 19).replace('T', ' ');
const saved = {workout: [{name: 'Bench', sets: [{reps: 8, kg: 60}]}], session: {name: 'Push Day', source: 'trainerize', trainerizeIds: [7]}, health: {steps: 5}};
r = await run({planned: PLAN, start: utc, items: tracked, files: {'log.json': {days: {[PLAN]: structuredClone(saved)}}}});
assert.deepEqual(r.files['log.json'].days[PLAN], {health: {steps: 5}}); assert.deepEqual(r.files['log.json'].days[DONE].session.trainerizeIds, [7]);
r = await run({planned: PLAN, start: utc, items: tracked, files: r.files}); assert.deepEqual(r.commits.map(c => c[0]), ['status.json'], 'a second run changes nothing');
// a workout typed by hand on the real day is kept, and then the planned day keeps its copy
r = await run({planned: PLAN, start: utc, items: tracked, files: {'log.json': {days: {[PLAN]: structuredClone(saved), [DONE]: {workout: [{name: 'Mine', sets: []}]}}}}});
assert.equal(r.files['log.json'].days[DONE].workout[0].name, 'Mine'); assert.equal(r.files['log.json'].days[PLAN].session.trainerizeIds[0], 7);
// a start time that makes no sense: the planned day
r = await run({planned: PLAN, start: '2020-01-01 00:00:00', items: tracked}); assert.ok(r.files['log.json'].days[PLAN].workout);
// cardio: minutes and km; not the empty planned walk, not the Watch's copy of the gym session, not a scheduled one
const c = (title, time, distance, status = 'tracked') => ({id: 1, type: 'cardio', title, status, detail: {time, distance}});
r = await run({planned: PLAN, items: [c('Cycling', 634, 0), c('Walking', 2667, 2.888), c('Walking', null, null), c('Traditional strength training', 3488, 0), c('Walking', 900, 1, 'scheduled')]});
assert.deepEqual(r.files['log.json'].days[PLAN], {cardio: [{name: 'Cycling', minutes: 11}, {name: 'Walking', minutes: 44, km: 2.9}]});
// workouts saved but body stats fail: still a good sync
r = await run({planned: PLAN, items: tracked, stats: 500}); assert.equal(r.status.ok, true);
console.log('trainerize-sync tests passed');
