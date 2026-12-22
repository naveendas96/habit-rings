// Sends push reminders that fell due since the last run. Runs every 15 min in GitHub Actions (reminders.yml).
// Env: VAPID_PRIVATE_KEY (secret). Optional: TEST=true sends one test notification; DRY_RUN=true sends nothing and
// prints only counts; NOW=<ms> fakes the clock (tests); VERBOSE=true prints titles (never in this public repo's CI).
// Planning rules: scripts/reminders-lib.mjs. Logs show counts and status codes only: this repo's Actions logs are public.
import fs from 'node:fs';
import { VAPID_PUBLIC_KEY } from '../core.js';
import { planReminders, recordRun } from './reminders-lib.mjs';

const STATE = '.reminder-state/last-run.json';
let unreadable = 0;           // a corrupt file is used as empty for this run but fails it, so it shows up red in Actions
const readJSON = (f, fallback) => { try { return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8') || 'null') ?? fallback : fallback; }
  catch { unreadable++; console.error(`! ${f} is not valid JSON; used as empty for this run`); return fallback; } };
const data = readJSON('habits.json', null);
if (!data) { console.error('habits.json is missing or unreadable: nothing to remind'); process.exit(1); }
const subs = readJSON('push/subscriptions.json', []);
const state = readJSON(STATE, {});
const now = Number(process.env.NOW) || Date.now();
const dry = process.env.DRY_RUN === 'true', test = process.env.TEST === 'true';

const plan = planReminders({data, snoozes: readJSON('snoozes.json', {}), checks: readJSON('checks.json', {}), log: readJSON('log.json', {}),
  food: readJSON('food.json', null), weight: readJSON('weight.json', null), state, now, test});
console.log(`window ${plan.from} → ${plan.to} (${plan.tz}): ${plan.due.length} due, ${plan.late.length} too late to send, ${subs.length} device(s)`);
plan.errors.forEach(e => console.error('! ' + e.replace(/[^\x20-\x7e]/g, '?')));
if (process.env.VERBOSE === 'true') plan.due.forEach(r => console.log(' •', r.title, '—', r.body));

const results = [];
if (!dry && plan.due.length && subs.length) {
  if (!process.env.VAPID_PRIVATE_KEY) { console.error('VAPID_PRIVATE_KEY secret is missing'); process.exit(1); }
  const {default: webpush} = await import('web-push');
  webpush.setVapidDetails('https://naveendas96.github.io/habit-rings/', VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  for (const [i, s] of subs.entries()) for (const r of plan.due) {
    try {
      // 201 = the push service accepted it; that is not proof the phone showed it
      await webpush.sendNotification({endpoint: s.endpoint, keys: s.keys}, JSON.stringify({title: r.title, body: r.body, tag: r.tag}), {TTL: 6 * 3600, urgency: 'high'});
      results.push({id: r.id, device: i, ok: true});
    } catch (e) {
      const code = e.statusCode || 0, expired = code === 404 || code === 410, retry = !expired && (code === 0 || code === 429 || code >= 500);
      results.push({id: r.id, device: i, ok: false, retry, expired, code});
      console.error(`  ✗ device ${i + 1}: ${code || e.code || 'network error'}${expired ? ' (subscription expired: turn reminders on again in the app)' : retry ? ' (will retry next run)' : ''}`);
    }
  }
}
if (!dry && !test) {
  const next = recordRun(plan.state, {due: plan.due, results, now});
  fs.mkdirSync('.reminder-state', {recursive: true});
  fs.writeFileSync(STATE, JSON.stringify(next));
}
const accepted = results.filter(r => r.ok).length, failed = results.filter(r => !r.ok && !r.expired).length;
if (results.length) console.log(`push service accepted ${accepted}, failed ${failed}, expired ${results.filter(r => r.expired).length}`);
// a failed run shows up red in Actions (and GitHub emails you); expired devices alone are not a failure
if (failed || plan.errors.length || unreadable) process.exitCode = 1;
