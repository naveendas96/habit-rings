// ✨ Ask Claude: an in-app chat that edits habits, ticks, food and weight through tools.
// Loaded on demand from index.html (openChat(ctx)); talks to the Claude API straight from the browser
// with the user's own API key, kept only in this device's localStorage.
import Anthropic from './vendor/anthropic-sdk.js';

export const MODELS = [
  {id: 'claude-opus-5-5', name: 'Claude Opus 5.5 (best)'},
  {id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5 (cheaper)'},
  {id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5 (cheapest)'}
];
const KEY = 'ht.claudeKey', MODEL = 'ht.claudeModel';
export const chatKey = () => localStorage.getItem(KEY) || '';
export const setChatKey = k => k ? localStorage.setItem(KEY, k.trim()) : localStorage.removeItem(KEY);
export const chatModel = () => localStorage.getItem(MODEL) || MODELS[0].id;
export const setChatModel = m => localStorage.setItem(MODEL, m);

const SYSTEM = `You are the assistant inside "Habit Rings", the user's personal habit tracker on their iPhone. You change their data with the tools; every change syncs to their private GitHub repo straight away. Reply briefly in plain sentences (a phone screen, no tables or headings).

What you can do:
- Add, change, stop or resume habits and recurring tasks (save_habit, stop_habit, resume_habit); add categories (save_category).
- Tick or untick habits for a day (set_tick).
- Log food with grams, calories, protein, carbs and fat (log_food), including from a photo of a meal, and log body weight (set_weight). Tag a day (Gym day, Rest day, Event…) and note what happened (set_day).

Each user message starts with a <state> block: today's date, routines, categories, every habit (one per line) and today's ticks and food. Trust it over earlier turns.

Habit fields (JSON for save_habit):
- id (kebab-case, keep existing ids), name, icon (one emoji), category (an existing category id)
- start (YYYY-MM-DD, default today), end (last day; set by stop_habit)
- Repeat, exactly ONE of:
  days: "daily" or a list like ["mon","wed","fri"];
  everyDays: N with anchor: "YYYY-MM-DD" (a date it falls on; 2 = alternate days);
  monthDays: [1, 15, -1] (-1 = last day);
  perWeek: N or perMonth: N (flexible goals: any N days, shown under "This week"/"This month");
  every: "week"|"2weeks"|"month"|"quarter"|"half"|"year" with due: "YYYY-MM-DD" (a RECURRING TASK with a reminder window; optional lead/grace days).
- part: "morning"|"afternoon"|"evening"|"night" (routine; omit for anytime). Not for goals or tasks.
- time "HH:MM" (own reminder) and duration (minutes), calendar: false to hide from the calendar.
- bonus: true = "nice to have": never missed, not in the rings, earns ⭐ points.
- health: {"steps": 10000} = auto-ticked from Apple Health.
To change one field, send only the id and the fields to change; send a field as null to remove it. When switching repeat type, null the old one (e.g. {"days": null, "perWeek": 5}).

Rules:
- Do what the user asks when it is clear; state the change in one line afterwards. If a request is ambiguous (which habit, which routine, how often), ask one short question first.
- Stopping keeps history. Confirm in chat before stopping more than one habit at once.
- Food: estimate each item's weight in grams from the photo or words (Indian home/restaurant portions; katori ≈ 150 g, plate, piece), then kcal, protein, carbs and fat for that amount. If a guess could move the total by more than about 100 kcal (portion, oil or ghee, fried vs grilled, sugar in tea, rice amount), ask 1–3 quick questions with likely options before logging. Set confidence honestly (high: weighed or packaged label; medium: clear photo or exact description; low: guessed portion or hidden oil) and say in note what you assumed. After logging, give each item's kcal and protein, the day's totals against the targets, and what is left (kcal left today and protein still to go). If the user mentions a price, put it on the item (price, in their currency). If they say what kind of day it is or something unusual (binge, wedding, sick), record it with set_day.
- Never invent tool results. If a tool returns an error, explain it simply.`;

const T = (name, description, properties, required) => ({
  name, description, eager_input_streaming: true,
  input_schema: {type: 'object', properties, required, additionalProperties: false}
});
const TOOLS = [
  T('save_habit', 'Create a habit or recurring task, or change fields of an existing one (matched by id).', {
    habit: {type: 'object', description: 'Habit fields as described in the system prompt. Include id when changing an existing habit.', additionalProperties: true}
  }, ['habit']),
  T('stop_habit', 'Stop tracking a habit from today (it stays in history under Stopped).', {id: {type: 'string'}}, ['id']),
  T('resume_habit', 'Resume a stopped habit from today.', {id: {type: 'string'}}, ['id']),
  T('save_category', 'Create or rename a category.', {
    id: {type: 'string', description: 'kebab-case; existing id to change one'}, name: {type: 'string'}, icon: {type: 'string'},
    color: {type: 'string', description: 'hex like #30d158'}
  }, ['name']),
  T('set_tick', 'Tick (done=true) or untick a habit on a day. For recurring tasks this completes the open cycle.', {
    id: {type: 'string'}, date: {type: 'string', description: 'YYYY-MM-DD, default today'}, done: {type: 'boolean'}
  }, ['id', 'done']),
  T('log_food', 'Log one meal (food.json). Numbers are for the amount actually eaten, not per 100 g.', {
    date: {type: 'string', description: 'YYYY-MM-DD when it was eaten, default today'},
    time: {type: 'string', description: 'HH:MM 24 h when it was eaten, default now'},
    meal: {type: 'string', enum: ['breakfast', 'lunch', 'snack', 'dinner'], description: 'default from the time'},
    source: {type: 'string', enum: ['photo', 'text'], description: 'photo if the user sent a picture of it, else text'},
    confidence: {type: 'string', enum: ['high', 'medium', 'low']},
    note: {type: 'string', description: 'what the estimate assumed, e.g. "2 tsp oil, rice from plate size"'},
    items: {type: 'array', items: {type: 'object', additionalProperties: false, required: ['name', 'grams', 'kcal', 'protein', 'carbs', 'fat'], properties: {
      name: {type: 'string'}, grams: {type: 'number'}, portion: {type: 'string', description: 'optional, e.g. "1 katori"'},
      kcal: {type: 'number'}, protein: {type: 'number'}, carbs: {type: 'number'}, fat: {type: 'number'},
      price: {type: 'number', description: 'optional, what it cost, only if the user said'}
    }}},
    save_to_my_foods: {type: 'boolean', description: 'also save new items as one-tap foods (default true)'}
  }, ['source', 'confidence', 'items']),
  T('set_day', 'Tag a day with a type and/or a note (food.json days). An empty string clears that field.', {
    date: {type: 'string', description: 'YYYY-MM-DD, default today'},
    label: {type: 'string', description: 'e.g. Gym day, Cardio day, Rest day, Work day, Travel day, Event'},
    note: {type: 'string', description: 'e.g. "Wedding, ate out", "BINGE", "Sick"'}
  }, []),
  T('set_weight', 'Record body weight in kg (one per day; replaces that day).', {date: {type: 'string'}, kg: {type: 'number'}, time: {type: 'string', description: 'HH:MM'}}, ['kg'])
];

const REPEAT_KEYS = ['days', 'everyDays', 'monthDays', 'perWeek', 'perMonth', 'every'];
const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

/* ---------- tools run against the app's own stores ---------- */
function makeRunner(ctx){
  const {Store, Log, Food, Weight, addDays, repeatLabel, CYCLES, cycleAt, kebab, routines} = ctx;
  const today = () => ctx.today();
  const find = id => Store.habits().find(h => h.id === id);
  const parts = () => routines(Store.settings()).map(r => r.id);
  return {
    async save_habit({habit}){
      if (!habit || typeof habit !== 'object') throw new Error('habit object missing');
      const prev = habit.id ? find(habit.id) : null;
      const h = {...(prev || {}), ...habit};
      for (const [k, v] of Object.entries(habit)) if (v === null) delete h[k];
      if (!h.name) throw new Error('name is required');
      if (!prev) h.id = habit.id && /^[a-z0-9-]+$/.test(habit.id) ? habit.id : kebab(h.name);
      if (!prev && find(h.id)) h.id += '-' + Math.random().toString(36).slice(2, 5);
      const reps = REPEAT_KEYS.filter(k => h[k] != null);
      if (reps.length === 0) h.days = 'daily';
      if (reps.length > 1) throw new Error(`use only one repeat field, got ${reps.join(', ')}; send the old one as null`);
      if (h.every && (!CYCLES[h.every] || !isDate(h.due))) throw new Error('a recurring task needs every (week|2weeks|month|quarter|half|year) and due (YYYY-MM-DD)');
      if (h.everyDays != null && !(h.everyDays >= 2)) throw new Error('everyDays must be 2 or more');
      if (h.everyDays && !isDate(h.anchor)) h.anchor = today();
      if (h.part && !parts().includes(h.part)) throw new Error(`part must be one of ${parts().join(', ')}`);
      if (h.category && !Store.categories().some(c => c.id === h.category)) throw new Error(`unknown category ${h.category}; create it with save_category first`);
      if (!isDate(h.start)) h.start = prev?.start || today();
      if (h.every && h.start > h.due) h.start = addDays(h.due, -(h.lead ?? CYCLES[h.every].lead));
      const where = await Store.saveHabit(h, `${prev ? 'Update' : 'Add'} (chat): ${h.name}`);
      return `${prev ? 'Updated' : 'Added'} "${h.name}" (id ${h.id}): ${repeatLabel(h)}${h.part ? ', ' + h.part : ''}${h.bonus ? ', nice to have' : ''}. ${where === 'synced' ? 'Synced.' : 'Saved on this device (sync is off).'}`;
    },
    async stop_habit({id}){
      const h = find(id); if (!h) throw new Error(`no habit with id ${id}`);
      if (h.end && h.end < today()) return `"${h.name}" is already stopped.`;
      await Store.saveHabit({...h, end: addDays(today(), -1)}, `Stop (chat): ${h.name}`);
      return `Stopped "${h.name}" from today; its history is kept.`;
    },
    async resume_habit({id}){
      const h = find(id); if (!h) throw new Error(`no habit with id ${id}`);
      await Store.saveHabit({...h, end: null, start: h.start && h.start <= today() ? h.start : today()}, `Resume (chat): ${h.name}`);
      return `Resumed "${h.name}".`;
    },
    async save_category({id, name, icon, color}){
      const prev = id ? Store.categories().find(c => c.id === id) : null;
      const c = {...(prev || {}), id: prev?.id || id || kebab(name), name, icon: icon || prev?.icon || '•', color: color || prev?.color || '#8e8e93'};
      await Store.saveCat(c, `${prev ? 'Update' : 'Add'} category (chat): ${name}`);
      return `${prev ? 'Updated' : 'Added'} category "${name}" (id ${c.id}).`;
    },
    async set_tick({id, date, done}){
      const h = find(id); if (!h) throw new Error(`no habit with id ${id}`);
      const k = isDate(date) ? date : today();
      if (k > today()) throw new Error('can’t tick a future day');
      if (h.every){
        const c = cycleAt(h, k); if (!c) throw new Error(`"${h.name}" has no open cycle on ${k}`);
        if (Store.isCycleDone(h, c.due) !== done) Store.toggleCycle(h, c.due);
        return `${done ? 'Completed' : 'Reopened'} "${h.name}" (due ${c.due}).`;
      }
      if (Store.isDone(k, id) !== done) Store.toggle(k, id);
      return `${done ? 'Ticked' : 'Unticked'} "${h.name}" on ${k}.`;
    },
    async log_food({date, time, meal, source, confidence, note, items, save_to_my_foods = true}){
      const {F} = ctx;
      if (!Array.isArray(items) || !items.length) throw new Error('no items');
      const k = isDate(date) ? date : today();
      const t = /^\d{2}:\d{2}$/.test(time || '') ? time : k === today() ? ctx.nowHM() : '13:00';
      const r1 = x => Math.round(x * 10) / 10;
      const entry = {id: F.newFoodId(k, t), date: k, time: t, meal: meal || F.mealAt(t), source: source === 'photo' ? 'photo' : 'text',
        confidence, ...(note ? {note: String(note)} : {}),
        items: items.map(i => ({name: String(i.name || '').trim(), grams: Math.round(+i.grams), ...(i.portion ? {portion: String(i.portion)} : {}),
          kcal: Math.round(+i.kcal), protein: r1(+i.protein), carbs: r1(+i.carbs), fat: r1(+i.fat), ...(+i.price > 0 ? {price: r1(+i.price)} : {})}))};
      const {errors, warnings} = F.checkFoodEntry(entry);
      if (errors.length) throw new Error(errors.join('; '));
      Food.change({add: entry});
      if (save_to_my_foods) for (const i of entry.items)
        if (!Log.foods().some(f => f.name.toLowerCase() === i.name.toLowerCase()))
          Log.change({food: {id: kebab(i.name), name: i.name, kcal: i.kcal, protein: i.protein, carbs: i.carbs, fat: i.fat, grams: i.grams, ...(i.portion ? {unit: i.portion} : {}), est: true}});
      const d = F.sumTotals(ctx.foodEntries().filter(e => e.date === k)), g = ctx.foodTargets(k), st = F.dayStatus(d, g);
      const part = m => `${Math.round(d[m])}${g[m] ? ` of ${g[m]}` : ''} ${m === 'kcal' ? 'kcal' : 'g ' + m}`;
      const left = st.kcalLeft == null ? '' : ` ${st.kcalLeft >= 0 ? `${st.kcalLeft} kcal left` : `${-st.kcalLeft} kcal over`}${st.proteinToGo != null ? `, ${st.proteinMet ? 'protein met' : st.proteinToGo + ' g protein to go'}` : ''}.`;
      return `Logged ${entry.meal} (${entry.items.length} item(s)) on ${k}. Day total now ${F.MACROS.map(part).join(', ')}.${left}${warnings.length ? ' Check: ' + warnings.join('; ') : ''}`;
    },
    async set_day({date, label, note}){
      const k = isDate(date) ? date : today(), v = {date: k};
      if (label != null) v.label = String(label).trim().slice(0, 40);
      if (note != null) v.note = String(note).trim().slice(0, 200);
      if (Object.keys(v).length === 1) throw new Error('give a label or a note');
      Food.change({day: v});
      const x = ctx.Food.data.days?.[k] || {};
      return `${k}: ${x.label || '(no label)'}${x.note ? ' — ' + x.note : ''}.`;
    },
    async set_weight({date, kg, time}){
      if (!(kg >= 20 && kg <= 400)) throw new Error('weight looks wrong (20–400 kg)');
      const k = isDate(date) ? date : today();
      Weight.change({patch: {date: k, kg: Math.round(kg * 10) / 10, ...(/^\d{2}:\d{2}$/.test(time || '') ? {time} : k === today() ? {time: ctx.nowHM()} : {}), source: 'chat'}});
      return `Weight ${Math.round(kg * 10) / 10} kg saved for ${k}.`;
    }
  };
}

/* ---------- what Claude sees each turn ---------- */
function stateBlock(ctx){
  const {Store, Log, repeatLabel, routines} = ctx;
  const k = ctx.today(), wd = new Date(k + 'T12:00').toLocaleDateString('en-GB', {weekday: 'long'});
  const habits = Store.habits().map(h => {
    const f = [h.id, h.icon || '', h.name, `cat=${h.category || 'other'}`, repeatLabel(h)];
    if (h.part) f.push(`part=${h.part}`);
    if (h.every) f.push(`due=${h.due}`);
    if (h.start > k) f.push(`starts ${h.start}`);
    if (h.end) f.push(h.end < k ? `STOPPED ${h.end}` : `until ${h.end}`);
    return '- ' + f.join(' | ');
  }).join('\n');
  const {F} = ctx, meals = ctx.foodEntries().filter(e => e.date === k), t = F.sumTotals(meals), g = ctx.foodTargets(k), st = F.dayStatus(t, g);
  const w = F.weightSeries(ctx.Weight.data, Log.data).filter(p => p.date <= k).at(-1);
  const cd = F.cutDay(ctx.Food.data, k), di = ctx.Food.data?.days?.[k];
  const cut = cd ? `${cd.name || 'Cut'}: ${cd.done ? `finished (${cd.of} days from ${cd.start})` : `day ${cd.n} of ${cd.of} (started ${cd.start})`}` : 'no cut set';
  return `<state>
Today: ${k} (${wd}), timezone ${Intl.DateTimeFormat().resolvedOptions().timeZone}
Routines: ${routines(Store.settings()).map(r => `${r.id} ${r.time || ''}`).join(', ')}
Categories: ${Store.categories().map(c => `${c.id} (${c.name})`).join(', ')}
Habits:
${habits || '(none)'}
Ticked today: ${(Store.checks[k] || []).join(', ') || 'nothing yet'}
Food today: ${meals.map(e => `${e.meal || 'earlier'}: ${e.items.map(i => i.name).join(', ')}`).join('; ') || 'nothing logged'} → ${Math.round(t.kcal)} kcal, ${Math.round(t.protein)} g protein, ${Math.round(t.carbs)} g carbs, ${Math.round(t.fat)} g fat (targets ${F.MACROS.map(m => `${m} ${g[m] ?? '-'}`).join(', ')})
Left today: ${st.kcalLeft == null ? 'no kcal target' : st.kcalLeft >= 0 ? `${st.kcalLeft} kcal` : `${-st.kcalLeft} kcal OVER`}${st.proteinToGo != null ? `, protein ${st.proteinMet ? 'met' : st.proteinToGo + ' g to go'}` : ''}
Cut: ${cut}${di ? `\nToday is tagged: ${[di.label, di.note].filter(Boolean).join(' — ')}` : ''}
Last weigh-in: ${w ? `${w.kg} kg on ${w.date}` : 'none'}
</state>`;
}

/* ---------- UI ---------- */
const CSS = `
#chatSheet{padding:0;border:0;width:100%;max-width:640px;height:100%;max-height:100%;margin:auto;background:var(--bg);color:var(--text)}
#chatSheet::backdrop{background:rgba(0,0,0,.4)}
.chat{display:flex;flex-direction:column;height:100%;padding-top:env(safe-area-inset-top)}
.chat .sheethead{padding:10px 14px;margin:0;border-bottom:.5px solid var(--line)}
.chat .msgs{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px}
.chat .m{max-width:86%;padding:10px 13px;border-radius:16px;font-size:15.5px;line-height:1.4;white-space:pre-wrap;word-wrap:break-word}
.chat .m.u{align-self:flex-end;background:var(--accent);color:#fff;border-bottom-right-radius:5px}
.chat .m.a{align-self:flex-start;background:var(--card);border-bottom-left-radius:5px}
.chat .m img{display:block;max-width:180px;border-radius:10px;margin-bottom:6px}
.chat .act{align-self:flex-start;font-size:13px;color:var(--muted);padding:0 6px}
.chat .act.err{color:var(--danger)}
.chat .hint{color:var(--muted);font-size:14px;text-align:center;margin:auto 10px;line-height:1.6}
.chat .hint b{color:var(--text)}
.chat .bar{display:flex;gap:8px;align-items:flex-end;padding:10px 12px calc(10px + env(safe-area-inset-bottom));border-top:.5px solid var(--line);background:var(--bg)}
.chat textarea{flex:1;border:0;border-radius:18px;background:var(--card);color:var(--text);font:inherit;font-size:16px;padding:9px 14px;max-height:120px;resize:none}
.chat .ib{border:0;background:var(--card);border-radius:50%;width:38px;height:38px;font-size:18px;flex:none}
.chat .send{background:var(--accent);color:#fff}
.chat .send:disabled{opacity:.4}
.chat .thumb{position:relative;margin:0 12px 6px;align-self:flex-start}
.chat .thumb img{height:64px;border-radius:10px;display:block}
.chat .thumb button{position:absolute;top:-6px;right:-6px;border:0;border-radius:50%;width:22px;height:22px;background:#000a;color:#fff;font-size:12px}
.chat .typing{align-self:flex-start;color:var(--muted);font-size:14px;padding:4px 8px}`;

let ui, history = [], busy = false, photo = null, ctxRef;

function build(){
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const d = document.createElement('dialog'); d.id = 'chatSheet';
  d.innerHTML = `<div class="chat">
    <div class="sheethead"><button type="button" data-close>Done</button><h3>✨ Ask Claude</h3><button type="button" id="chatNew">New</button></div>
    <div class="msgs" id="chatMsgs"></div>
    <div id="chatThumb"></div>
    <div class="bar">
      <button class="ib" id="chatPhoto" aria-label="Add a photo">📷</button>
      <input type="file" id="chatFile" accept="image/*" hidden>
      <textarea id="chatIn" rows="1" placeholder="Add a habit, change one, log food…"></textarea>
      <button class="ib send" id="chatSend" aria-label="Send">↑</button>
    </div></div>`;
  document.body.appendChild(d);
  const $ = s => d.querySelector(s);
  ui = {d, msgs: $('#chatMsgs'), input: $('#chatIn'), send: $('#chatSend'), thumb: $('#chatThumb'), file: $('#chatFile')};
  $('[data-close]').onclick = () => d.close();
  $('#chatNew').onclick = () => { if (!busy){ history = []; ui.msgs.innerHTML = ''; hint(); } };
  $('#chatPhoto').onclick = () => ui.file.click();
  ui.file.onchange = async () => { const f = ui.file.files[0]; ui.file.value = ''; if (f) setPhoto(await shrink(f)); };
  ui.send.onclick = () => submit();
  ui.input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer:coarse)').matches){ e.preventDefault(); submit(); } });
  ui.input.addEventListener('input', () => { ui.input.style.height = 'auto'; ui.input.style.height = Math.min(120, ui.input.scrollHeight) + 'px'; });
  d.addEventListener('close', () => ctxRef?.render());
}
function hint(){
  ui.msgs.innerHTML = `<div class="hint">Try:<br><b>“Add yoga on Tue and Thu evenings”</b><br><b>“Make reading 3 times a week”</b><br><b>“Stop Long run”</b><br><b>“Ticked water and creatine”</b><br><b>📷 + “lunch”</b> to log calories</div>`;
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
function bubble(cls, html){ ui.msgs.querySelector('.hint')?.remove(); const el = document.createElement('div'); el.className = cls; el.innerHTML = html; ui.msgs.appendChild(el); ui.msgs.scrollTop = ui.msgs.scrollHeight; return el; }
function setPhoto(p){
  photo = p;
  ui.thumb.innerHTML = p ? `<div class="thumb"><img src="data:${p.type};base64,${p.data}" alt=""><button aria-label="Remove photo">✕</button></div>` : '';
  ui.thumb.querySelector('button')?.addEventListener('click', () => setPhoto(null));
}
// phone photos are large: scale to 1280px JPEG before sending
async function shrink(file){
  const img = await createImageBitmap(file);
  const s = Math.min(1, 1280 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return {type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.82).split(',')[1]};
}

const errorText = e => e instanceof Anthropic.AuthenticationError ? 'Your Claude API key was rejected. Check it in Settings.'
  : e instanceof Anthropic.PermissionDeniedError ? 'This API key can’t use that model.'
  : e instanceof Anthropic.RateLimitError ? 'Too many requests right now. Try again in a minute.'
  : e instanceof Anthropic.APIConnectionError ? 'Couldn’t reach Claude. Check your connection.'
  : e instanceof Anthropic.APIError ? `Claude API error ${e.status ?? ''}: ${e.message}`
  : 'Couldn’t reach Claude: ' + e.message;

// one photo + the food question (food.js aiPrompt) → Claude's reply text, for parseAIReply. Nothing is saved here.
export async function estimateFood(file, prompt){
  let img; try { img = await shrink(file); } catch { throw new Error('This photo can’t be read. Try another one.'); }
  const client = new Anthropic({apiKey: chatKey(), dangerouslyAllowBrowser: true});
  let msg;
  try {
    msg = await client.beta.messages.create({model: chatModel(), max_tokens: 8000,
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', output_config: {effort: 'medium'},
      messages: [{role: 'user', content: [{type: 'image', source: {type: 'base64', media_type: img.type, data: img.data}}, {type: 'text', text: prompt}]}]});
  } catch (e) { throw new Error(errorText(e)); }
  if (msg.stop_reason === 'refusal') throw new Error('Claude declined this photo. Try another one.');
  return msg.content.filter(b => b.type === 'text').map(b => b.text).join('\n');
}

async function submit(){
  const text = ui.input.value.trim();
  if (busy || (!text && !photo)) return;
  if (!chatKey()){ bubble('act err', 'Add your Claude API key in Settings → ✨ Ask Claude first.'); return; }
  const content = [{type: 'text', text: stateBlock(ctxRef)}];
  if (photo) content.push({type: 'image', source: {type: 'base64', media_type: photo.type, data: photo.data}});
  content.push({type: 'text', text: text || 'Log this meal.'});
  bubble('m u', (photo ? `<img src="data:${photo.type};base64,${photo.data}" alt="">` : '') + esc(text));
  ui.input.value = ''; ui.input.style.height = 'auto'; setPhoto(null);
  history.push({role: 'user', content});
  await run();
}

async function run(){
  busy = true; ui.send.disabled = true;
  const client = new Anthropic({apiKey: chatKey(), dangerouslyAllowBrowser: true});
  const runner = makeRunner(ctxRef);
  try {
    for (let step = 0; step < 8; step++){
      const typing = bubble('typing', 'Thinking…');
      let live = null;
      const stream = client.beta.messages.stream({
        model: chatModel(), max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
        output_config: {effort: 'medium'},
        system: [{type: 'text', text: SYSTEM, cache_control: {type: 'ephemeral'}}],
        tools: TOOLS, messages: history
      });
      stream.on('text', t => { if (!live){ typing.remove(); live = bubble('m a', ''); live._t = ''; } live._t += t; live.innerHTML = esc(live._t); ui.msgs.scrollTop = ui.msgs.scrollHeight; });
      const msg = await stream.finalMessage();
      typing.remove();
      history.push({role: 'assistant', content: msg.content});
      if (msg.stop_reason === 'refusal'){ bubble('act err', 'Claude declined this one. Try rephrasing.'); break; }
      if (msg.stop_reason === 'max_tokens'){ bubble('act err', 'The reply was cut off. Try a shorter request.'); break; }
      if (msg.stop_reason !== 'tool_use') break;
      const results = [];
      for (const b of msg.content.filter(b => b.type === 'tool_use')){
        try {
          if (!runner[b.name]) throw new Error('unknown tool');
          if (!b.input || typeof b.input !== 'object') throw new Error('INVALID_JSON: tool input could not be read');
          const out = await runner[b.name](b.input);
          bubble('act', '✓ ' + esc(out.split('. ')[0]));
          results.push({type: 'tool_result', tool_use_id: b.id, content: out});
        } catch (e) {
          bubble('act err', '⚠︎ ' + esc(e.message));
          results.push({type: 'tool_result', tool_use_id: b.id, content: e.message, is_error: true});
        }
      }
      history.push({role: 'user', content: results});
      ctxRef.render();
    }
  } catch (e) {
    ui.msgs.querySelector('.typing')?.remove();
    bubble('act err', esc(errorText(e)));
    // keep the conversation valid: drop the unanswered turn
    while (history.length && history.at(-1).role === 'user' && !history.at(-1).content.some?.(c => c.type === 'tool_result')) history.pop();
  } finally { busy = false; ui.send.disabled = false; }
}

export function openChat(ctx){
  ctxRef = ctx;
  if (!ui){ build(); hint(); }
  ui.d.showModal();
  setTimeout(() => ui.input.focus(), 60);
}

// exposed for tests
export { makeRunner, stateBlock, TOOLS };
