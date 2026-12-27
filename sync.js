// Habit Rings sync and recovery logic: pure functions shared by the app (index.html) and the Node tests
// (scripts/test-sync.mjs). No DOM, no network. docs/SYNC_ARCHITECTURE.md explains the rules.
import { normFood, normWeight, addFoodEntry, setWeightEntry, checkWeightEntry } from './food.js';

export const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const isObj = x => x && typeof x === 'object' && !Array.isArray(x);
const clone = x => x == null ? x : JSON.parse(JSON.stringify(x));
export const newId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);

/* ---------- pending-change queue ----------
   Every change is queued (also while sync is off) and only removed once GitHub accepted it (ack by opId).
   The queue is read from storage on every call, so two tabs share one queue instead of overwriting each other.
   storage = {get(key, fallback), set(key, value) → false when the browser refused to save} */
export function makeQueue(storage, key){
  const read = () => {
    const raw = storage.get(key, []);
    const list = Array.isArray(raw) ? raw : [];
    if (list.some(o => !o.opId)) { list.forEach(o => { o.opId ??= newId(); }); storage.set(key, list); }   // legacy ops
    return list;
  };
  return {
    key,
    list: read,
    get length(){ return read().length; },
    push(op){ const list = read(); const o = {...op, opId: op.opId || newId()}; list.push(o); return storage.set(key, list) ? o : null; },
    ack(ids){ const s = new Set(ids); return storage.set(key, read().filter(o => !s.has(o.opId))); },
    clear(){ return storage.set(key, []); }
  };
}

/* ---------- log.json: field-level day edits ----------
   The app owns these fields of a day; everything else (health from Apple Health, session from Trainerize, mfp…)
   is never touched by an app edit. An edit is sent as {k, set: {field: value|null}, base: {field: value before}}. */
export const APP_FIELDS = ['food', 'workout', 'work', 'weight'];
const emptyField = v => v == null || v === '' || (Array.isArray(v) && !v.length) || (isObj(v) && !Object.values(v).some(x => x !== '' && x != null));
export function dayPatch(before = {}, after = {}){
  const set = {}, base = {};
  for (const f of APP_FIELDS) {
    const b = emptyField(before[f]) ? null : before[f], a = emptyField(after[f]) ? null : after[f];
    if (!same(a, b)) { set[f] = clone(a); base[f] = clone(b); }
  }
  return Object.keys(set).length ? {set, base} : null;
}
export const normLog = d => {
  d = isObj(d) ? d : {};
  if (!isObj(d.goals)) d.goals = {};
  if (!Array.isArray(d.foods)) d.foods = [];
  if (!isObj(d.days)) d.days = {};
  for (const [k, v] of Object.entries(d.days)) if (!isObj(v)) delete d.days[k];
  return d;
};
const upsertById = (arr, obj) => { const i = arr.findIndex(x => x.id === obj.id); i >= 0 ? arr[i] = obj : arr.push(obj); };
// apply queued ops to a log.json. conflicts (optional array) gets {file, date, field, theirs, mine, opId} when a field
// changed elsewhere since the edit started from it: the edit wins, the other version is kept for recovery.
export function applyLogOps(d, ops, conflicts){
  d = normLog(d);
  for (const o of ops) {
    let set = o.set, base = o.base;
    if (!set && 'day' in o) {                // queued by an older app version: the whole set of app fields
      set = Object.fromEntries(APP_FIELDS.map(f => [f, emptyField(o.day?.[f]) ? null : o.day[f]])); base = null;
    }
    if (set) {
      const day = d.days[o.k] = d.days[o.k] || {};
      for (const [f, v] of Object.entries(set)) {
        if (!APP_FIELDS.includes(f)) continue;
        const cur = day[f] ?? null;
        if (conflicts && base && f in base && !same(cur, base[f]) && !same(cur, v) && cur != null)
          conflicts.push({file: 'log.json', date: o.k, field: f, theirs: clone(cur), mine: clone(v), opId: o.opId});
        if (v == null) delete day[f]; else day[f] = clone(v);
      }
      if (!Object.keys(day).length) delete d.days[o.k];
    }
    if ('session' in o) {                    // workout session details (Trainerize import); null removes
      const day = d.days[o.k] ||= {};
      if (o.session) day.session = o.session; else delete day.session;
      if (!Object.keys(day).length) delete d.days[o.k];
    }
    if (o.health) {                          // numbers typed in the app (e.g. a ride), merged key by key
      const day = d.days[o.k] ||= {};
      day.health = {...(day.health || {}), ...o.health};
      for (const [f, v] of Object.entries(day.health)) if (v == null) delete day.health[f];
      if (!Object.keys(day.health).length) delete day.health;
      if (!Object.keys(day).length) delete d.days[o.k];
    }
    if (o.food) upsertById(d.foods, o.food);
    if (o.foodDel) d.foods = d.foods.filter(f => f.id !== o.foodDel);
    if (o.goals) d.goals = {...d.goals, ...o.goals};
  }
  return d;
}

/* ---------- food.json / weight.json ops ---------- */
export function applyFoodOp(d, op){
  d = normFood(d);
  if (op.add) addFoodEntry(d, op.add);
  if (op.del) d.entries = d.entries.filter(e => e.id !== op.del);
  if (op.targets) { for (const [k, v] of Object.entries(op.targets)) v == null ? delete d.targets[k] : d.targets[k] = v; }
  if ('cut' in op) { if (op.cut) d.cut = op.cut; else delete d.cut; }
  if ('currency' in op) { if (op.currency) d.currency = op.currency; else delete d.currency; }
  if (op.day) { const {date, ...v} = op.day, x = {...(d.days[date] || {})};
    for (const [k, val] of Object.entries(v)) if (val == null || val === '') delete x[k]; else x[k] = val;
    if (Object.keys(x).length) d.days[date] = x; else delete d.days[date]; }
  if (op.meal) upsertById(d.meals, op.meal);
  if (op.mealDel) d.meals = d.meals.filter(m => m.id !== op.mealDel);
  return d;
}
// weight: {patch: {date, kg, …}} changes only the given fields of that date's entry, so body fat and lean mass from
// the scale stay; {set} (older queues) replaces the entry; {del: date} removes it
export function applyWeightOp(d, op){
  d = normWeight(d);
  if (op.set) setWeightEntry(d, op.set);
  if (op.patch) {
    const old = d.entries.find(e => e.date === op.patch.date) || {};
    const next = {...old, ...op.patch};
    for (const [k, v] of Object.entries(next)) if (v == null) delete next[k];
    setWeightEntry(d, next);
  }
  if (op.del) d.entries = d.entries.filter(e => e.date !== op.del);
  return d;
}
export { checkWeightEntry };

/* ---------- small maps: checks, restores, snoozes ---------- */
// {k, id, on} ticks and restores: a set per date
export function applySetOps(c, ops){
  c = isObj(c) ? c : {};
  for (const o of ops) {
    const s = new Set(c[o.k] || []); o.on ? s.add(o.id) : s.delete(o.id);
    if (s.size) c[o.k] = [...s]; else delete c[o.k];
  }
  return c;
}
// {k, id, part} snoozes: part null removes
export function applySnoozeOps(c, ops){
  c = isObj(c) ? c : {};
  for (const o of ops) {
    if (o.part) (c[o.k] ??= {})[o.id] = o.part;
    else if (c[o.k]) { delete c[o.k][o.id]; if (!Object.keys(c[o.k]).length) delete c[o.k]; }
  }
  return c;
}

/* ---------- habits.json: field-level habit and category edits ---------- */
// fields of `next` that differ from `base` (null = remove the field)
export function fieldPatch(base, next){
  const p = {};
  for (const k of new Set([...Object.keys(base || {}), ...Object.keys(next || {})]))
    if (k !== 'id' && !same(base?.[k], next?.[k])) p[k] = clone(next?.[k] ?? null);
  return p;
}
// apply a patch to the item with this id in list; a new item needs a full object (name) or it is skipped (→ false)
export function applyPatch(list, id, patch, full){
  const x = list.find(y => y.id === id);
  if (!x) {
    const obj = {...(full || {}), ...patch, id};
    for (const [k, v] of Object.entries(obj)) if (v == null) delete obj[k];
    if (!obj.name) return false;
    list.push(obj); return true;
  }
  for (const [k, v] of Object.entries(patch)) if (v == null) delete x[k]; else x[k] = clone(v);
  return true;
}
// settings patch: routines merge one routine at a time, so changing one routine's time keeps another device's
// change to its reminder switch
export function mergeSettings(base = {}, patch = {}){
  const out = {...base, ...patch};
  if (patch.routines || base.routines) {
    out.routines = {...(base.routines || {})};
    for (const [id, r] of Object.entries(patch.routines || {})) out.routines[id] = {...(base.routines?.[id] || {}), ...r};
  }
  if (patch.holidays && base.holidays) out.holidays = {...base.holidays, ...patch.holidays};      // one day at a time, too
  for (const [k, v] of Object.entries(out)) if (v == null) delete out[k];
  return out;
}

/* ---------- first sync: merge what this device has with what the repo has ----------
   Records are matched by their id (food entries, meals, log foods), date (weigh-ins, log days) or key. Local-only
   records are added, remote-only ones kept, identical ones untouched. When both sides have a different value for
   the same record or field, the repo's value stays and the local one goes to the conflict list (nothing is lost).
   A file that could not be read is never treated as empty: the caller only reconciles files it actually read. */
const conflict = (out, file, key, theirs, mine) => out.push({file, date: key.date ?? null, field: key.field ?? null, id: key.id ?? null, theirs: clone(theirs), mine: clone(mine)});

export function reconcileLog(local, remote){
  const L = normLog(clone(local)), R = normLog(clone(remote)), conflicts = [];
  let added = 0;
  for (const [date, ld] of Object.entries(L.days)) {
    const rd = R.days[date] ||= {};
    for (const [f, v] of Object.entries(ld)) {
      if (f === 'health' && isObj(v)) {         // numbers merge one by one
        rd.health ||= {};
        for (const [h, x] of Object.entries(v)) {
          if (rd.health[h] == null) { rd.health[h] = x; added++; }
          else if (!same(rd.health[h], x)) conflict(conflicts, 'log.json', {date, field: 'health.' + h}, rd.health[h], x);
        }
        continue;
      }
      if (rd[f] == null || emptyField(rd[f])) { if (!emptyField(v)) { rd[f] = v; added++; } }
      else if (!same(rd[f], v)) conflict(conflicts, 'log.json', {date, field: f}, rd[f], v);
    }
    if (!Object.keys(rd).length) delete R.days[date];
  }
  for (const f of L.foods) { const r = R.foods.find(x => x.id === f.id); if (!r) { R.foods.push(f); added++; } else if (!same(r, f)) conflict(conflicts, 'log.json', {id: f.id, field: 'foods'}, r, f); }
  for (const [k, v] of Object.entries(L.goals)) if (R.goals[k] == null) { R.goals[k] = v; added++; }
  for (const k of Object.keys(L)) if (!(k in R)) R[k] = L[k];          // unknown top-level fields survive
  return {merged: R, conflicts, added};
}
export function reconcileFood(local, remote){
  const L = normFood(clone(local)), R = normFood(clone(remote)), conflicts = [];
  let added = 0;
  for (const e of L.entries) { const r = R.entries.find(x => x.id === e.id); if (!r) { R.entries.push(e); added++; } else if (!same(r, e)) conflict(conflicts, 'food.json', {id: e.id, date: e.date, field: 'entry'}, r, e); }
  R.entries.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  for (const m of L.meals) { const r = R.meals.find(x => x.id === m.id); if (!r) { R.meals.push(m); added++; } else if (!same(r, m)) conflict(conflicts, 'food.json', {id: m.id, field: 'meal'}, r, m); }
  for (const [k, v] of Object.entries(L.targets)) { if (R.targets[k] == null) { R.targets[k] = v; added++; } else if (!same(R.targets[k], v)) conflict(conflicts, 'food.json', {field: 'targets.' + k}, R.targets[k], v); }
  for (const [date, v] of Object.entries(L.days)) for (const [k, x] of Object.entries(v)) {
    const r = (R.days[date] ||= {});
    if (r[k] == null) { r[k] = x; added++; } else if (!same(r[k], x)) conflict(conflicts, 'food.json', {date, field: 'days.' + k}, r[k], x);
  }
  for (const k of ['cut', 'currency']) if (L[k] != null) { if (R[k] == null) { R[k] = L[k]; added++; } else if (!same(R[k], L[k])) conflict(conflicts, 'food.json', {field: k}, R[k], L[k]); }
  for (const k of Object.keys(L)) if (!(k in R)) R[k] = L[k];
  return {merged: R, conflicts, added};
}
export function reconcileWeight(local, remote){
  const L = normWeight(clone(local)), R = normWeight(clone(remote)), conflicts = [];
  let added = 0;
  for (const e of L.entries) {
    const r = R.entries.find(x => x.date === e.date);
    if (!r) { R.entries.push(e); added++; continue; }
    // the same weigh-in can gain fields on one side (body fat from the scale): fill gaps, conflict on real differences
    for (const [k, v] of Object.entries(e)) {
      if (r[k] == null) { r[k] = v; added++; }
      else if (!same(r[k], v)) { conflict(conflicts, 'weight.json', {date: e.date, field: k}, r[k], v); }
    }
  }
  R.entries.sort((a, b) => a.date.localeCompare(b.date));
  for (const k of Object.keys(L)) if (!(k in R)) R[k] = L[k];
  return {merged: R, conflicts, added};
}
export function reconcileSets(local, remote){             // checks.json, restores.json: union per date
  const R = isObj(remote) ? clone(remote) : {};
  let added = 0;
  for (const [k, ids] of Object.entries(isObj(local) ? local : {})) {
    const s = new Set(R[k] || []);
    for (const id of ids || []) if (!s.has(id)) { s.add(id); added++; }
    if (s.size) R[k] = [...s];
  }
  return {merged: R, conflicts: [], added};
}
export function reconcileSnoozes(local, remote){
  const R = isObj(remote) ? clone(remote) : {}, conflicts = [];
  let added = 0;
  for (const [k, m] of Object.entries(isObj(local) ? local : {})) for (const [id, part] of Object.entries(m || {})) {
    if (R[k]?.[id] == null) { (R[k] ??= {})[id] = part; added++; }
    else if (R[k][id] !== part) conflict(conflicts, 'snoozes.json', {date: k, field: id}, R[k][id], part);
  }
  return {merged: R, conflicts, added};
}

/* ---------- backups ---------- */
export const BACKUP_VERSION = 2;
// never in a backup: tokens, keys and private links. settings is allowlisted by removing these names wherever they
// appear, plus anything that looks like a token.
export const SECRET_KEYS = ['token', 'calendarKey', 'calendarUrl', 'claudeKey', 'apiKey', 'vapidPrivateKey', 'keys', 'auth', 'p256dh', 'password', 'secret'];
const looksSecret = v => typeof v === 'string' && /^(github_pat_|ghp_|gho_|sk-ant-|sk-)[A-Za-z0-9_-]{10,}/.test(v);
export function stripSecrets(x){
  if (Array.isArray(x)) return x.map(stripSecrets);
  if (!isObj(x)) return looksSecret(x) ? undefined : x;
  const out = {};
  for (const [k, v] of Object.entries(x)) {
    if (SECRET_KEYS.includes(k)) continue;
    const s = stripSecrets(v);
    if (s !== undefined) out[k] = s;
  }
  return out;
}
// state: {file, local, checks, restores, snoozes, log, food, weight, queues: {name: [ops]}, recovery?}
export const BACKUP_STORES = ['file', 'local', 'checks', 'restores', 'snoozes', 'log', 'food', 'weight'];
export function buildBackup(state, meta = {}){
  const data = {};
  for (const k of BACKUP_STORES) data[k] = stripSecrets(clone(state[k] ?? null));
  data.queues = stripSecrets(clone(state.queues || {}));
  return {app: 'habit-rings', backupVersion: BACKUP_VERSION, exportedAt: new Date().toISOString(),
    schemaVersion: {habits: 1, food: 1, weight: 1, log: 1}, data,
    metadata: {...meta, note: 'Contains personal health, food and habit data. Keep it private.', counts: backupCounts(data)}};
}
export function backupCounts(data){
  const n = o => isObj(o) ? Object.keys(o).length : 0;
  return {
    habits: (data.file?.habits || []).length, categories: (data.file?.categories || []).length,
    tickDays: n(data.checks), ticks: Object.values(data.checks || {}).reduce((s, x) => s + (x?.length || 0), 0),
    foodEntries: (data.food?.entries || []).length, meals: (data.food?.meals || []).length,
    weighIns: (data.weight?.entries || []).length, logDays: n(data.log?.days),
    workouts: Object.values(data.log?.days || {}).filter(d => d?.workout?.length).length,
    restores: Object.values(data.restores || {}).reduce((s, x) => s + (x?.length || 0), 0), snoozeDays: n(data.snoozes),
    pending: Object.values(data.queues || {}).reduce((s, q) => s + (q?.length || 0), 0)
  };
}
// any backup → {ok, error?, backup (version 2 shape), counts}. Older backups ({app, file, local, checks}) convert.
export function readBackup(b){
  if (!isObj(b) || b.app !== 'habit-rings') return {ok: false, error: 'not a Habit Rings backup'};
  let data;
  if (b.backupVersion == null) data = {file: b.file ?? null, local: b.local ?? null, checks: b.checks ?? null};       // version 1
  else if (b.backupVersion === 2 && isObj(b.data)) data = b.data;
  else return {ok: false, error: `backup version ${b.backupVersion} is newer than this app: update the app first`};
  const bad = [];
  const want = {file: 'object', local: 'object', checks: 'object', restores: 'object', snoozes: 'object', log: 'object', food: 'object', weight: 'object', queues: 'object'};
  for (const [k, t] of Object.entries(want)) if (data[k] != null && (typeof data[k] !== t || Array.isArray(data[k]))) bad.push(k);
  if (data.file && data.file.habits != null && !Array.isArray(data.file.habits)) bad.push('file.habits');
  if (data.food && data.food.entries != null && !Array.isArray(data.food.entries)) bad.push('food.entries');
  if (data.weight && data.weight.entries != null && !Array.isArray(data.weight.entries)) bad.push('weight.entries');
  for (const [d, ids] of Object.entries(data.checks || {})) if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !Array.isArray(ids)) { bad.push('checks'); break; }
  if (bad.length) return {ok: false, error: 'damaged backup: ' + [...new Set(bad)].join(', ')};
  const backup = {app: 'habit-rings', backupVersion: 2, exportedAt: b.exportedAt || b.exported || null, data: stripSecrets(clone(data))};
  return {ok: true, backup, counts: backupCounts(backup.data), legacy: b.backupVersion == null};
}
// merge mode: add what's missing (by id/date), keep the current value on a difference (→ conflicts).
// replace mode: the backup's stores replace the current ones (stores missing from the backup are kept).
export function restoreBackup(current, backup, mode = 'merge'){
  const d = backup.data, next = clone(current), conflicts = [];
  if (mode === 'replace') {
    for (const k of BACKUP_STORES) if (d[k] != null) next[k] = clone(d[k]);
    return {state: next, conflicts};
  }
  const take = (k, fn) => { if (d[k] == null) return; const r = fn(d[k], current[k]); next[k] = r.merged; conflicts.push(...r.conflicts); };
  take('checks', reconcileSets); take('restores', reconcileSets); take('snoozes', reconcileSnoozes);
  take('log', reconcileLog); take('food', reconcileFood); take('weight', reconcileWeight);
  if (d.file) {
    const f = next.file = clone(current.file) || {categories: [], habits: [], settings: {}};
    f.habits ??= []; f.categories ??= [];
    for (const h of d.file.habits || []) { const x = f.habits.find(y => y.id === h.id); if (!x) f.habits.push(h); else if (!same(x, h)) conflicts.push({file: 'habits.json', id: h.id, field: 'habit', theirs: x, mine: h}); }
    for (const c of d.file.categories || []) if (!f.categories.some(y => y.id === c.id)) f.categories.push(c);
    f.settings = mergeSettings(d.file.settings || {}, f.settings || {});
  }
  if (d.local) {
    const l = next.local = clone(current.local) || {};
    for (const k of ['habits', 'categories']) { l[k] ??= []; for (const x of d.local[k] || []) if (!l[k].some(y => y.id === x.id)) l[k].push(x); }
    l.hidden = [...new Set([...(l.hidden || []), ...(d.local.hidden || [])])];
    l.settings = mergeSettings(d.local.settings || {}, l.settings || {});
    l.cdone = {...(d.local.cdone || {}), ...(l.cdone || {})};
  }
  return {state: next, conflicts};
}

/* ---------- ⟳ one button: every source ----------
   The iPhone runs Habit Rings Sync (Watch, scale, food app), then Trainerize Sync, also when the first one stops halfway. */
export function syncShortcutsURL({health, trainerize}){
  const run = (name, input, next) => `shortcuts://x-callback-url/run-shortcut?name=${encodeURIComponent(name)}` +
    (input ? `&input=text&text=${encodeURIComponent(input)}` : '') + (next ? ['x-success', 'x-error'].map(k => `&${k}=${encodeURIComponent(next)}`).join('') : '');
  const tz = trainerize ? run('Trainerize Sync') : null;
  return health ? run('Habit Rings Sync', 'force', tz) : tz;
}
// what each source did since `asked` (ms). status = status.json, written by the phone's scripts.
export function sourceResults(status, asked, {health, food, scale, trainerize} = {}, {over = false} = {}){
  const one = (key, icon, name, done, hint) => {
    const s = status?.[key], fresh = s?.at && Date.parse(s.at) >= asked;
    if (!fresh) return {key, icon, name, state: over ? 'missing' : 'waiting', text: over ? hint : 'Waiting…'};
    return s.ok ? {key, icon, name, state: 'ok', ...done(s)} : {key, icon, name, state: 'failed', text: 'Failed: ' + (s.note || 'could not save')};
  };
  const stopped = 'No answer. Unlock the phone, open Shortcuts and run Habit Rings Sync to see why';
  return [
    health && one('health', '⌚', 'Apple Watch', () => ({text: 'Up to date'}), stopped),
    scale && one('scale', '⚖️', 'Scale', () => ({text: 'Up to date'}), stopped),
    food && one('food', '🍏', 'MyFitnessPal', s => s.diary === 'signed-out' ? {state: 'failed', text: 'Signed out. Run Habit Rings Health in Scriptable to sign in'}
      : s.items ? {text: `${s.items} food${s.items === 1 ? '' : 's'} today`} : s.kcal ? {text: `${s.kcal.toLocaleString('en-US')} kcal today`} : {text: 'Nothing logged for today there'}, stopped),
    trainerize && one('trainerize', '🏋️', 'Trainerize', s => ({text: s.note ? s.note[0].toUpperCase() + s.note.slice(1) : 'Up to date'}), 'No answer. Run Trainerize Sync in Shortcuts to see why')
  ].filter(Boolean);
}

/* ---------- sync status ----------
   stores: {name: {state, error, pending, lastOk, lastTry, required}} → one overall line. "Up to date" only when every
   store finished, none failed and nothing is waiting. */
export function overallStatus(stores, {on = true, online = true, labels = {}} = {}){
  const list = Object.entries(stores);
  const pending = list.reduce((s, [, x]) => s + (x.pending || 0), 0);
  if (!on) return {state: 'local', text: pending ? `Saved on this device · ${pending} change${pending > 1 ? 's' : ''} to upload when sync is on` : 'Saved on this device (sync off)', pending};
  const by = st => list.filter(([, x]) => x.state === st).map(([n]) => n);
  const failed = by('failed'), auth = list.filter(([, x]) => x.state === 'auth'), conflict = by('conflict'), syncing = by('syncing');
  if (auth.length) return {state: 'auth', text: 'Sign-in needed: the GitHub token was rejected. Your data is safe on this device.', pending};
  if (!online) return {state: 'offline', text: `Offline — changes saved on this device${pending ? ` · ${pending} waiting` : ''}`, pending};
  if (syncing.length) return {state: 'syncing', text: 'Syncing…', pending};
  if (failed.length) return {state: list.length > failed.length ? 'partial' : 'failed',
    text: `${failed.length === 1 ? labels[failed[0]] || failed[0] : failed.length + ' parts'} didn't sync${pending ? ` · ${pending} change${pending > 1 ? 's' : ''} waiting` : ''}`, pending, failed};
  if (conflict.length) return {state: 'conflict', text: 'A change needs your attention (Settings → Recovery)', pending};
  if (pending) return {state: 'pending', text: `${pending} change${pending > 1 ? 's' : ''} waiting to upload`, pending};
  if (list.some(([, x]) => !x.lastOk)) return {state: 'idle', text: 'Not synced yet', pending};
  return {state: 'synced', text: 'Up to date', pending: 0};
}
