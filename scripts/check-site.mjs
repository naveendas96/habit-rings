#!/usr/bin/env node
// Checks that every file the published site needs is actually in it: node scripts/check-site.mjs _site
// A module import that 404s stops the WHOLE app from starting (blank screen), so the deploy runs this before publishing.
import fs from 'node:fs';
import path from 'node:path';
const dir = process.argv[2] || '_site';
const read = f => fs.readFileSync(path.join(dir, f), 'utf8');
const files = fs.readdirSync(dir).filter(f => /\.(js|html|css)$/.test(f));
const need = new Map();                                   // file → who needs it
const add = (f, by) => { f = f.replace(/^\.\//, '').split(/[?#]/)[0]; if (f && !/^https?:/.test(f)) need.set(f, [...(need.get(f) || []), by]); };
for (const f of files){
  const s = read(f);
  for (const m of s.matchAll(/(?:from|import)\s*\(?\s*['"](\.\/[^'"]+)['"]/g)) add(m[1], f);            // static and dynamic imports
  for (const m of s.matchAll(/SITE\s*\+\s*['"]([\w./-]+\.(?:js|json))/g)) add(m[1], f);                   // widget / Scriptable downloads
  for (const m of s.matchAll(/register\(\s*['"]([\w./-]+\.js)['"]/g)) add(m[1], f);                       // service worker
  if (f.endsWith('.html')) for (const m of s.matchAll(/(?:src|href)=["'](?!https?:|#|data:|mailto:)([\w./-]+\.(?:js|css|json|svg|webmanifest))(?:\?[^"']*)?["']/g)) add(m[1], f);
  if (f.endsWith('.css')) for (const m of s.matchAll(/url\(\s*['"]?(?!data:|https?:|#)([\w./-]+)/g)) add(m[1], f);                      // fonts
  for (const m of s.matchAll(/['"](art\/[\w-]+\.\w+)['"]/g)) add(m[1], f);                                  // illustrations
}
const missing = [...need].filter(([f]) => !fs.existsSync(path.join(dir, f)));
for (const [f, by] of missing) console.error(`::error::${f} is needed by ${[...new Set(by)].join(', ')} but is not in ${dir}`);
if (missing.length) process.exit(1);
console.log(`site check ✓ ${need.size} referenced files present in ${dir}`);
