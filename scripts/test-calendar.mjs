// Calendar privacy and output: the secret key never reaches a log, the feed never enters the public site folder.
// Run: node scripts/test-calendar.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildICS } from './build-ics.mjs';

const KEY = 'synthetic-Key-7f3a9c1e5b2d8f4a6c0e';       // a fake key: never a real one in tests
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-cal-'));
const sample = JSON.parse(fs.readFileSync('habits.sample.json', 'utf8'));
fs.writeFileSync(path.join(tmp, 'habits.json'), JSON.stringify({...sample, settings: {...sample.settings, calendarKey: KEY}}));

// 1. the CLI prints a count, never the output path (which holds the key)
const out = path.join(tmp, 'cal', KEY + '.ics');
const r = spawnSync(process.execPath, ['scripts/build-ics.mjs', path.join(tmp, 'habits.json'), out], {encoding: 'utf8'});
assert.equal(r.status, 0, r.stderr);
assert.ok(!(r.stdout + r.stderr).includes(KEY), 'the calendar key must not appear in the build log');
assert.match(r.stdout, /^calendar: \d+ recurring events written\n$/);
assert.ok(fs.readFileSync(out, 'utf8').startsWith('BEGIN:VCALENDAR'));
// a bad output path is refused without echoing it
const bad = spawnSync(process.execPath, ['scripts/build-ics.mjs', path.join(tmp, 'habits.json'), `../${KEY}.txt`], {encoding: 'utf8'});
assert.notEqual(bad.status, 0); assert.ok(!(bad.stdout + bad.stderr).includes(KEY));

// 2. recurrence output is unchanged by the module refactor: same events for the sample habits
const {text, count} = buildICS(sample, '2026-12-16');
assert.equal(count, (text.match(/BEGIN:VEVENT/g) || []).length);
assert.ok(count >= 10);
assert.match(text, /RRULE:FREQ=WEEKLY;BYDAY=/);
assert.ok(text.split('\r\n').every(l => Buffer.byteLength(l) <= 75), 'RFC 5545 line folding');

// 3. the gist publisher: no key, no gist id, no URL in its log, even when GitHub fails
const GIST = 'abcdef0123456789abcdef0123456789';
const fake = status => `data:text/javascript,globalThis.fetch=async(u,o)=>{globalThis.__u=u;return {ok:${status < 300},status:${status}}}`;
for (const status of [200, 500]) {
  const p = spawnSync(process.execPath, ['--import', fake(status), 'scripts/publish-calendar.mjs', path.join(tmp, 'habits.json')],
    {encoding: 'utf8', env: {...process.env, GIST_TOKEN: 'synthetic-token', CALENDAR_GIST_ID: GIST}});
  const log = p.stdout + p.stderr;
  assert.equal(p.status, status < 300 ? 0 : 1, log);
  for (const secret of [KEY, GIST, 'synthetic-token']) assert.ok(!log.includes(secret), `publisher log leaks ${secret.slice(0, 6)}…`);
}

// 4. the public deploy: key masked before the build, the feed only in the legacy step, which can be switched off,
//    and no private file copied into the site folder
const wf = fs.readFileSync('.github/workflows/deploy.yml', 'utf8');
const step = wf.slice(wf.indexOf('Build calendar feed'));
assert.ok(step.indexOf('::add-mask::$key') < step.indexOf('build-ics.mjs'), 'mask the key before building');
assert.match(wf, /vars\.CALENDAR_DELIVERY != 'private'/);
const cp = wf.split('\n').find(l => l.includes('cp index.html'));
for (const f of ['habits.json', 'checks.json', 'log.json', 'food.json', 'weight.json', 'restores.json', 'snoozes.json', 'push'])
  assert.ok(!new RegExp(`(^|\\s)${f.replace('.', '\\.')}(\\s|$)`).test(cp.replace(/habits\.sample\.json/, '')), `${f} must not be copied into _site`);
fs.rmSync(tmp, {recursive: true});
console.log('calendar privacy tests passed');
