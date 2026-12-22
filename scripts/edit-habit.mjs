#!/usr/bin/env node
// Change a habit in habits.json the way the app does: when a schedule field changes (days, interval, goal, cycle,
// category, food, bonus, start/end…), the old rules are kept in h.history for the days before the change, so past
// streaks, rings, stats and food stay as they were. AI agents: use this instead of editing those fields by hand.
//
//   node scripts/edit-habit.mjs data/habits.json <habit-id> '{"days": ["tue", "thu"]}' [--from YYYY-MM-DD] [--dry-run]
//
// The JSON is merged into the habit (null removes a field). --from = first day the change applies (default: today in
// settings.timezone). Writes the file in place (2-space JSON, trailing newline) unless --dry-run.
import { readFileSync, writeFileSync } from 'node:fs';
import { withHistory, kind, VERSIONED } from '../core.js';

const args = process.argv.slice(2);
const flag = name => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const dry = args.includes('--dry-run'); if (dry) args.splice(args.indexOf('--dry-run'), 1);
const from = flag('--from');
const [file, id, json] = args;
const die = msg => { console.error('edit-habit: ' + msg); process.exit(1); };
if (!file || !id || !json) die("usage: edit-habit.mjs <habits.json> <habit-id> '<json patch>' [--from YYYY-MM-DD] [--dry-run]");
if (from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) die('--from must be YYYY-MM-DD');

let data, patch;
try { data = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { die(`can't read ${file}: ${e.message}`); }
try { patch = JSON.parse(json); } catch { die('the patch is not valid JSON'); }
if (!patch || typeof patch !== 'object' || Array.isArray(patch)) die('the patch must be a JSON object');
if ('id' in patch || 'history' in patch) die('id and history are managed by this script');
const i = (data.habits || []).findIndex(h => h.id === id);
if (i < 0) die(`no habit with id "${id}"`);

const tz = data.settings?.timezone || 'UTC';
const today = new Intl.DateTimeFormat('en-CA', {timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
const old = data.habits[i], next = {...old, ...patch};
for (const [k, v] of Object.entries(next)) if (v == null) delete next[k];
if (!next.name) die('a habit needs a name');
kind(next);                                           // throws on nonsense shapes
const out = withHistory(old, next, from || today);
data.habits[i] = out;
const changed = VERSIONED.filter(f => JSON.stringify(old[f] ?? null) !== JSON.stringify(out[f] ?? null));
console.log(`${id}: ${Object.keys(patch).join(', ')} changed` + (changed.length ? `; rules before ${from || today} kept in history (${out.history.length} version${out.history.length > 1 ? 's' : ''})` : ''));
if (dry) console.log(JSON.stringify(out, null, 2));
else writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
