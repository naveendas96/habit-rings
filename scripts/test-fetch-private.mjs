// fetch-private.sh: a missing file becomes an empty default, any other failure fails the fetch and writes nothing.
// A fake `gh` on PATH serves synthetic files. Run: node scripts/test-fetch-private.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, existsSync, readFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const script = resolve('scripts/fetch-private.sh');
function run(files, fail = {}){
  const dir = mkdtempSync(join(tmpdir(), 'fetch-')), bin = join(dir, 'bin'), work = join(dir, 'work'), src = join(dir, 'src');
  mkdirSync(bin); mkdirSync(work); mkdirSync(join(src, 'push'), {recursive: true});
  for (const [p, v] of Object.entries(files)) writeFileSync(join(src, p), typeof v === 'string' ? v : JSON.stringify(v));
  writeFileSync(join(dir, 'fail.json'), JSON.stringify(fail));
  // gh api repos/<repo>/contents/<path> …
  writeFileSync(join(bin, 'gh'), `#!/usr/bin/env node
const fs = require('fs'), path = require('path');
const p = process.argv[3].replace(/^repos\\/[^/]+\\/[^/]+\\/contents\\//, '');
const fail = JSON.parse(fs.readFileSync(${JSON.stringify(join(dir, 'fail.json'))}, 'utf8'));
if (fail[p]) { process.stderr.write('gh: Server Error (HTTP ' + fail[p] + ')\\n'); process.exit(1); }
const f = path.join(${JSON.stringify(src)}, p);
if (!fs.existsSync(f)) { process.stderr.write('gh: Not Found (HTTP 404)\\n'); process.exit(1); }
process.stdout.write(fs.readFileSync(f));
`);
  chmodSync(join(bin, 'gh'), 0o755);
  const r = spawnSync('bash', [script], {cwd: work, encoding: 'utf8', env: {...process.env, PATH: bin + ':' + process.env.PATH, GH_TOKEN: 'test', GITHUB_REPOSITORY: 'tester/habit-rings'}});
  const read = p => existsSync(join(work, p)) ? JSON.parse(readFileSync(join(work, p), 'utf8')) : undefined;
  return {code: r.status, out: r.stdout + r.stderr, read};
}
const habits = {settings: {}, categories: [], habits: [{id: 'a', name: 'A'}]};

// all present
{ const r = run({'habits.json': habits, 'checks.json': {'2026-12-01': ['a']}, 'weight.json': {entries: [{date: '2026-12-01', kg: 80}]}});
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.read('checks.json'), {'2026-12-01': ['a']});
  assert.deepEqual(r.read('food.json'), {}, 'missing (404) → empty default');
  assert.deepEqual(r.read('push/subscriptions.json'), []); }
// a 503 on checks.json: fails, and writes nothing (not an empty checks.json that would make reminders nag)
{ const r = run({'habits.json': habits, 'checks.json': {'2026-12-01': ['a']}}, {'checks.json': 503});
  assert.equal(r.code, 1); assert.match(r.out, /could not read checks\.json.*HTTP 503/);
  assert.equal(r.read('checks.json'), undefined); assert.equal(r.read('habits.json'), undefined); }
// 401 / 403 / rate limit likewise
for (const status of [401, 403, 429]) assert.equal(run({'habits.json': habits}, {'log.json': status}).code, 1, 'HTTP ' + status);
// habits.json missing is an error (no default)
assert.equal(run({}).code, 1);
// invalid JSON fails
{ const r = run({'habits.json': habits, 'food.json': '{not json'}); assert.equal(r.code, 1); assert.match(r.out, /food\.json .* not valid JSON/); }
// no token → 3
{ const r = spawnSync('bash', [script], {encoding: 'utf8', env: {...process.env, GH_TOKEN: '', GITHUB_REPOSITORY: 'x/y'}}); assert.equal(r.status, 3); }
console.log('fetch-private tests passed');
