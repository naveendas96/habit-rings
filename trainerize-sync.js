// Trainerize Sync for Scriptable (iOS). Don't paste this file: paste trainerize-loader.js.
// Signs in to Trainerize as you (login kept in this iPhone's Keychain only), reads the last few days' completed workouts
// (exercises, sets as reps × kg, duration, RPE) and body-weight entries, and saves them to the private data repo:
//   log.json   days[date].workout + days[date].session {source: "trainerize", ...}
//   log.json   days[date].cardio [{name, minutes, km}]: walks, cycling, … (time-only and strength doubles are left out)
//   weight.json  entries with source "trainerize"
// Trainerize files a workout under its PLANNED day; here it goes on the day you started it (startTime, UTC).
// A day's workout is replaced only when it came from Trainerize or is empty (a workout you logged by hand is kept).
// Run it once in the Scriptable app to enter your login; after that a Shortcuts automation can run it every night.
const DATA_REPO = 'naveendas96/habit-rings-data';
const TOKEN_KEY = 'habit-rings-token';                         // GitHub token, already saved by the Habit Rings widget
const TZ = {email: 'trainerize-email', password: 'trainerize-password', access: 'trainerize-access', user: 'trainerize-user'};
const GROUP = 'inshapecoachingbyashwin';                       // your coach's Trainerize address: <GROUP>.trainerize.com
const API = 'https://api.trainerize.com/v03/';
const DAYS_BACK = Keychain.contains('trainerize-backfilled') ? 14 : 45;  // first run backfills 45 days; then 2 weeks, so missed nights catch up

const out = msg => { Script.setShortcutOutput(msg); if (config.runsInApp) { const a = new Alert(); a.title = 'Trainerize Sync'; a.message = msg; a.addAction('OK'); return a.present(); } };
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const kc = k => Keychain.contains(k) ? Keychain.get(k) : null;
const r1 = x => Math.round(x * 10) / 10;

async function askLogin(){
  const a = new Alert();
  a.title = 'Trainerize login';
  a.message = `For ${GROUP}.trainerize.com. Saved in this iPhone's Keychain only.`;
  a.addTextField('Email', kc(TZ.email) || '');
  a.addSecureTextField('Password', '');
  a.addAction('Save'); a.addCancelAction('Cancel');
  if (await a.present() === -1) return false;
  const email = a.textFieldValue(0).trim(), password = a.textFieldValue(1);
  if (!email || !password) return false;
  Keychain.set(TZ.email, email); Keychain.set(TZ.password, password);
  if (Keychain.contains(TZ.access)) Keychain.remove(TZ.access);
  return true;
}

async function post(path, body, access){
  const r = new Request(API + path);
  r.method = 'POST';
  r.headers = {'Content-Type': 'application/json', Accept: 'application/json', ...(access ? {Authorization: 'Bearer ' + access} : {})};
  r.body = JSON.stringify(body); r.timeoutInterval = 20;
  let j = null;
  try { j = await r.loadJSON(); } catch (e) { j = null; }
  return {status: r.response.statusCode, data: j};
}

async function login(){
  const email = kc(TZ.email), password = kc(TZ.password);
  if (!email || !password) throw new Error('NO_LOGIN');
  for (const body of [{email, password, rememberMe: true, groupUrl: GROUP}, {email, password, rememberMe: true}]) {
    const {status, data} = await post('user/login', body);
    const access = data?.token?.access_token, user = data?.userid || data?.token?.userID;
    if (status === 200 && access && user) { Keychain.set(TZ.access, access); Keychain.set(TZ.user, String(user)); return {access, user: Number(user)}; }
    if (status === 200 && data?.message && !/group|business/i.test(data.message)) throw new Error('Trainerize login: ' + data.message);
  }
  throw new Error('Trainerize login failed: check the email and password (run this script in Scriptable to re-enter them)');
}

let session = kc(TZ.access) && kc(TZ.user) ? {access: kc(TZ.access), user: Number(kc(TZ.user))} : null;
async function call(path, body){                               // reuse the saved session, sign in again when it expires
  if (!session) session = await login();
  let res = await post(path, body(session.user), session.access);
  if (res.status === 401 || res.status === 403) { session = await login(); res = await post(path, body(session.user), session.access); }
  if (res.status !== 200 || !res.data) throw new Error(`Trainerize ${path}: HTTP ${res.status}`);
  return res.data;
}

// one Trainerize daily workout → the app's shape: [{name, sets: [{reps, kg}]}]
function toExercises(dw){
  return (dw.exercises || []).map(e => ({
    name: String(e.def?.name || '').trim(),
    sets: (e.stats || []).filter(s => s.reps != null || s.weight != null || s.time != null).map(s => {
      const set = {reps: s.reps != null ? Math.round(s.reps) : (s.time != null ? Math.round(s.time) : null)};
      if (s.weight != null && s.weight > 0) set.kg = r1(s.weight);
      return set;
    })
  })).filter(e => e.name && e.sets.length);
}

const github = {
  headers(){ return {Authorization: `Bearer ${kc(TOKEN_KEY)}`, Accept: 'application/vnd.github+json'}; },
  url: path => `https://api.github.com/repos/${DATA_REPO}/contents/${path}`,
  async read(path){
    const r = new Request(this.url(path) + '?t=' + Date.now()); r.headers = this.headers(); r.timeoutInterval = 20;
    const j = await r.loadJSON();
    if (r.response.statusCode === 404) return {sha: null, data: null};
    if (r.response.statusCode !== 200) throw new Error(`${path}: GitHub ${r.response.statusCode}`);
    return {sha: j.sha, data: JSON.parse(Data.fromBase64String(j.content.replace(/\s/g, '')).toRawString())};
  },
  async apply(path, fn, message){                            // read → change → commit, retry if the file moved
    for (let i = 0; i < 3; i++) {
      const {sha, data} = await this.read(path);
      const next = fn(data);
      if (next === false) return false;
      const r = new Request(this.url(path)); r.method = 'PUT'; r.headers = {...this.headers(), 'Content-Type': 'application/json'};
      const body = {message, content: Data.fromString(JSON.stringify(next, null, 2) + '\n').toBase64String()};
      if (sha) body.sha = sha;
      r.body = JSON.stringify(body); r.timeoutInterval = 20;
      await r.loadJSON();
      if (r.response.statusCode === 200 || r.response.statusCode === 201) return true;
      if (r.response.statusCode !== 409 && r.response.statusCode !== 422) throw new Error(`${path}: GitHub ${r.response.statusCode}`);
    }
    throw new Error(path + ' kept changing');
  }
};

// A sync that finds nothing new changes no file, and one that fails left no trace at all. This note tells the app when
// it last ran and why it failed. Fixed wording only: never the login or a server's message.
async function saveStatus(ok, note){
  try { await github.apply('status.json', d => { d = d || {}; const at = new Date().toISOString();
    d.trainerize = {at, ok, ...(note ? {note} : {}), ...(ok ? {lastOk: at} : d.trainerize?.lastOk ? {lastOk: d.trainerize.lastOk} : {})}; return d; }, `Status: Trainerize ${ok ? 'checked' : 'failed'}`); } catch (e) {}
}
const reason = m => m === 'NO_LOGIN' ? 'no login saved in Scriptable' : /login/i.test(m) ? 'Trainerize refused the login' : /GitHub/i.test(m) ? 'GitHub did not accept the data' : /HTTP \d+/.test(m) ? 'Trainerize answered ' + m.match(/HTTP \d+/)[0] : 'no connection, or an unexpected answer';

try {
  if (!kc(TOKEN_KEY)) throw new Error('No GitHub token yet: run the Habit Rings widget script in Scriptable once and paste your token.');
  if (config.runsInApp) {
    // in the app: offer to (re)enter the login; from a Shortcut it just runs
    if (!kc(TZ.email) || !kc(TZ.password)) { if (!await askLogin()) { await out('No login saved.'); Script.complete(); return; } }
    else {
      const a = new Alert(); a.title = 'Trainerize Sync'; a.message = `Signed in as ${kc(TZ.email)}.`;
      a.addAction('Sync now'); a.addAction('Change login'); a.addCancelAction('Cancel');
      const c = await a.present();
      if (c === -1) { Script.complete(); return; }
      if (c === 1 && !await askLogin()) { Script.complete(); return; }
    }
  }
  if (!kc(TZ.email) || !kc(TZ.password)) throw new Error('Open "Trainerize Sync" in the Scriptable app once to enter your Trainerize login.');

  const end = new Date(), start = new Date(); start.setDate(end.getDate() - (DAYS_BACK - 1));
  const cal = await call('calendar/getList', user => ({userid: user, startDate: ymd(start), endDate: ymd(end), unitDistance: 'km', unitWeight: 'kg'}));
  const found = {}, cardio = {};                             // date → {workout, session} · date → [{name, minutes, km}]
  // the day it was really done; the planned day when there is no start time or it makes no sense
  const doneOn = (dw, planned) => {
    const t = dw.startTime ? new Date(String(dw.startTime).replace(' ', 'T') + 'Z') : null;
    if (!t || isNaN(t) || t > new Date() || Math.abs(t - new Date(planned + 'T12:00:00')) > 14 * 864e5) return planned;
    return ymd(t);
  };
  for (const day of cal.calendar || []) {
    const items = (day.items || []).filter(i => /^workout/.test(i.type) && i.status === 'tracked');
    for (const it of (day.items || []).filter(i => i.type === 'cardio' && i.status === 'tracked')) {
      const min = Math.round((it.detail?.time || 0) / 60), km = r1(it.detail?.distance || 0);
      if (min < 1 || /strength/i.test(it.title || '')) continue;   // the Watch's own copy of a gym session
      (cardio[day.date] ??= []).push({name: String(it.title || 'Cardio'), minutes: min, ...(km > 0 ? {km} : {})});
    }
    for (const it of items) {
      const d = await call('dailyWorkout/get', user => ({ids: [it.id], userID: user, unitDistance: 'km', unitWeight: 'kg'}));
      const dw = (d.dailyWorkouts || [])[0];
      if (!dw) continue;
      const ex = toExercises(dw);
      if (!ex.length) continue;
      const on = doneOn(dw, day.date);
      const f = found[on] = found[on] || {workout: [], session: {source: 'trainerize', names: [], minutes: 0, ids: []}};
      f.workout.push(...ex);
      f.session.names.push(dw.name || it.title);
      f.session.ids.push(dw.id);
      if (dw.duration > 0) f.session.minutes += Math.round(dw.duration / 60);
      if (it.detail?.rpe) f.session.rpe = it.detail.rpe;
    }
  }

  const changed = [];
  const dates = Object.keys(found).sort(), all = [...new Set([...dates, ...Object.keys(cardio)])].sort();
  if (all.length) await github.apply('log.json', d => {
    d = d || {}; d.days = d.days || {};
    changed.length = 0;
    for (const k of dates) {
      const day = d.days[k] = d.days[k] || {};
      const mine = !(day.workout && day.workout.length) || day.session?.source === 'trainerize';
      if (!mine) continue;
      const s = found[k].session;
      const session = {name: s.names.join(' + '), source: 'trainerize', ...(day.session?.start ? {start: day.session.start} : {}),
        ...(s.minutes ? {minutes: s.minutes} : {}), ...(s.rpe ? {rpe: s.rpe} : {}), trainerizeIds: s.ids};
      if (JSON.stringify(day.workout) === JSON.stringify(found[k].workout) && JSON.stringify(day.session) === JSON.stringify(session)) continue;
      day.workout = found[k].workout; day.session = session; changed.push(k);
    }
    for (const [k, list] of Object.entries(cardio)) {
      const day = d.days[k] = d.days[k] || {};
      if (JSON.stringify(day.cardio) !== JSON.stringify(list)) { day.cardio = list; if (!changed.includes(k)) changed.push(k); }
    }
    // a workout now saved on the day it was done: take the old copy off its planned day
    const home = {};
    for (const k of dates) if (d.days[k].session?.source === 'trainerize') for (const id of d.days[k].session.trainerizeIds || []) home[id] = k;
    for (const [k, day] of Object.entries(d.days)) {
      const ids = day.session?.source === 'trainerize' ? day.session.trainerizeIds || [] : [];
      if (!found[k] && ids.length && ids.every(id => home[id] && home[id] !== k)) { delete day.workout; delete day.session; changed.push(k); }
    }
    return changed.length ? d : false;
  }, `Trainerize: ${all.join(', ')}`);
  await saveStatus(true, dates.length ? `last completed workout ${dates.at(-1)}` : 'no completed workouts');

  // body weight from Trainerize (last 30 days); never overwrites a weigh-in that's already there
  const wStart = new Date(); wStart.setDate(wStart.getDate() - 30);
  const addedW = [];
  try {                                                      // the workouts are saved: a weigh-in problem is not a failed sync
  const g = await call('graph/getBodystats', user => ({userid: user, startDate: ymd(wStart), endDate: ymd(end), type: 'bodyWeight', unit: 'kg'}));
  const points = (g.points || []).filter(p => p.date && p.value > 0);
  if (points.length && g.unit === 'kg') await github.apply('weight.json', w => {
    w = w && Array.isArray(w.entries) ? w : {version: 1, entries: []};
    addedW.length = 0;
    for (const p of points) if (!w.entries.some(e => e.date === p.date)) { w.entries.push({date: p.date, kg: r1(p.value), source: 'trainerize'}); addedW.push(p.date); }
    if (!addedW.length) return false;
    w.entries.sort((a, b) => a.date.localeCompare(b.date));
    return w;
  }, 'Weight: from Trainerize');
  } catch (e) {}

  const sets = dates.reduce((n, k) => n + found[k].workout.reduce((m, e) => m + e.sets.length, 0), 0);
  await out(dates.length
    ? `Trainerize: ${dates.map(k => `${k.slice(5)} ${found[k].session.names.join(' + ')}`).join(' · ')} (${sets} sets)` +
      (changed.length ? ` · saved ${changed.length} day${changed.length > 1 ? 's' : ''}` : ' · already up to date') +
      (addedW.length ? ` · ${addedW.length} weigh-in${addedW.length > 1 ? 's' : ''}` : '')
    : `Trainerize: no completed workouts in the last ${DAYS_BACK} days` + (addedW.length ? ` · ${addedW.length} weigh-in(s) saved` : ''));
  Keychain.set('trainerize-backfilled', ymd(end));
} catch (e) {
  await saveStatus(false, reason(String(e.message)));
  await out('Trainerize Sync failed: ' + (e.message === 'NO_LOGIN' ? 'open "Trainerize Sync" in Scriptable once to enter your login.' : e.message));
}
Script.complete();
