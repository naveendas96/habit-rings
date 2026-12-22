// trainerize-sync.js against a mocked Scriptable, Trainerize and GitHub: what lands in the data repo, and the status note.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const code = fs.readFileSync(new URL('../trainerize-sync.js', import.meta.url), 'utf8');
const Fn = Object.getPrototypeOf(async function(){}).constructor;
const SECRET = 'pw-synthetic', EMAIL = 'someone@example.test';
async function run({files = {}, login = 200, calendar = 200, items = [], keys = {}, offline = false}){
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
      if (u.endsWith('calendar/getList')){ this.response.statusCode = calendar; return {calendar: [{date: '2026-12-21', items}]}; }
      if (u.endsWith('dailyWorkout/get')) return {dailyWorkouts: [{id: 7, name: 'Push Day', duration: 3000, exercises: [{def: {name: 'Bench'}, stats: [{reps: 8, weight: 60}]}]}]};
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
console.log('trainerize-sync tests passed');
