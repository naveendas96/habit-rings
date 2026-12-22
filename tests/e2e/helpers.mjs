// A fake GitHub Contents API in memory, so browser tests never touch the network or real data.
// repo.files: path → JSON (or 'owner/name-data:path' for one repo only); repo.fail: path → HTTP status to answer (e.g. 503); repo.puts: commits made.
export const TODAY = '2026-12-16';
export const REPO = 'tester/habit-rings';
export const TOKEN = 'github_pat_TESTONLY_not_a_real_token_000000';

export const sampleHabits = () => ({
  settings: {timezone: 'Asia/Kolkata', calendarKey: 'TEST-CAL-KEY-should-never-be-exported'},
  categories: [{id: 'health', name: 'Health', icon: '💪', color: '#34c759'}],
  habits: [
    {id: 'water', name: 'Drink water', category: 'health', days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], part: 'morning'},
    {id: 'walk', name: 'Walk', category: 'health', days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], part: 'evening'}
  ]
});

export async function fakeGitHub(page, files = {}){
  const repo = {files: {'habits.json': sampleHabits(), ...files}, fail: {}, puts: [], sha: {}};
  let n = 0;
  const sha = p => (repo.sha[p] ??= 'sha' + (++n));
  await page.context().route(/https:\/\/api\.github\.com\//, async route => {
    const req = route.request(), url = new URL(req.url());
    const m = url.pathname.match(/\/repos\/([^/]+\/[^/]+)\/contents\/(.+)$/);
    if (!m) return route.fulfill({status: 404, body: '{}'});
    if (req.headers().authorization !== `Bearer ${TOKEN}`) return route.fulfill({status: 401, body: '{}'});
    const p0 = decodeURIComponent(m[2]), scoped = `${m[1]}:${p0}`;
    const path = scoped in repo.files || repo.scoped?.includes(m[1]) ? scoped : p0;     // per-repo files when given
    if (repo.delay) await new Promise(r => setTimeout(r, repo.delay));      // a slow connection, ms per request
    if (repo.fail[path]) return route.fulfill({status: repo.fail[path], body: '{}'});
    if (req.method() === 'GET'){
      if (!(path in repo.files)) return route.fulfill({status: 404, body: '{}'});
      const content = Buffer.from(JSON.stringify(repo.files[path])).toString('base64');
      return route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({sha: sha(path), content})});
    }
    if (req.method() === 'PUT'){
      const body = JSON.parse(req.postData());
      if ((path in repo.files) && body.sha !== sha(path)) return route.fulfill({status: 409, body: '{}'});
      repo.files[path] = JSON.parse(Buffer.from(body.content, 'base64').toString());
      repo.sha[path] = 'sha' + (++n);
      repo.puts.push({path, message: body.message});
      return route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({content: {sha: repo.sha[path]}})});
    }
    return route.fulfill({status: 405, body: '{}'});
  });
  return repo;
}

// a device that already synced with REPO (localStorage before the app loads)
// LOOK=bento npm run test:e2e runs every test in that layout (default: what an existing user has, Classic)
export async function seedDevice(page, values = {}){
  if (process.env.LOOK) { values = {'ht.ui.v1:local': {v: 1, look: {layout: process.env.LOOK}}, ...values}; await unfold(page); }
  await page.clock.setFixedTime(new Date(TODAY + 'T10:00:00+05:30'));
  await page.addInitScript(v => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    for (const [k, x] of Object.entries(v)) localStorage.setItem(k, JSON.stringify(x));
  }, values);
}
export const synced = extra => ({'ht.gh': {repo: REPO, token: TOKEN}, 'ht.syncRepo': REPO, ...extra});
export const toastText = page => page.locator('#toast').textContent();

/* Today in any layout. Classic lists every row; the others fold finished rows and other routines away, so the shared
   tests keep everything unfolded: every <details> open, "All routines", Mono's "All". */
export const unfold = page => page.addInitScript(() => {
  const open = () => {
    document.querySelectorAll('#groups details:not([open])').forEach(d => { d.open = true; });
    const pick = document.querySelector('#groups select[data-lay=part]');
    if (pick && pick.value !== 'all'){ pick.value = 'all'; pick.dispatchEvent(new Event('change', {bubbles: true})); }
    document.querySelector('#groups [data-lay=show][data-v=all][aria-pressed=false]')?.click();
  };
  document.addEventListener('DOMContentLoaded', () => { new MutationObserver(open).observe(document.getElementById('groups'), {childList: true}); open(); });
});
// a habit's row: the row itself is the checkbox in Classic, it holds one in the other layouts; Journey's featured one is a button
export const habitRow = (page, id) => page.locator(`#groups .habit[data-id="${id}"], #groups [data-tick="${id}"]`).first();
export const ticked = (page, id) => page.evaluate(x => {
  const row = document.querySelector(`#groups .habit[data-id="${x}"]`), box = row && (row.matches('[role=checkbox]') ? row : row.querySelector('[role=checkbox]'));
  return box ? box.getAttribute('aria-checked') : document.querySelector(`#groups [data-tick="${x}"]`) ? 'false' : 'missing';
}, id);
