// sync.js: queues, field-level edits, conflict handling, first-sync merge, backups, status. Synthetic data only.
// Run: node scripts/test-sync.mjs
import assert from 'node:assert/strict';
import * as S from '../sync.js';

const mem = () => { const m = new Map(); return {m, get: (k, d) => m.has(k) ? JSON.parse(m.get(k)) : d, set: (k, v) => { m.set(k, JSON.stringify(v)); return true; }}; };

// 1. queue: shared by two tabs through storage, acked by id, legacy ops get ids
{ const st = mem(), tabA = S.makeQueue(st, 'q'), tabB = S.makeQueue(st, 'q');
  const a = tabA.push({k: '2026-12-01', id: 'x', on: true}); tabB.push({k: '2026-12-01', id: 'y', on: true});
  assert.equal(tabA.length, 2, 'tab A sees tab B\'s op');
  tabB.push({k: '2026-12-02', id: 'z', on: true});
  tabA.ack([a.opId]);
  assert.deepEqual(tabB.list().map(o => o.id), ['y', 'z'], 'acking one op keeps ops added meanwhile');
  st.set('old', [{k: '2026-12-01', id: 'x', on: true}]);
  const legacy = S.makeQueue(st, 'old').list(); assert.ok(legacy[0].opId);
  assert.equal(S.makeQueue(st, 'old').list()[0].opId, legacy[0].opId, 'legacy op ids are stable once given');
  const full = {get: st.get, set: () => false}; assert.equal(S.makeQueue(full, 'q').push({a: 1}), null, 'storage refused: push reports it'); }

// 2. log edits: only the changed field travels; app work edit + Trainerize workout both survive (P0-04 sim 1)
{ const before = {work: {type: 'Office', hours: 8}}, after = {work: {type: 'Office', hours: 9}};
  const p = S.dayPatch(before, after);
  assert.deepEqual(Object.keys(p.set), ['work']);
  const remote = {days: {'2026-12-10': {work: {type: 'Office', hours: 8}, workout: [{name: 'Squat', sets: [{reps: 5, kg: 100}]}], session: {source: 'trainerize'}, health: {steps: 9000}}}};
  const c = [], out = S.applyLogOps(remote, [{k: '2026-12-10', ...p, opId: '1'}], c);
  assert.equal(out.days['2026-12-10'].work.hours, 9);
  assert.equal(out.days['2026-12-10'].workout[0].name, 'Squat', 'Trainerize workout kept');
  assert.equal(out.days['2026-12-10'].health.steps, 9000, 'Apple Health kept');
  assert.equal(c.length, 0);
  // sim 2: app workout edit + Apple Health update on the same day
  const w = S.dayPatch({}, {workout: [{name: 'Row', sets: []}]});
  const o2 = S.applyLogOps({days: {'2026-12-10': {health: {steps: 12000, updated: '20:00'}}}}, [{k: '2026-12-10', ...w}], []);
  assert.deepEqual(o2.days['2026-12-10'].health, {steps: 12000, updated: '20:00'});
  // same field changed on both sides: the edit wins, the other version is kept for recovery
  const edit = S.dayPatch({workout: [{name: 'A', sets: []}]}, {workout: [{name: 'A', sets: [{reps: 5, kg: 20}]}]});
  const c3 = [], o3 = S.applyLogOps({days: {'2026-12-10': {workout: [{name: 'Trainerize B', sets: []}]}}}, [{k: '2026-12-10', ...edit, opId: 'e'}], c3);
  assert.equal(o3.days['2026-12-10'].workout[0].name, 'A');
  assert.deepEqual(c3.map(x => [x.field, x.theirs[0].name]), [['workout', 'Trainerize B']]);
  // replaying the same op is idempotent
  const once = S.applyLogOps({days: {}}, [{k: 'd', ...S.dayPatch({}, {work: {hours: 2}})}]);
  assert.deepEqual(S.applyLogOps(structuredClone(once), [{k: 'd', ...S.dayPatch({}, {work: {hours: 2}})}]), once);
  // ops queued by the old app (whole day) still apply, keeping non-app fields
  const legacy = S.applyLogOps({days: {d: {health: {steps: 1}, workout: [1]}}}, [{k: 'd', day: {work: {hours: 1}}}]);
  assert.deepEqual(legacy.days.d, {health: {steps: 1}, work: {hours: 1}});
  // unknown fields survive
  assert.equal(S.applyLogOps({days: {d: {mfp: {items: []}}}, extra: 1}, [{k: 'd', ...S.dayPatch({}, {weight: 80})}]).extra, 1); }

// 3. weight: a typed weight keeps the scale's body composition written meanwhile (sim 4)
{ const remote = {version: 1, entries: [{date: '2026-12-10', kg: 86, bodyFat: 24.1, leanKg: 65.3, source: 'apple-health'}]};
  const out = S.applyWeightOp(structuredClone(remote), {patch: {date: '2026-12-10', kg: 85.8, source: 'app'}});
  assert.deepEqual(out.entries[0], {date: '2026-12-10', kg: 85.8, bodyFat: 24.1, leanKg: 65.3, source: 'app'});
  assert.throws(() => S.applyWeightOp(structuredClone(remote), {patch: {date: '2026-12-10', kg: 5}}), /kg/); }

// 4. food: two entries added at the same time (app + AI agent) stay distinct; replay is a no-op (sim 3)
{ const e = (id, name) => ({id, date: '2026-12-10', time: '13:00', meal: 'lunch', source: 'app', items: [{name, kcal: 300, protein: 10}]});
  let d = S.applyFoodOp({entries: [e('agent-1', 'Rice')]}, {add: e('app-1', 'Dal')});
  d = S.applyFoodOp(d, {add: e('app-1', 'Dal')});
  assert.deepEqual(d.entries.map(x => x.id).sort(), ['agent-1', 'app-1']);
  d = S.applyFoodOp(d, {day: {date: '2026-12-10', note: 'party', tag: null}});
  assert.deepEqual(d.days['2026-12-10'], {note: 'party'}); }

// 5. habits.json: rename on one device + schedule change on another both survive (sim 5); settings merge per routine
{ const base = {id: 'gym', name: 'Gym', days: ['mon', 'wed', 'fri'], part: 'morning'};
  const patch = S.fieldPatch(base, {...base, name: 'Workout'});
  assert.deepEqual(patch, {name: 'Workout'});
  const remote = [{...base, days: ['mon', 'tue', 'wed', 'thu', 'fri']}];
  S.applyPatch(remote, 'gym', patch);
  assert.deepEqual(remote[0], {id: 'gym', name: 'Workout', days: ['mon', 'tue', 'wed', 'thu', 'fri'], part: 'morning'});
  assert.equal(S.applyPatch(remote, 'ghost', {days: ['mon']}), false, 'a partial patch never creates a nameless habit');
  S.applyPatch(remote, 'gym', {part: null}); assert.ok(!('part' in remote[0]), 'null removes a field');
  // same habit edited on two devices, different fields: both kept (sim 7); categories likewise (sim 8)
  S.applyPatch(remote, 'gym', S.fieldPatch(base, {...base, icon: '🏋️'}));
  assert.equal(remote[0].icon, '🏋️'); assert.equal(remote[0].name, 'Workout');
  const s = S.mergeSettings({routines: {morning: {time: '06:00', remind: false}}, tz: 'x'}, {routines: {morning: {time: '06:30'}}});
  assert.deepEqual(s, {routines: {morning: {time: '06:30', remind: false}}, tz: 'x'}); }

// 6. ticks from two devices (sim 6) and restores: set semantics, idempotent
{ const c = S.applySetOps({'2026-12-10': ['a']}, [{k: '2026-12-10', id: 'b', on: true}, {k: '2026-12-10', id: 'b', on: true}]);
  assert.deepEqual(c['2026-12-10'], ['a', 'b']);
  assert.deepEqual(S.applySetOps(c, [{k: '2026-12-10', id: 'a', on: false}, {k: '2026-12-10', id: 'b', on: false}]), {});
  assert.deepEqual(S.applySnoozeOps({}, [{k: 'd', id: 'x', part: 'evening'}, {k: 'd', id: 'x', part: null}]), {}); }

// 7. first sync: local weight, food, workout, cycling and health survive; remote data survives; no duplicates
{ const local = {
    log: {days: {'2026-12-01': {workout: [{name: 'Bench', sets: []}], health: {cyclingKm: 6}}, '2026-12-02': {work: {hours: 4}}}, foods: [{id: 'oats', name: 'Oats'}]},
    food: {entries: [{id: 'f1', date: '2026-12-01', time: '09:00', meal: 'breakfast', items: [{name: 'Oats', kcal: 300}]}], targets: {kcal: 1800}},
    weight: {entries: [{date: '2026-12-01', kg: 86}]}, checks: {'2026-12-01': ['water']}};
  const remote = {
    log: {days: {'2026-12-01': {health: {steps: 8000}}, '2026-11-30': {workout: [{name: 'Row', sets: []}]}}, foods: [{id: 'oats', name: 'Oats'}]},
    food: {entries: [{id: 'r1', date: '2026-11-30', time: '13:00', meal: 'lunch', items: [{name: 'Rice', kcal: 400}]}], targets: {kcal: 1750}},
    weight: {entries: [{date: '2026-11-30', kg: 87}, {date: '2026-12-01', kg: 86, bodyFat: 24}]}, checks: {'2026-12-01': ['gym']}};
  const log = S.reconcileLog(local.log, remote.log);
  assert.deepEqual(log.merged.days['2026-12-01'], {health: {steps: 8000, cyclingKm: 6}, workout: [{name: 'Bench', sets: []}]});
  assert.ok(log.merged.days['2026-12-02'] && log.merged.days['2026-11-30']);
  assert.equal(log.merged.foods.length, 1, 'no duplicate');
  const food = S.reconcileFood(local.food, remote.food);
  assert.deepEqual(food.merged.entries.map(e => e.id), ['r1', 'f1']);
  assert.equal(food.merged.targets.kcal, 1750); assert.deepEqual(food.conflicts.map(c => c.field), ['targets.kcal']);
  const weight = S.reconcileWeight(local.weight, remote.weight);
  assert.deepEqual(weight.merged.entries, [{date: '2026-11-30', kg: 87}, {date: '2026-12-01', kg: 86, bodyFat: 24}]);
  assert.deepEqual(S.reconcileSets(local.checks, remote.checks).merged, {'2026-12-01': ['gym', 'water']});
  // idempotent: reconciling again with the merged result changes nothing
  assert.deepEqual(S.reconcileLog(local.log, log.merged).merged, log.merged);
  assert.deepEqual(S.reconcileFood(local.food, food.merged).merged, food.merged);
  // a file the repo doesn't have yet (null) takes everything local
  assert.equal(S.reconcileWeight(local.weight, null).merged.entries.length, 1); }

// 8. backups: everything round-trips, secrets never leave, old backups convert, damaged ones are refused
{ const state = {
    file: {habits: [{id: 'water', name: 'Water'}], categories: [{id: 'h', name: 'Health'}], settings: {timezone: 'Asia/Kolkata', calendarKey: 'SECRET-KEY-1', calendarUrl: 'https://gist.example/x.ics'}},
    local: {habits: [], categories: [], hidden: [], settings: {}, cdone: {}},
    checks: {'2026-12-01': ['water']}, restores: {'2026-11-30': ['water']}, snoozes: {'2026-12-01': {water: 'evening'}},
    log: {days: {'2026-12-01': {workout: [{name: 'Squat', sets: [{reps: 5, kg: 100}]}], work: {hours: 8}, health: {steps: 9000}, session: {source: 'trainerize'}}}},
    food: {entries: [{id: 'f1', date: '2026-12-01', items: [{name: 'Oats', kcal: 300}]}], meals: [{id: 'm', name: 'Breakfast'}], targets: {kcal: 1750}, cut: {start: '2026-12-01'}},
    weight: {entries: [{date: '2026-12-01', kg: 86, bodyFat: 24}]},
    queues: {ticks: [{opId: 'o1', k: '2026-12-02', id: 'water', on: true}], push: [{endpoint: 'https://push', keys: {auth: 'A', p256dh: 'P'}}]}};
  const b = S.buildBackup(state, {device: 'test'});
  const text = JSON.stringify(b);
  for (const secret of ['SECRET-KEY-1', 'gist.example', '"auth"', 'p256dh']) assert.ok(!text.includes(secret), 'backup leaks ' + secret);
  assert.equal(b.metadata.counts.workouts, 1); assert.equal(b.metadata.counts.pending, 2);
  const r = S.readBackup(JSON.parse(text)); assert.ok(r.ok);
  const fresh = {file: null, local: null, checks: {}, restores: {}, snoozes: {}, log: {}, food: {}, weight: {}};
  const restored = S.restoreBackup(fresh, r.backup, 'merge').state;
  for (const k of ['checks', 'restores', 'snoozes']) assert.deepEqual(restored[k], state[k], k);
  assert.deepEqual(restored.log.days, state.log.days);
  assert.deepEqual(restored.food.entries, state.food.entries); assert.deepEqual(restored.food.meals, state.food.meals);
  assert.deepEqual(restored.weight.entries, state.weight.entries);
  assert.deepEqual(restored.file.habits, state.file.habits);
  // importing twice adds nothing
  const twice = S.restoreBackup(restored, r.backup, 'merge');
  assert.deepEqual(twice.state, restored); assert.equal(twice.conflicts.length, 0);
  // merge keeps the current value on a difference and reports it; replace takes the backup
  const changed = structuredClone(restored); changed.weight.entries[0].kg = 85;
  const m = S.restoreBackup(changed, r.backup, 'merge');
  assert.equal(m.state.weight.entries[0].kg, 85); assert.equal(m.conflicts[0].field, 'kg');
  assert.equal(S.restoreBackup(changed, r.backup, 'replace').state.weight.entries[0].kg, 86);
  // version 1 backups (habits, local edits and ticks only)
  const v1 = S.readBackup({app: 'habit-rings', exported: '2026-11-01T00:00:00Z', file: {habits: [{id: 'a', name: 'A'}]}, local: {habits: []}, checks: {'2026-11-01': ['a']}});
  assert.ok(v1.ok && v1.legacy); assert.equal(v1.counts.ticks, 1);
  // damaged, foreign, partial, future
  assert.equal(S.readBackup({app: 'other'}).ok, false);
  assert.match(S.readBackup({app: 'habit-rings', backupVersion: 2, data: {checks: {'not-a-date': 'x'}}}).error, /damaged/);
  assert.match(S.readBackup({app: 'habit-rings', backupVersion: 2, data: {food: {entries: 'x'}}}).error, /food.entries/);
  assert.match(S.readBackup({app: 'habit-rings', backupVersion: 9, data: {}}).error, /newer/);
  const partial = S.readBackup({app: 'habit-rings', backupVersion: 2, data: {weight: {entries: [{date: '2026-12-05', kg: 80}]}}});
  assert.ok(partial.ok);
  const p2 = S.restoreBackup(restored, partial.backup, 'replace').state;
  assert.equal(p2.weight.entries.length, 1); assert.deepEqual(p2.checks, restored.checks, 'stores missing from a partial backup are kept'); }

// 9. status: "Up to date" only when every store is synced and nothing waits (P1-03)
{ const ok = {state: 'synced', lastOk: 1, pending: 0};
  assert.equal(S.overallStatus({habits: ok, weight: ok}).text, 'Up to date');
  const r = S.overallStatus({habits: ok, weight: {state: 'failed', error: 'GitHub error 503', pending: 1}});
  assert.equal(r.state, 'partial'); assert.match(r.text, /weight didn't sync · 1 change waiting/);
  assert.match(S.overallStatus({weight: {state: 'failed'}, h: ok}, {labels: {weight: 'Weight'}}).text, /^Weight didn't sync/);
  assert.equal(S.overallStatus({habits: {state: 'auth'}, weight: ok}).state, 'auth');
  assert.equal(S.overallStatus({habits: {...ok, pending: 2}}).text, '2 changes waiting to upload');
  assert.equal(S.overallStatus({habits: ok}, {online: false}).state, 'offline');
  assert.equal(S.overallStatus({habits: ok}, {on: false}).state, 'local'); }
// 10. ⟳: Trainerize runs after Habit Rings Sync whether that one works or stops; the panel only believes answers newer than the tap
{ const u = new URL(S.syncShortcutsURL({health: true, trainerize: true}));
  assert.equal(u.searchParams.get('text'), 'force'); assert.match(u.searchParams.get('x-error'), /Trainerize%20Sync/); assert.equal(u.searchParams.get('x-error'), u.searchParams.get('x-success'));
  assert.ok(!S.syncShortcutsURL({health: true}).includes('x-error')); assert.equal(S.syncShortcutsURL({}), null);
  const t = Date.parse('2026-12-23T05:00:00Z'), now = '2026-12-23T05:01:00Z', all = {health: true, food: true, scale: true, trainerize: true};
  const st = {health: {at: now, ok: true}, scale: {at: '2026-12-22T05:00:00Z', ok: true}, food: {at: now, ok: true, kcal: 0}, trainerize: {at: now, ok: false, note: 'Trainerize refused the login'}};
  assert.deepEqual(S.sourceResults(st, t, all).map(r => r.state), ['ok', 'waiting', 'ok', 'failed']);
  assert.match(S.sourceResults(st, t, all)[2].text, /Nothing logged for today/);
  assert.equal(S.sourceResults(st, t, all, {over: true})[1].state, 'missing');
  assert.equal(S.sourceResults({food: {at: now, ok: true, diary: 'signed-out', kcal: 500}}, t, {food: true})[0].state, 'failed');
  assert.equal(S.sourceResults({food: {at: now, ok: true, diary: 'read', items: 5}}, t, {food: true})[0].text, '5 foods today');
  assert.equal(S.sourceResults(null, t, {health: true}).length, 1); }
console.log('sync tests passed');
