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
export async function seedDevice(page, values = {}){
  await page.clock.setFixedTime(new Date(TODAY + 'T10:00:00+05:30'));
  await page.addInitScript(v => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    for (const [k, x] of Object.entries(v)) localStorage.setItem(k, JSON.stringify(x));
  }, values);
}
export const synced = extra => ({'ht.gh': {repo: REPO, token: TOKEN}, 'ht.syncRepo': REPO, ...extra});
export const toastText = page => page.locator('#toast').textContent();
