// How the app looks on this device: layout, light/dark, palette, density, Bento tiles, named presets.
// A classic (blocking) script in <head>, so the saved look is on <html> before the first paint. It only knows about
// looks: no habit data, no sync, no credentials, no network. If it fails to load, the app shows the Classic layout.
// Storage: one record per profile (the synced repo, or "local") on this device, localStorage "ht.ui.v1:<profile>".
// Docs: docs/APPEARANCE.md
(function(){
  const PREFIX = 'ht.ui.v1:';
  const LAYOUTS = {
    bento:   {name: 'Bento',   text: 'Rings and two tiles', badge: 'Recommended', paper: ['#f3f5fa', '#10121b']},
    pulse:   {name: 'Pulse',   text: 'Big rings, filter by category', badge: 'Best in dark', paper: ['#f6f6f4', '#0b0b0e']},
    zen:     {name: 'Zen',     text: 'A calm timeline of the day', paper: ['#fcf9f1', '#122019']},
    journey: {name: 'Journey', text: 'One thing at a time', paper: ['#fff5ed', '#271326']},
    aura:    {name: 'Aura',    text: 'Soft, illustrated cards', paper: ['#fdf8f5', '#201926']},
    mono:    {name: 'Mono',    text: 'Type, lines and one accent', paper: ['#ffffff', '#080808']},
    classic: {name: 'Classic', text: 'The original look', paper: ['#f2f2f7', '#000000']},
  };
  const MODES = ['system', 'light', 'dark'];
  // name, [light, dark] accent; themes.css has the same values (scripts/test-appearance.mjs checks they agree)
  const PALETTES = {
    original: ['Original'], ocean: ['Ocean', '#04658a', '#68ddff'], forest: ['Forest', '#23613b', '#87e799'],
    sunset: ['Sunset', '#b23223', '#ff9576'], lavender: ['Lavender', '#673cbd', '#cda3ff'], electric: ['Electric', '#526a00', '#c9ff22'],
    champagne: ['Champagne', '#805721', '#efcc90'], sakura: ['Sakura', '#a22658', '#ff9cce'], arctic: ['Arctic', '#155fb6', '#78caff'],
    peach: ['Peach', '#b23c19', '#ffbb90'], graphite: ['Graphite', '#343743', '#e2e5ed'], jewel: ['Jewel', '#00665f', '#54e5c7'],
  };
  const DENSITIES = ['comfortable', 'compact'];
  const TILES = {steps: 'Steps', protein: 'Protein', calories: 'Calories', weight: 'Weight', workout: 'Workout', streak: 'Streak'};
  const CLASSIC = {layout: 'classic', mode: 'system', palette: 'original', density: 'comfortable', art: true, tiles: ['steps', 'protein']};
  const STARTERS = [
    {name: 'Bento · recommended', look: {...CLASSIC, layout: 'bento'}},
    {name: 'Pulse · dark', look: {...CLASSIC, layout: 'pulse', mode: 'dark'}},
  ];
  const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const has = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);

  // anything missing, unknown or from another version falls back field by field
  function cleanLook(x){
    const p = isObj(x) ? x : {};
    const tiles = Array.isArray(p.tiles) ? [...new Set(p.tiles.filter(t => has(TILES, t)))].slice(0, 2) : [...CLASSIC.tiles];
    return {
      layout: has(LAYOUTS, p.layout) ? p.layout : 'classic', mode: MODES.includes(p.mode) ? p.mode : 'system',
      palette: has(PALETTES, p.palette) ? p.palette : 'original', density: DENSITIES.includes(p.density) ? p.density : 'comfortable',
      art: p.art !== false, tiles,
    };
  }
  function cleanPresets(list){
    const out = [];
    for (const p of Array.isArray(list) ? list : []){
      const name = isObj(p) && typeof p.name === 'string' ? p.name.trim().slice(0, 30) : '';
      if (name && !out.some(x => x.name === name)) out.push({name, look: cleanLook(p.look)});
    }
    return out.slice(0, 12);
  }
  const read = k => { try { const v = JSON.parse(localStorage.getItem(k)); return isObj(v) && v.v === 1 ? v : null; } catch { return null; } };
  function profile(){ try { const r = JSON.parse(localStorage.getItem('ht.syncRepo')); return typeof r === 'string' && r ? r : 'local'; } catch { return 'local'; } }
  function write(rec){ try { localStorage.setItem(PREFIX + profile(), JSON.stringify({v: 1, ...rec})); return true; } catch { return false; } }

  // This device's own record, else what it used before sync was turned on, else: Classic for someone who already
  // uses the app here, Bento for a new install (remembered, so it stays Bento once there is data).
  function load(){
    const rec = read(PREFIX + profile()) || read(PREFIX + 'local');
    if (rec) return {look: cleanLook(rec.look), presets: cleanPresets(rec.presets)};
    let used = true;
    try { used = Object.keys(localStorage).some(k => k.startsWith('ht.')); } catch {}
    const fresh = {look: cleanLook({layout: used ? 'classic' : 'bento'}), presets: []};
    if (!used) write(fresh);
    return fresh;
  }

  const root = document.documentElement, dark = matchMedia('(prefers-color-scheme: dark)');
  let saved = load(), draft = null;
  const look = () => draft || saved.look;
  const isDark = () => look().mode === 'system' ? dark.matches : look().mode === 'dark';
  function apply(){
    const p = look();
    root.dataset.layout = p.layout; root.dataset.palette = p.palette; root.dataset.density = p.density; root.dataset.art = p.art ? 'on' : 'off';
    // Classic + System keeps following prefers-color-scheme by itself, exactly as before
    if (p.layout === 'classic' && p.mode === 'system') delete root.dataset.theme; else root.dataset.theme = isDark() ? 'dark' : 'light';
    const bar = p.layout === 'classic' && p.mode === 'system' ? null : LAYOUTS[p.layout].paper[isDark() ? 1 : 0];
    for (const m of document.querySelectorAll('meta[name=theme-color]')){ m.dataset.was ??= m.content; m.content = bar || m.dataset.was; }
    if (p.layout === 'classic') delete root.dataset.ui; else root.dataset.ui = 'new';          // themes.css styles only [data-ui]
  }
  const changed = () => { apply(); window.dispatchEvent(new Event('ht-look')); };
  dark.addEventListener('change', () => { if (look().mode === 'system') changed(); });
  window.addEventListener('storage', e => { if (e.key?.startsWith(PREFIX) && !draft){ saved = load(); changed(); } });   // changed in another tab

  window.HRLook = {
    LAYOUTS, MODES, PALETTES, DENSITIES, TILES, CLASSIC, STARTERS, PREFIX, cleanLook, cleanPresets, profile, isDark,
    get look(){ return look(); }, get saved(){ return saved.look; }, get presets(){ return saved.presets; }, get drafting(){ return !!draft; },
    // a draft is shown but not stored: a reload or Cancel brings the saved look back
    preview(patch){ draft = cleanLook({...look(), ...patch}); if (JSON.stringify(draft) === JSON.stringify(saved.look)) draft = null; changed(); },
    cancel(){ draft = null; changed(); },
    commit(){ const next = {...saved, look: look()}; if (!write(next)) return false; saved = next; draft = null; changed(); return true; },
    savePreset(name){ const presets = cleanPresets([{name, look: look()}, ...saved.presets.filter(p => p.name !== String(name).trim().slice(0, 30))]);
      const next = {...saved, presets}; if (!write(next)) return false; saved = next; return true; },
    removePreset(name){ const next = {...saved, presets: saved.presets.filter(p => p.name !== name)}; if (!write(next)) return false; saved = next; return true; },
    // the synced repo changed: use that profile's look (the local one is carried over the first time)
    reload(){ if (!draft){ saved = load(); changed(); } },
  };
  apply();
})();
