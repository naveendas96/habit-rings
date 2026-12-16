// Builds the site exactly the way .github/workflows/deploy.yml does (its own cp line) and checks nothing is missing.
// This is the test that would have caught food.js being left out of the deploy.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const yml = fs.readFileSync('.github/workflows/deploy.yml', 'utf8');
const line = yml.split('\n').find(l => /^\s*cp .* _site\//.test(l));
if (!line) throw new Error('could not find the cp … _site/ line in deploy.yml');
const site = fs.mkdtempSync(path.join(os.tmpdir(), 'site-'));
const [main, ...rest] = line.trim().split('&&').map(x => x.trim());
const list = main.replace(/^cp\s+/, '').split(/\s+/).slice(0, -1);       // last word is _site/
for (const f of list){
  if (f === 'calendar.ics' && !fs.existsSync(f)) continue;              // generated in CI
  fs.cpSync(f, path.join(site, path.basename(f)));
}
for (const r of rest){ const m = r.match(/^cp -r (\S+) _site\/?$/); if (m) fs.cpSync(m[1], path.join(site, m[1]), {recursive: true}); }
try { execFileSync('node', ['scripts/check-site.mjs', site], {stdio: 'inherit'}); }
finally { fs.rmSync(site, {recursive: true, force: true}); }
console.log('deploy test passed');
