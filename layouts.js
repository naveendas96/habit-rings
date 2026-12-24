// The six Today layouts, the Appearance settings and the icons they use (docs/APPEARANCE.md).
// Presentation only: index.html works out the day once (todayModel) and owns every action. A layout decides where
// the rows go; the rows keep the same data-* hooks, so ticking, editing, snoozing and undo run the same handlers in
// every style. Nothing here reads or writes habits, food, sync or credentials except through ctx.

// Phosphor Icons, regular weight (MIT, see fonts/LICENSES.txt)
const ICONS = {
  sliders: 'M40,88H73a32,32,0,0,0,62,0h81a8,8,0,0,0,0-16H135a32,32,0,0,0-62,0H40a8,8,0,0,0,0,16Zm64-24A16,16,0,1,1,88,80,16,16,0,0,1,104,64ZM216,168H199a32,32,0,0,0-62,0H40a8,8,0,0,0,0,16h97a32,32,0,0,0,62,0h17a8,8,0,0,0,0-16Zm-48,24a16,16,0,1,1,16-16A16,16,0,0,1,168,192Z',
  plus: 'M224,128a8,8,0,0,1-8,8H136v80a8,8,0,0,1-16,0V136H40a8,8,0,0,1,0-16h80V40a8,8,0,0,1,16,0v80h80A8,8,0,0,1,224,128Z',
  sparkle: 'M197.58,129.06,146,110l-19-51.62a15.92,15.92,0,0,0-29.88,0L78,110l-51.62,19a15.92,15.92,0,0,0,0,29.88L78,178l19,51.62a15.92,15.92,0,0,0,29.88,0L146,178l51.62-19a15.92,15.92,0,0,0,0-29.88ZM137,164.22a8,8,0,0,0-4.74,4.74L112,223.85,91.78,169A8,8,0,0,0,87,164.22L32.15,144,87,123.78A8,8,0,0,0,91.78,119L112,64.15,132.22,119a8,8,0,0,0,4.74,4.74L191.85,144ZM144,40a8,8,0,0,1,8-8h16V16a8,8,0,0,1,16,0V32h16a8,8,0,0,1,0,16H184V64a8,8,0,0,1-16,0V48H152A8,8,0,0,1,144,40ZM248,88a8,8,0,0,1-8,8h-8v8a8,8,0,0,1-16,0V96h-8a8,8,0,0,1,0-16h8V72a8,8,0,0,1,16,0v8h8A8,8,0,0,1,248,88Z',
  sync: 'M224,128a96,96,0,0,1-94.71,96H128A95.38,95.38,0,0,1,62.1,197.8a8,8,0,0,1,11-11.63A80,80,0,1,0,71.43,71.39a3.07,3.07,0,0,1-.26.25L44.59,96H72a8,8,0,0,1,0,16H24a8,8,0,0,1-8-8V56a8,8,0,0,1,16,0V85.8L60.25,60A96,96,0,0,1,224,128Z',
  gear: 'M128,80a48,48,0,1,0,48,48A48.05,48.05,0,0,0,128,80Zm0,80a32,32,0,1,1,32-32A32,32,0,0,1,128,160Zm88-29.84q.06-2.16,0-4.32l14.92-18.64a8,8,0,0,0,1.48-7.06,107.21,107.21,0,0,0-10.88-26.25,8,8,0,0,0-6-3.93l-23.72-2.64q-1.48-1.56-3-3L186,40.54a8,8,0,0,0-3.94-6,107.71,107.71,0,0,0-26.25-10.87,8,8,0,0,0-7.06,1.49L130.16,40Q128,40,125.84,40L107.2,25.11a8,8,0,0,0-7.06-1.48A107.6,107.6,0,0,0,73.89,34.51a8,8,0,0,0-3.93,6L67.32,64.27q-1.56,1.49-3,3L40.54,70a8,8,0,0,0-6,3.94,107.71,107.71,0,0,0-10.87,26.25,8,8,0,0,0,1.49,7.06L40,125.84Q40,128,40,130.16L25.11,148.8a8,8,0,0,0-1.48,7.06,107.21,107.21,0,0,0,10.88,26.25,8,8,0,0,0,6,3.93l23.72,2.64q1.49,1.56,3,3L70,215.46a8,8,0,0,0,3.94,6,107.71,107.71,0,0,0,26.25,10.87,8,8,0,0,0,7.06-1.49L125.84,216q2.16.06,4.32,0l18.64,14.92a8,8,0,0,0,7.06,1.48,107.21,107.21,0,0,0,26.25-10.88,8,8,0,0,0,3.93-6l2.64-23.72q1.56-1.48,3-3L215.46,186a8,8,0,0,0,6-3.94,107.71,107.71,0,0,0,10.87-26.25,8,8,0,0,0-1.49-7.06Zm-16.1-6.5a73.93,73.93,0,0,1,0,8.68,8,8,0,0,0,1.74,5.48l14.19,17.73a91.57,91.57,0,0,1-6.23,15L187,173.11a8,8,0,0,0-5.1,2.64,74.11,74.11,0,0,1-6.14,6.14,8,8,0,0,0-2.64,5.1l-2.51,22.58a91.32,91.32,0,0,1-15,6.23l-17.74-14.19a8,8,0,0,0-5-1.75h-.48a73.93,73.93,0,0,1-8.68,0,8,8,0,0,0-5.48,1.74L100.45,215.8a91.57,91.57,0,0,1-15-6.23L82.89,187a8,8,0,0,0-2.64-5.1,74.11,74.11,0,0,1-6.14-6.14,8,8,0,0,0-5.1-2.64L46.43,170.6a91.32,91.32,0,0,1-6.23-15l14.19-17.74a8,8,0,0,0,1.74-5.48,73.93,73.93,0,0,1,0-8.68,8,8,0,0,0-1.74-5.48L40.2,100.45a91.57,91.57,0,0,1,6.23-15L69,82.89a8,8,0,0,0,5.1-2.64,74.11,74.11,0,0,1,6.14-6.14A8,8,0,0,0,82.89,69L85.4,46.43a91.32,91.32,0,0,1,15-6.23l17.74,14.19a8,8,0,0,0,5.48,1.74,73.93,73.93,0,0,1,8.68,0,8,8,0,0,0,5.48-1.74L155.55,40.2a91.57,91.57,0,0,1,15,6.23L173.11,69a8,8,0,0,0,2.64,5.1,74.11,74.11,0,0,1,6.14,6.14,8,8,0,0,0,5.1,2.64l22.58,2.51a91.32,91.32,0,0,1,6.23,15l-14.19,17.74A8,8,0,0,0,199.87,123.66Z',
  steps: 'M208.06,184H152a8,8,0,0,0-8,8v12a36,36,0,0,0,72.05,0V192A8,8,0,0,0,208.06,184Zm-8,20a20,20,0,0,1-40,0v-4h40ZM104,160h-56a8,8,0,0,0-8,8v12A36,36,0,0,0,112,180V168A8,8,0,0,0,104,160Zm-8,20a20,20,0,0,1-40,0v-4H96ZM76,16C64.36,16,53.07,26.31,44.2,45c-13.93,29.38-18.56,73,.29,96a8,8,0,0,0,6.2,2.93h50.55a8,8,0,0,0,6.2-2.93c18.85-23,14.22-66.65.29-96C98.85,26.31,87.57,16,76,16ZM97.15,128H54.78c-11.4-18.1-7.21-52.7,3.89-76.11C65.14,38.22,72.17,32,76,32s10.82,6.22,17.3,19.89C104.36,75.3,108.55,109.9,97.15,128Zm57.61,40h50.55a8,8,0,0,0,6.2-2.93c18.85-23,14.22-66.65.29-96C202.93,50.31,191.64,40,180,40s-22.89,10.31-31.77,29c-13.93,29.38-18.56,73,.29,96A8.05,8.05,0,0,0,154.76,168Zm8-92.11C169.22,62.22,176.25,56,180,56s10.82,6.22,17.29,19.89c11.1,23.41,15.29,58,3.9,76.11H158.85C147.45,133.9,151.64,99.3,162.74,75.89Z',
  food: 'M72,88V40a8,8,0,0,1,16,0V88a8,8,0,0,1-16,0ZM216,40V224a8,8,0,0,1-16,0V176H152a8,8,0,0,1-8-8,268.75,268.75,0,0,1,7.22-56.88c9.78-40.49,28.32-67.63,53.63-78.47A8,8,0,0,1,216,40ZM200,53.9c-32.17,24.57-38.47,84.42-39.7,106.1H200ZM119.89,38.69a8,8,0,1,0-15.78,2.63L112,88.63a32,32,0,0,1-64,0l7.88-47.31a8,8,0,1,0-15.78-2.63l-8,48A8.17,8.17,0,0,0,32,88a48.07,48.07,0,0,0,40,47.32V224a8,8,0,0,0,16,0V135.32A48.07,48.07,0,0,0,128,88a8.17,8.17,0,0,0-.11-1.31Z',
  workout: 'M248,120h-8V88a16,16,0,0,0-16-16H208V64a16,16,0,0,0-16-16H168a16,16,0,0,0-16,16v56H104V64A16,16,0,0,0,88,48H64A16,16,0,0,0,48,64v8H32A16,16,0,0,0,16,88v32H8a8,8,0,0,0,0,16h8v32a16,16,0,0,0,16,16H48v8a16,16,0,0,0,16,16H88a16,16,0,0,0,16-16V136h48v56a16,16,0,0,0,16,16h24a16,16,0,0,0,16-16v-8h16a16,16,0,0,0,16-16V136h8a8,8,0,0,0,0-16ZM32,168V88H48v80Zm56,24H64V64H88V192Zm104,0H168V64h24V175.82c0,.06,0,.12,0,.18s0,.12,0,.18V192Zm32-24H208V88h16Z',
  weight: 'M239.43,133l-32-80h0a8,8,0,0,0-9.16-4.84L136,62V40a8,8,0,0,0-16,0V65.58L54.26,80.19A8,8,0,0,0,48.57,85h0v.06L16.57,165a7.92,7.92,0,0,0-.57,3c0,23.31,24.54,32,40,32s40-8.69,40-32a7.92,7.92,0,0,0-.57-3L66.92,93.77,120,82V208H104a8,8,0,0,0,0,16h48a8,8,0,0,0,0-16H136V78.42L187,67.1,160.57,133a7.92,7.92,0,0,0-.57,3c0,23.31,24.54,32,40,32s40-8.69,40-32A7.92,7.92,0,0,0,239.43,133ZM56,184c-7.53,0-22.76-3.61-23.93-14.64L56,109.54l23.93,59.82C78.76,180.39,63.53,184,56,184Zm144-32c-7.53,0-22.76-3.61-23.93-14.64L200,77.54l23.93,59.82C222.76,148.39,207.53,152,200,152Z',
  streak: 'M215.79,118.17a8,8,0,0,0-5-5.66L153.18,90.9l14.66-73.33a8,8,0,0,0-13.69-7l-112,120a8,8,0,0,0,3,13l57.63,21.61L88.16,238.43a8,8,0,0,0,13.69,7l112-120A8,8,0,0,0,215.79,118.17ZM109.37,214l10.47-52.38a8,8,0,0,0-5-9.06L62,132.71l84.62-90.66L136.16,94.43a8,8,0,0,0,5,9.06l52.8,19.8Z',
  down: 'M213.66,101.66l-80,80a8,8,0,0,1-11.32,0l-80-80A8,8,0,0,1,53.66,90.34L128,164.69l74.34-74.35a8,8,0,0,1,11.32,11.32Z',
  clock: 'M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm0,192a88,88,0,1,1,88-88A88.1,88.1,0,0,1,128,216Zm64-88a8,8,0,0,1-8,8H128a8,8,0,0,1-8-8V72a8,8,0,0,1,16,0v48h48A8,8,0,0,1,192,128Z',
  night: 'M233.54,142.23a8,8,0,0,0-8-2,88.08,88.08,0,0,1-109.8-109.8,8,8,0,0,0-10-10,104.84,104.84,0,0,0-52.91,37A104,104,0,0,0,136,224a103.09,103.09,0,0,0,62.52-20.88,104.84,104.84,0,0,0,37-52.91A8,8,0,0,0,233.54,142.23ZM188.9,190.34A88,88,0,0,1,65.66,67.11a89,89,0,0,1,31.4-26A106,106,0,0,0,96,56,104.11,104.11,0,0,0,200,160a106,106,0,0,0,14.92-1.06A89,89,0,0,1,188.9,190.34Z',
  afternoon: 'M120,40V16a8,8,0,0,1,16,0V40a8,8,0,0,1-16,0Zm72,88a64,64,0,1,1-64-64A64.07,64.07,0,0,1,192,128Zm-16,0a48,48,0,1,0-48,48A48.05,48.05,0,0,0,176,128ZM58.34,69.66A8,8,0,0,0,69.66,58.34l-16-16A8,8,0,0,0,42.34,53.66Zm0,116.68-16,16a8,8,0,0,0,11.32,11.32l16-16a8,8,0,0,0-11.32-11.32ZM192,72a8,8,0,0,0,5.66-2.34l16-16a8,8,0,0,0-11.32-11.32l-16,16A8,8,0,0,0,192,72Zm5.66,114.34a8,8,0,0,0-11.32,11.32l16,16a8,8,0,0,0,11.32-11.32ZM48,128a8,8,0,0,0-8-8H16a8,8,0,0,0,0,16H40A8,8,0,0,0,48,128Zm80,80a8,8,0,0,0-8,8v24a8,8,0,0,0,16,0V216A8,8,0,0,0,128,208Zm112-88H216a8,8,0,0,0,0,16h24a8,8,0,0,0,0-16Z',
  morning: 'M240,152H199.55a73.54,73.54,0,0,0,.45-8,72,72,0,0,0-144,0,73.54,73.54,0,0,0,.45,8H16a8,8,0,0,0,0,16H240a8,8,0,0,0,0-16ZM72,144a56,56,0,1,1,111.41,8H72.59A56.13,56.13,0,0,1,72,144Zm144,56a8,8,0,0,1-8,8H48a8,8,0,0,1,0-16H208A8,8,0,0,1,216,200ZM72.84,43.58a8,8,0,0,1,14.32-7.16l8,16a8,8,0,0,1-14.32,7.16Zm-56,48.84a8,8,0,0,1,10.74-3.57l16,8a8,8,0,0,1-7.16,14.31l-16-8A8,8,0,0,1,16.84,92.42Zm192,15.16a8,8,0,0,1,3.58-10.73l16-8a8,8,0,1,1,7.16,14.31l-16,8a8,8,0,0,1-10.74-3.58Zm-48-55.16,8-16a8,8,0,0,1,14.32,7.16l-8,16a8,8,0,1,1-14.32-7.16Z',
  stats: 'M224,200h-8V40a8,8,0,0,0-8-8H152a8,8,0,0,0-8,8V80H96a8,8,0,0,0-8,8v40H48a8,8,0,0,0-8,8v64H32a8,8,0,0,0,0,16H224a8,8,0,0,0,0-16ZM160,48h40V200H160ZM104,96h40V200H104ZM56,144H88v56H56Z',
  log: 'M184,112a8,8,0,0,1-8,8H112a8,8,0,0,1,0-16h64A8,8,0,0,1,184,112Zm-8,24H112a8,8,0,0,0,0,16h64a8,8,0,0,0,0-16Zm48-88V208a16,16,0,0,1-16,16H48a16,16,0,0,1-16-16V48A16,16,0,0,1,48,32H208A16,16,0,0,1,224,48ZM48,208H72V48H48Zm160,0V48H88V208H208Z',
  check: 'M229.66,77.66l-128,128a8,8,0,0,1-11.32,0l-56-56a8,8,0,0,1,11.32-11.32L96,188.69,218.34,66.34a8,8,0,0,1,11.32,11.32Z',
  habits: 'M173.66,98.34a8,8,0,0,1,0,11.32l-56,56a8,8,0,0,1-11.32,0l-24-24a8,8,0,0,1,11.32-11.32L112,148.69l50.34-50.35A8,8,0,0,1,173.66,98.34ZM224,48V208a16,16,0,0,1-16,16H48a16,16,0,0,1-16-16V48A16,16,0,0,1,48,32H208A16,16,0,0,1,224,48ZM208,208V48H48V208H208Z',
  today: 'M221.87,83.16A104.1,104.1,0,1,1,195.67,49l22.67-22.68a8,8,0,0,1,11.32,11.32l-96,96a8,8,0,0,1-11.32-11.32l27.72-27.72a40,40,0,1,0,17.87,31.09,8,8,0,1,1,16-.9,56,56,0,1,1-22.38-41.65L184.3,60.39a87.88,87.88,0,1,0,23.13,29.67,8,8,0,0,1,14.44-6.9Z'
};
export const icon = (n, cls = '') => `<svg class="ph ${cls}" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false"><path d="${ICONS[n]}"/></svg>`;
const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

// illustrations by meaning (the habit's name and emoji), never by its id
const ART = [
  ['art/shoe.webp', /\b(walk|walking|steps?|run|running|jog|hike|gym|workout|exercise|training|cardio)\b|🚶|🏃|🏋|👟|🥾/iu],
  ['art/books.webp', /\b(read|reading|books?|pages|study|learn|journal|write|writing)\b|📖|📚|📓|📕|✍/iu],
  ['art/bottle.webp', /\b(vitamins?|magnesium|omega|creatine|supplements?|pills?|tablets?|capsules?|medicine|zinc)\b|💊/iu],
];
export const artFor = h => /\b(grocery|errands?|dry run)\b/i.test(h.name) ? null : ART.find(([, re]) => re.test(`${h.icon || ''} ${h.name}`))?.[0] || null;

export function createLayouts(ctx){
  const {$, esc, L} = ctx;                       // L = window.HRLook
  const ui = {day: null, part: 'auto', cat: null, show: 'left', open: {}};    // what is unfolded: kept while the app is open
  const active = () => L.look.layout !== 'classic';
  const n = x => Math.round(x).toLocaleString();
  const pct = m => m.stats.total ? Math.round(m.stats.pct * 100) + '%' : '—';
  const doneText = m => m.stats.total ? `${m.stats.done} of ${m.stats.total} done` : m.rest ? 'Rest day, all nice to have' : 'Nothing scheduled';
  const isMain = s => s.kind === 'routine';
  const isExtra = s => s.kind === 'goal' || s.kind === 'bonus';
  const left = s => s.rows.filter(r => !r.done);

  /* ---------- pieces every layout shares ---------- */
  function row(r, m, o = {}){
    const h = r.h, art = o.art && L.look.art ? artFor(h) : null;
    const pic = art ? `<span class="hart"><img src="${art}" alt="" loading="lazy" width="88" height="88"></span>` : `<span class="hicon" aria-hidden="true">${esc(h.icon || r.cat.icon || '•')}</span>`;
    const hook = `data-id="${esc(h.id)}"${r.due ? ` data-due="${r.due}"` : ''}`;
    return `<div class="habit${r.done ? ' done' : ''}${m.future ? ' locked' : ''}" ${hook} style="--c:${ctx.col(r.cat)}">
      <button type="button" class="check" role="checkbox" aria-checked="${r.done}" aria-label="${esc(h.name)}"${m.future ? ' aria-disabled="true"' : ''}><i>${TICK}</i></button>
      ${o.time ? `<span class="htime">${esc(r.time || '')}</span>` : ''}${pic}
      <span class="hname"><b>${esc(h.name)}</b><small>${o.time ? r.subNoTime : r.sub}</small></span>
      <button type="button" class="more" data-${r.menu}="${esc(h.id)}" aria-label="${r.menu === 'edit' ? 'Edit' : 'Options for'} ${esc(h.name)}">⋯</button></div>`;
  }
  const list = (rows, m, o) => `<div class="card list">${rows.map(r => row(r, m, o)).join('')}</div>`;
  const isOpen = (k, def) => ui.open[k] ?? def;
  const fold = (k, def, head, right, body, cls = '') => `<details class="fold ${cls}" data-k="${k}"${isOpen(k, def) ? ' open' : ''}>
    <summary><span class="ft">${head}</span><span class="fr">${right}</span>${icon('down', 'car')}</summary>${body}</details>`;
  const head = (title, right = '') => `<div class="ghead"><h2>${title}</h2>${right}</div>`;
  const partIcon = s => ICONS[s.id] && s.plainIcon ? icon(s.id) : `<span aria-hidden="true">${esc(s.icon)}</span>`;
  // recurring tasks are never hidden behind a filter: open ones come first in every layout
  function dueBlock(m, o){
    const s = m.sections.find(x => x.kind === 'due'); if (!s || !left(s).length) return '';
    return `<section class="group due">${head('📌 Due', `<small>${left(s).length} open</small>`)}${list(left(s), m, o)}</section>`;
  }
  // weekly/monthly goals and nice-to-have habits: below, open by themselves when there is nothing else that day
  function extras(m, o){
    const alone = !m.sections.some(isMain);
    return m.sections.filter(isExtra).map(s => fold(s.id, alone, `${partIcon(s)} ${esc(s.name)}`, esc(s.right), list(s.rows, m, o))).join('');
  }
  function completed(m, o, filter = () => true){
    const rows = m.sections.filter(s => !isExtra(s)).flatMap(s => s.rows.filter(r => r.done && filter(r)));
    return rows.length ? fold('done', false, `${icon('check')} Completed`, rows.length, list(rows, m, o), 'drawer') : '';
  }
  const partNow = m => ui.part !== 'auto' && (ui.part === 'all' || m.sections.some(s => isMain(s) && s.id === ui.part)) ? ui.part : m.next || 'all';
  function picker(m, only = () => true, label = 'Routine'){
    const now = partNow(m), secs = m.sections.filter(s => isMain(s) && only(s));
    const opts = secs.map(s => `<option value="${esc(s.id)}"${s.id === now ? ' selected' : ''}>${esc(s.name)} ${s.done}/${s.rows.length}</option>`);
    const lost = now !== 'all' && !secs.some(s => s.id === now);
    return `<label class="pick${lost ? '' : ' on'}"><span class="vh">${label}</span><select data-lay="part">${lost ? `<option value="" selected disabled>More</option>` : ''}${opts.join('')}<option value="all"${now === 'all' ? ' selected' : ''}>All routines</option></select>${icon('down')}</label>`;
  }
  // open habits that must not wait behind the routine you are in: the ones without a time, and what earlier routines left
  function alsoOpen(m){
    const main = m.sections.filter(isMain), at = main.findIndex(s => s.id === m.next);
    return main.filter((s, i) => s.id !== m.next && left(s).length && (s.id === 'anytime' || i < at));
  }
  // the chosen routine's open habits (or every routine's)
  function upNext(m, o, filter = () => true){
    const now = partNow(m), secs = m.sections.filter(s => isMain(s) && (now === 'all' || s.id === now));
    if (!secs.length) return '';
    const also = ui.part === 'auto' && now !== 'all' ? alsoOpen(m) : [];       // a routine picked by hand shows only itself
    const shown = [...secs, ...also].map(s => ({s, rows: left(s).filter(filter)})).filter(x => x.rows.length);
    if (!shown.length){
      const all = m.stats.total && m.stats.done === m.stats.total;
      return `<div class="card alldone">${icon('check')}<span><b>${all ? 'Everything is done' : `${now === 'all' ? 'Nothing left here' : esc(secs[0].name) + ' is done'}`}</b><small>${all ? 'All rings closed.' : 'Pick another routine to see what is left.'}</small></span></div>`;
    }
    return shown.map(({s, rows}) => `${now === 'all' || also.includes(s) ? `<h3 class="subh">${partIcon(s)} ${esc(s.name)} <small>${s.done}/${s.rows.length}</small></h3>` : ''}${list(rows, m, o)}`).join('');
  }
  const empty = m => m.sections.length ? '' : `<div class="card empty">Nothing scheduled for this day.<br>Tap <b>+</b> or ask your AI to add habits.</div>`;

  /* ---------- measurements: only what is really there; a missing one says so ---------- */
  const bar = (p, cls = '') => `<span class="pbar ${cls}" aria-hidden="true"><i style="width:${Math.round(Math.max(0, Math.min(1, p)) * 100)}%"></i></span>`;
  function measure(k){
    const d = ctx.measures();
    if (k === 'steps') return {to: 'log', big: d.steps == null ? '–' : n(d.steps), small: d.steps == null ? 'No steps yet' : d.stepGoal ? `of ${n(d.stepGoal)}` : 'steps', p: d.steps != null && d.stepGoal ? d.steps / d.stepGoal : null, week: d.stepWeek};
    if (k === 'protein') return {to: 'food', big: n(d.food.protein), unit: d.targets.protein ? `/ ${n(d.targets.protein)} g` : 'g', small: d.targets.protein ? (d.food.protein >= d.targets.protein ? 'Target met' : `${n(d.targets.protein - d.food.protein)} g to go`) : 'No target set', p: d.targets.protein ? d.food.protein / d.targets.protein : null};
    if (k === 'calories') return {to: 'food', big: n(d.food.kcal), unit: 'kcal', small: d.targets.kcal ? (d.food.kcal <= d.targets.kcal ? `${n(d.targets.kcal - d.food.kcal)} left of ${n(d.targets.kcal)}` : `${n(d.food.kcal - d.targets.kcal)} over ${n(d.targets.kcal)}`) : 'No target set', p: d.targets.kcal ? d.food.kcal / d.targets.kcal : null};
    if (k === 'weight') return {to: 'food#weightBox', big: d.weight ? String(d.weight.kg) : '–', unit: d.weight ? 'kg' : '', small: d.weight ? d.weight.when : 'No weigh-in yet', p: null};
    if (k === 'workout') return {to: 'log#workoutBox', big: String(d.sets || d.cardio || '–'), unit: d.sets ? (d.sets === 1 ? 'set' : 'sets') : d.cardio ? 'min' : '', small: d.sets ? d.workout : d.cardio ? 'Cardio' : 'No workout logged', p: null};
    return {to: 'stats', big: String(d.streak.n), unit: d.streak.n === 1 ? 'day' : 'days', small: d.streak.n ? d.streak.name : 'No streak yet', p: null};
  }
  const spark = w => { const top = Math.max(1, ...w.map(x => x || 0)); return `<span class="spark" aria-hidden="true">${w.map(x => `<i style="height:${x ? Math.max(12, Math.round(x / top * 100)) : 6}%"${x ? '' : ' class="none"'}></i>`).join('')}</span>`; };
  function tile(k, i){
    const t = measure(k), name = L.TILES[k];
    return `<button type="button" class="tile t${i}" data-goto="${t.to}" aria-label="${esc(`${name}: ${t.big} ${t.unit || ''} ${t.small}. Open`)}">
      <span class="tl">${icon({protein: 'food', calories: 'food'}[k] || k)}${name}</span><span class="tv"><b>${esc(t.big)}</b>${t.unit ? ` <small>${esc(t.unit)}</small>` : ''}</span>
      <small class="ts">${esc(t.small)}</small>${k === 'steps' && t.week.some(Boolean) ? spark(t.week) : t.p != null ? bar(t.p) : ''}</button>`;
  }
  const stepsLine = () => { const t = measure('steps'); if (t.big === '–') return '';
    return `<button type="button" class="stepline" data-goto="log">${icon('steps')}<span><b>${t.big}</b> <small>${t.small === 'steps' ? 'steps' : t.small + ' steps'}</small>${t.p != null ? bar(t.p) : ''}</span></button>`; };

  /* ---------- the layouts: {top, side, center, mid} = summary (repainted on every tick), groups = the lists ---------- */
  const big = m => `<b class="big">${pct(m)}</b><span class="of">${doneText(m)}</span>`;
  const VIEWS = {
    bento: {
      summary: m => ({side: `<b class="hd">Habits</b><span class="of">${doneText(m)}</span>`, mid: L.look.tiles.map(tile).join('')}),
      groups: m => dueBlock(m) + (m.sections.some(isMain) ? `<section class="group">${head('Up next', picker(m))}${upNext(m)}</section>` : '') + extras(m) + completed(m) + empty(m),
    },
    pulse: {
      summary: m => { const t = measure('steps'); return {side: big(m), center: t.big === '–' ? '' : `${icon('steps')}<b>${t.big}</b><span>${t.small}</span>`}; },
      groups: m => {
        const f = r => !ui.cat || r.cat.id === ui.cat, now = partNow(m), s = m.sections.find(x => x.id === now);
        const name = ui.cat && ctx.cat(ui.cat).name;
        return dueBlock(m) + (m.sections.some(isMain) ? `<section class="group">${head(s ? `${partIcon(s)} ${esc(s.name)}` : 'All routines', picker(m))}
          ${ui.cat ? `<button type="button" class="chipx" data-lay="cat" data-v="">Only ${esc(name)} <span aria-hidden="true">✕</span><span class="vh">: show every category</span></button>` : ''}${upNext(m, {}, f)}</section>` : '') + extras(m) + completed(m, {}, f) + empty(m);
      },
    },
    zen: {
      summary: m => ({side: `<b class="hd">${doneText(m)}</b><span class="of">${m.stats.total ? pct(m) + ' complete' : ''}</span>`, mid: stepsLine()}),
      groups: m => { const also = alsoOpen(m); return `<div class="timeline">${m.sections.map(s => {
        const rest = left(s).length, full = !rest && !isExtra(s);
        const now = s.kind === 'due' ? rest > 0 : isMain(s) ? s.id === m.next : !m.sections.some(isMain);
        return fold(s.id, now || also.includes(s), `<span class="node">${partIcon(s)}</span><span class="nm">${esc(s.name)}</span>`, `${isExtra(s) ? esc(s.right) : `${s.done}/${s.rows.length}`}${full ? `<i class="ok">${TICK}</i>` : ''}`, list(s.rows, m, {time: true}), (now ? 'now' : '') + (full ? ' full' : ''));
      }).join('')}</div>` + empty(m) + (L.look.art ? '<img class="land" src="art/zen.webp" alt="" loading="lazy" width="900" height="298">' : ''); },
    },
    journey: {
      summary: m => ({top: `<div class="scene" aria-hidden="true">${L.look.art ? '<img src="art/coast.webp" alt="" decoding="async">' : ''}</div>`,
        side: `<b class="hd">${doneText(m)}</b><span class="of">${pct(m)}</span>`}),
      groups: m => {
        const main = m.sections.filter(isMain), at = Math.max(0, main.findIndex(s => s.id === m.next));
        const also = alsoOpen(m), first = main.length ? [main[at], ...also] : [];
        const rows = [...first, ...main.filter(s => !first.includes(s))].flatMap(s => left(s).map(r => ({...r, s})));      // the routine you are in, what is also open now, then later routines
        const due = first.reduce((k, s) => k + left(s).length, 0);
        const f = m.future ? null : rows[0], rest = f ? rows.slice(1) : rows, cut = Math.max(3, due - (f ? 1 : 0)), later = rest.slice(0, cut), more = rest.slice(cut);
        const feat = f ? `<section class="feature" aria-label="Up next"><p class="kick">Up next · ${esc(f.time || f.s.name)}</p>
            <div class="fhead"><h2>${f.h.icon ? `<span aria-hidden="true">${esc(f.h.icon)}</span> ` : ''}${esc(f.h.name)}</h2><button type="button" class="more" data-${f.menu}="${esc(f.id)}" aria-label="Options for ${esc(f.h.name)}">⋯</button></div>
            <p class="fsub">${f.subNoTime}</p>
            <div class="fbtns"><button type="button" class="cta" data-tick="${esc(f.id)}">${icon('check')} Mark as done</button>
            ${f.canSnooze ? `<button type="button" class="snooze" data-more="${esc(f.id)}" aria-label="Snooze ${esc(f.h.name)}">${icon('clock')}</button>` : ''}</div></section>`
          : m.stats.total && !rows.length ? `<section class="feature"><p class="kick">${m.stats.done} of ${m.stats.total}</p><div class="fhead"><h2>All done for the day</h2></div><p class="fsub">Every ring is closed.</p></section>` : '';
        const o = {time: true};
        return feat + dueBlock(m, o) + (later.length ? `<section class="group">${head(f ? 'Later' : 'Planned')}${list(later, m, o)}</section>` : '')
          + (more.length ? fold('day', false, 'Full day', `${more.length} more`, list(more, m, o)) : '') + extras(m, o) + completed(m, o) + empty(m);
      },
    },
    aura: {
      summary: m => { const t = measure('steps'); return {side: big(m), mid: `<button type="button" class="stepbox" data-goto="log">${icon('steps')}<b>${t.big}</b><small>${t.big === '–' ? 'No steps yet' : 'Steps'}</small></button>`}; },
      groups: m => {
        const now = partNow(m), main = m.sections.filter(isMain), first = main.filter(s => ['morning', 'afternoon', 'evening'].includes(s.id)), o = {art: true};
        const seg = main.length ? `<div class="routines"><div class="rseg" role="group" aria-label="Routine">${first.map(s => `<button type="button" data-lay="part" data-v="${s.id}" aria-pressed="${s.id === now}">${left(s).length ? '' : icon('check')}${esc(s.name)}</button>`).join('')}</div>${picker(m, s => !first.includes(s), 'More routines')}</div>` : '';
        return seg + dueBlock(m, o) + (main.length ? `<section class="group pastel">${upNext(m, o)}</section>` : '') + `<div class="pastel">${extras(m, o)}${completed(m, o)}</div>` + empty(m);
      },
    },
    mono: {
      summary: m => { const t = m.stats.total, w = ctx.weekPct();
        const seg = t ? t <= 30 ? Array.from({length: t}, (_, i) => `<i${i < m.stats.done ? ' class="on"' : ''}></i>`).join('') : `<i class="on" style="flex:${m.stats.done || .001}"></i><i style="flex:${t - m.stats.done || .001}"></i>` : '';
        return {top: `<div class="total"><button type="button" class="tot" data-lay="rings" aria-label="${pct(m)}, ${doneText(m)}. Show the rings by category"><b class="big">${pct(m)}</b></button>
          <div class="tr"><b>${doneText(m)}</b>${t ? `<span class="lf">${t - m.stats.done} left</span>` : ''}<span class="wk">Week so far: ${w}</span></div></div>
          ${seg ? `<div class="segs" aria-hidden="true">${seg}</div>` : ''}<button type="button" class="rlink" data-lay="rings">${icon('today')} Rings by category</button>`}; },
      groups: m => {
        const main = m.sections.filter(isMain), t = m.stats, o = {time: true}, keep = r => ui.show === 'all' || (ui.show === 'done') === r.done;
        const tabs = [['left', 'Remaining', t.total - t.done], ['done', 'Done', t.done], ['all', 'All', t.total]];
        const block = s => { const rows = s.rows.filter(keep); return rows.length ? `<h3 class="subh">${esc(s.name)}</h3>${list(rows, m, o)}` : ''; };
        const body = main.map(block).join('');
        return (main.length ? `<div class="mtabs" role="group" aria-label="Show">${tabs.map(([v, l, c]) => `<button type="button" data-lay="show" data-v="${v}" aria-pressed="${ui.show === v}">${l} <span>${c}</span></button>`).join('')}</div>` : '')
          + (ui.show === 'done' ? '' : dueBlock(m, o)) + (body || (main.length ? `<p class="none">${ui.show === 'done' ? 'Nothing ticked yet.' : 'Nothing left. All rings closed.'}</p>` : ''))
          + (ui.show === 'left' ? '' : m.sections.filter(s => s.kind === 'due').map(s => ({...s, name: 'Due · done', rows: s.rows.filter(r => r.done)})).map(block).join('')) + extras(m, o) + empty(m);
      },
    },
  };

  // keep the keyboard where it was when the lists are redrawn (a finished row may have moved to Completed)
  function keepFocus(box, fn){
    const a = document.activeElement, rowsOf = () => [...box.querySelectorAll('.habit')].filter(x => !x.closest('details:not([open])'));
    if (!a || !box.contains(a)) return fn();
    const r = a.closest('.habit'), at = r ? rowsOf().indexOf(r) : -1, part = a.classList.contains('more') ? '.more' : '.check';
    const d = a.dataset, sel = r ? null : d.tick ? '[data-tick]' : d.ui ? `[data-lay="${d.ui}"]${d.v != null ? `[data-v="${CSS.escape(d.v)}"]` : ''}` : a.tagName === 'SUMMARY' ? `[data-k="${a.parentElement.dataset.k}"]>summary` : d.more ? '[data-more]' : null;
    fn();
    let to = sel && box.querySelector(sel);
    if (r){ const rows = rowsOf(); const same = rows.find(x => x.dataset.id === r.dataset.id && x.dataset.due === r.dataset.due) || rows[Math.min(at, rows.length - 1)]; to = same && (same.querySelector(part) || same); }
    to?.focus({preventScroll: true});
  }
  const put = (id, html) => { const el = $(id); if (el._html !== html){ el.innerHTML = html; el._html = html; } };
  function clear(){ for (const id of ['#todayTop', '#todayMid', '#ringSide', '#ringCenter']) put(id, ''); }
  function summary(m){
    const v = VIEWS[L.look.layout].summary(m);
    put('#todayTop', v.top || ''); put('#ringSide', v.side || ''); put('#ringCenter', v.center || ''); put('#todayMid', v.mid || '');
  }
  function today(m){
    if (ui.day !== m.sel) Object.assign(ui, {day: m.sel, part: 'auto', cat: null, show: 'left', open: {}});
    if (ui.cat && !m.stats.by[ui.cat]) ui.cat = null;
    summary(m);
    keepFocus($('#groups'), () => { $('#groups').innerHTML = VIEWS[L.look.layout].groups(m); });
    document.querySelectorAll('#legend [data-v]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === ui.cat));
  }
  function openRings(){
    $('#ringBig').innerHTML = `<svg viewBox="0 0 220 220" aria-hidden="true">${$('#rings').innerHTML}</svg><div class="center"><b>${esc($('#pct').textContent)}</b><span>${esc($('#pctSub').textContent)}</span></div>`;
    $('#ringBig').querySelectorAll('.arc').forEach(a => { a.style.strokeDashoffset = a.dataset.to; });
    $('#ringList').innerHTML = $('#legend').innerHTML ? [...$('#legend').children].map(x => `<div class="hrow">${x.innerHTML}</div>`).join('') : '<div class="empty">No rings on this day.</div>';
    $('#ringSheet').showModal();
  }
  // taps on the layouts' own controls; anything else is left to the app's handlers
  function onToday(e){
    const s = e.target.closest('summary');
    if (s){ const d = s.parentElement; ui.open[d.dataset.k] = !d.open; return false; }      // the browser opens and closes it
    const b = e.target.closest('button[data-lay]'); if (!b) return false;
    const v = b.dataset.v;
    if (b.dataset.lay === 'rings') openRings();
    else { if (b.dataset.lay === 'part') ui.part = v; if (b.dataset.lay === 'show') ui.show = v; if (b.dataset.lay === 'cat') ui.cat = v && v !== ui.cat ? v : null; ctx.repaint(); }
    return true;
  }
  $('#view-today').addEventListener('change', e => { if (e.target.dataset.lay === 'part'){ ui.part = e.target.value; ctx.repaint(); } });

  /* ---------- header and tab bar: same buttons, Phosphor icons ---------- */
  const ICON_OF = {'#syncBtn': 'sync', '#chatBtn': 'sparkle', '#addBtn': 'plus', '#lookBtn': 'sliders'};
  const TAB_ICON = {today: 'today', food: 'food', log: 'log', habits: 'habits', stats: 'stats', settings: 'gear'};
  const was = new Map();
  function dress(){
    const on = active(), set = (el, html) => { if (!was.has(el)) was.set(el, el.innerHTML); el.innerHTML = on ? html : was.get(el); };
    for (const [id, i] of Object.entries(ICON_OF)) set($(id), icon(i));
    document.querySelectorAll('.tab').forEach(t => set(t, `${icon(TAB_ICON[t.dataset.view])}<span>${t.dataset.view === 'stats' ? 'Stats' : t.dataset.view[0].toUpperCase() + t.dataset.view.slice(1)}</span>`));
    if (!on) clear();
    $('#lookBar').hidden = !L.drafting;
    document.body.classList.toggle('drafting', L.drafting);
    if (L.drafting) $('#lookBarText').innerHTML = `Previewing <b>${L.LAYOUTS[L.look.layout].name}</b>`;
  }

  /* ---------- Settings → Appearance ---------- */
  function mini(id){
    const p = L.LAYOUTS[id].paper[L.isDark() ? 1 : 0], dk = L.isDark(), ink = dk ? '#ffffff' : '#1a1a22', card = dk ? '#ffffff22' : '#ffffff';
    const A = {bento: ['#0b59ea', '#8cb5ff'], pulse: ['#486507', '#c7fa32'], zen: ['#295835', '#a2dca7'], journey: ['#823449', '#ffb489'], aura: ['#532454', '#eab1ff'], mono: ['#eb490b', '#ff7949'], classic: ['#ff375f', '#ff375f']}[id][dk ? 1 : 0];
    const r = (x, y, w, h, f, rx = 3, op = 1) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${f}" fill-opacity="${op}"/>`;
    const ring = (x, y, s) => [0, 1, 2].slice(0, s > 9 ? 3 : 2).map(i => `<circle cx="${x}" cy="${y}" r="${s - i * 4}" fill="none" stroke="${A}" stroke-opacity="${1 - i * .28}" stroke-width="2.6" stroke-dasharray="${(s - i * 4) * 4.7} 99" transform="rotate(-90 ${x} ${y})"/>`).join('');
    const lines = (y, k, h, f = card) => Array.from({length: k}, (_, i) => r(8, y + i * (h + 3), 64, h, f)).join('');
    const body = {
      bento: r(8, 18, 34, 36, A, 6, .2) + ring(25, 36, 13) + r(45, 18, 27, 16.5, '#f5b83d', 5, .45) + r(45, 37.5, 27, 16.5, '#ff8a5c', 5, .45) + lines(60, 3, 9),
      pulse: ring(27, 38, 17) + r(50, 26, 22, 8, ink, 2, .85) + r(50, 38, 18, 3, ink, 1.5, .4) + r(50, 44, 18, 3, ink, 1.5, .4) + lines(62, 3, 9, dk ? '#ffffff22' : '#ffffff'),
      zen: ring(18, 27, 9) + r(33, 23, 32, 4, ink, 2, .6) + r(13.5, 42, 1, 44, ink, 0, .3) + [44, 56, 68, 80].map((y, i) => `<circle cx="14" cy="${y + 2}" r="3" fill="${A}"/>` + r(24, y, i === 1 ? 44 : 34, 4, ink, 2, i === 1 ? .8 : .4)).join(''),
      journey: `<path d="M0 0h80v44H0z" fill="#7b3f78"/><circle cx="58" cy="28" r="8" fill="#ffb070"/><path d="M0 40q30-16 80 0v8H0z" fill="#3a1c40"/>` + r(0, 44, 80, 56, p, 7) + r(8, 52, 40, 5, ink, 2, .85) + r(8, 62, 64, 10, A, 4) + r(8, 78, 50, 3, ink, 1.5, .4) + r(8, 86, 50, 3, ink, 1.5, .4),
      aura: ring(18, 27, 9) + r(33, 23, 24, 5, ink, 2, .7) + r(8, 42, 64, 7, A, 3.5, .25) + r(8, 42, 22, 7, A, 3.5) + r(8, 53, 64, 12, '#9fdca0', 5, .6) + r(8, 68, 64, 12, '#f6d56a', 5, .6) + r(8, 83, 64, 12, '#c9a4f2', 5, .6),
      mono: r(8, 18, 38, 14, ink, 1, .9) + Array.from({length: 8}, (_, i) => r(8 + i * 8, 38, 7, 5, i < 5 ? A : ink, 0, i < 5 ? 1 : .2)).join('') + [54, 66, 78].map(y => r(8, y, 10, 3, ink, 0, .8) + r(24, y, 32, 3, ink, 0, .8) + r(8, y + 7, 64, .7, ink, 0, .3)).join(''),
      classic: r(8, 16, 64, 38, card, 6) + ring(40, 35, 14) + lines(60, 3, 9),
    }[id];
    return `<svg viewBox="0 0 80 100" aria-hidden="true"><rect width="80" height="100" fill="${p}"/>${id === 'journey' ? body + r(8, 7, 22, 5, '#ffffff', 2, .9) : r(8, 7, 22, 5, ink, 2, .85) + body}</svg>`;
  }
  const seg = (k, opts, now, label) => `<div class="seg" role="group" aria-label="${label}">${opts.map(([v, t]) => `<button type="button" data-look="${k}" data-v="${v}" class="${v === now ? 'on' : ''}" aria-pressed="${v === now}">${t}</button>`).join('')}</div>`;
  function section(){
    const p = L.look, tiles = p.tiles, dk = L.isDark() ? 2 : 1;
    const pick = i => `<div class="lfield"><label class="k" for="tile${i}">${i ? 'Lower tile' : 'Upper tile'}</label><select id="tile${i}" data-look="tile" data-i="${i}"><option value="">Hidden</option>${Object.entries(L.TILES).map(([v, t]) => `<option value="${v}"${tiles[i] === v ? ' selected' : ''}>${t}</option>`).join('')}</select></div>`;
    const looks = Object.entries(L.LAYOUTS).map(([id, x]) => `<button type="button" class="lookcard${id === p.layout ? ' on' : ''}" data-look="layout" data-v="${id}" aria-pressed="${id === p.layout}">
        <span class="mini">${mini(id)}</span><b>${x.name}</b><small>${x.text}</small>${x.badge ? `<em>${x.badge}</em>` : ''}</button>`).join('');
    const pals = Object.entries(L.PALETTES).map(([id, x]) => `<button type="button" class="pal${id === p.palette ? ' on' : ''}" data-look="palette" data-v="${id}" aria-pressed="${id === p.palette}"><i style="${x[1] ? `background:${x[dk]}` : 'background:conic-gradient(#0b59ea,#eb490b,#295835,#532454,#0b59ea)'}"></i>${x[0]}</button>`).join('');
    const presets = [...L.STARTERS.map(x => ({...x, fixed: true})), ...L.presets];
    return `<h3>🎨 Appearance</h3>
      <div class="looks" role="group" aria-label="Layout">${looks}</div>
      <div class="card" style="margin-top:12px">${seg('mode', [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']], p.mode, 'Light or dark')}${seg('density', [['comfortable', 'Comfortable'], ['compact', 'Compact']], p.density, 'Density')}
        <div class="inline"><label class="grow" for="lookArt">Illustrations</label><input type="checkbox" class="switch" id="lookArt" data-look="art"${p.art ? ' checked' : ''}></div></div>
      <div class="flabel" style="margin-top:14px">Accent colour</div><div class="pals" role="group" aria-label="Accent colour">${pals}</div>
      <div class="flabel" style="margin-top:14px">Bento tiles</div><div class="card">${pick(0)}${pick(1)}
        <button type="button" class="addrow" data-look="swap">⇅ Swap the two tiles</button></div>
      <div class="flabel" style="margin-top:14px">Presets</div><div class="card">${presets.map(x => `<div class="lrow"><span class="grow"><b>${esc(x.name)}</b><small>${L.LAYOUTS[x.look.layout].name} · ${x.look.mode} · ${L.PALETTES[x.look.palette][0]}</small></span>
          <button type="button" class="linkbtn" data-look="usepreset" data-v="${esc(x.name)}" aria-label="Use ${esc(x.name)}">Use</button>${x.fixed ? '' : `<button type="button" class="x" data-look="delpreset" data-v="${esc(x.name)}" aria-label="Remove ${esc(x.name)}">✕</button>`}</div>`).join('')}
        <button type="button" class="addrow" data-look="savepreset">＋ Save this look as a preset</button></div>
      <button type="button" class="danger resume" data-look="reset" style="margin-top:12px">Go back to Classic</button>
      <p class="note">Tap to try a look, then Apply. It changes how this device looks and nothing else: habits, food, sync and your ring style stay as they are.</p>`;
  }
  function paintSection(){
    const el = document.getElementById('appearance'); if (!el) return;
    const a = document.activeElement, d = el.contains(a) ? a.dataset : null;
    const back = d?.look ? `[data-look="${d.look}"]${d.v != null ? `[data-v="${CSS.escape(d.v)}"]` : ''}${d.i ? `[data-i="${d.i}"]` : ''}` : null;
    el.innerHTML = section();
    if (back) el.querySelector(back)?.focus({preventScroll: true});
  }
  function arrange(){            // the same sections, grouped by purpose; Classic keeps the order it always had
    const box = $('#view-settings'), secs = [...box.querySelectorAll(':scope > [data-g]')];
    secs.forEach((s, i) => { s.dataset.o ??= i; });
    box.querySelectorAll(':scope > .sgroup, :scope > .sjump').forEach(x => x.remove());
    if (!active()){ secs.sort((a, b) => a.dataset.o - b.dataset.o).forEach(s => box.append(s)); return; }
    const groups = [['look', 'Appearance'], ['plan', 'Daily plan'], ['apps', 'Connected apps'], ['data', 'Data']];
    box.insertAdjacentHTML('afterbegin', `<nav class="sjump" aria-label="Settings sections">${groups.map(([g, t]) => `<button type="button" data-look="jump" data-v="${g}">${t}</button>`).join('')}</nav>`);
    for (const [g, t] of groups){
      box.insertAdjacentHTML('beforeend', `<h2 class="sgroup" id="set-${g}" tabindex="-1">${t}</h2>`);
      secs.filter(s => s.dataset.g === g).sort((a, b) => a.dataset.o - b.dataset.o).forEach(s => box.append(s));
    }
  }
  function onSettings(e){
    const t = e.target.closest('[data-look]'); if (!t) return false;
    const k = t.dataset.look, v = t.dataset.v, field = t.matches('input,select');
    if (field !== (e.type === 'change')) return true;
    const tiles = L.look.tiles;
    if (k === 'layout' || k === 'mode' || k === 'palette' || k === 'density') L.preview({[k]: v});
    else if (k === 'art') L.preview({art: t.checked});
    else if (k === 'swap') L.preview({tiles: [...tiles].reverse()});
    else if (k === 'tile'){                                             // choosing the other tile's metric swaps them: never two of the same
      const i = +t.dataset.i, next = [tiles[0], tiles[1]], new_ = t.value || undefined;
      if (new_ && next[1 - i] === new_) next[1 - i] = next[i];
      next[i] = new_; L.preview({tiles: next.filter(Boolean)});
    }
    else if (k === 'jump') document.getElementById('set-' + v)?.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
    else if (k === 'usepreset') L.preview([...L.STARTERS, ...L.presets].find(x => x.name === v).look);
    else if (k === 'delpreset'){ if (confirm(`Remove the preset “${v}”?`)){ if (!L.removePreset(v)) ctx.toast('Not saved: this device’s storage is full'); paintSection(); } }
    else if (k === 'savepreset'){ const name = prompt('Name this look:', `${L.LAYOUTS[L.look.layout].name} ${L.look.mode}`)?.trim();
      if (name){ if ([...L.STARTERS].some(x => x.name === name)) ctx.toast('That name is taken'); else { ctx.toast(L.savePreset(name) ? `Preset “${name}” saved` : 'Not saved: this device’s storage is full'); paintSection(); } } }
    else if (k === 'reset') L.preview(L.CLASSIC);
    return true;
  }
  $('#lookBar').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'lookCancel'){ L.cancel(); ctx.toast('Look unchanged'); return; }
    ctx.toast(L.commit() ? `${L.look.layout === 'classic' ? 'Classic' : L.LAYOUTS[L.look.layout].name} is on` : 'Not saved: this device’s storage is full. The look stays until you close the app.');
  });
  return {active, today, summary, onToday, openRings, dress, section, paintSection, arrange, onSettings, clear};
}
