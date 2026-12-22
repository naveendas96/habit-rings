// Static analysis: catches duplicate object keys/methods (the old double Store.restore), undefined names (the old
// missing plannedOn import), unreachable code, redeclarations, accidental globals and imports of names a module
// doesn't export. Covers the <script type="module"> inside index.html and the Scriptable scripts (which run inside
// an async function, so top-level return/await are allowed there). Run: node scripts/lint.mjs
import { ESLint } from 'eslint';
import globals from 'globals';
import fs from 'node:fs';
import path from 'node:path';

const rules = {
  'no-dupe-keys': 'error', 'no-dupe-class-members': 'error', 'no-undef': 'error', 'no-unreachable': 'error',
  'no-redeclare': 'error', 'no-import-assign': 'error', 'no-const-assign': 'error', 'no-func-assign': 'error',
  'no-self-assign': 'error', 'no-dupe-args': 'error', 'no-duplicate-case': 'error', 'no-implicit-globals': 'error',
  'no-unsafe-finally': 'error', 'no-unused-private-class-members': 'error', 'getter-return': 'error', 'no-setter-return': 'error',
};
const SCRIPTABLE = Object.fromEntries(['Script', 'Keychain', 'Request', 'FileManager', 'Alert', 'Data', 'WebView', 'ListWidget',
  'Color', 'Font', 'Size', 'Point', 'Rect', 'DrawContext', 'Path', 'Image', 'SFSymbol', 'LinearGradient', 'config', 'args',
  'Device', 'Location', 'Notification', 'Timer', 'Safari', 'QuickLook', 'Pasteboard', 'Photos', 'DateFormatter',
  'RelativeDateTimeFormatter', 'importModule', 'module', 'console', 'SITE'].map(g => [g, 'readonly']));
const lang = (g, sourceType = 'module') => ({ecmaVersion: 'latest', sourceType, globals: g});
const eslint = new ESLint({overrideConfigFile: true, overrideConfig: [
  {files: ['**/*.mjs', '**/*.js'], languageOptions: lang({...globals.node, ...globals.browser}), rules},
  {files: ['sw.js'], languageOptions: lang({...globals.serviceworker}, 'script'), rules},
  {files: ['appearance.js'], languageOptions: lang({...globals.browser}, 'script'), rules},
  {files: ['scriptable/**'], languageOptions: lang({...globals.es2021, ...SCRIPTABLE}), rules},
  {files: ['tests/e2e/**', 'playwright.config.mjs'], languageOptions: lang({...globals.node, ...globals.browser}), rules},
]});

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const files = [];
// 1. browser and node modules as they are
for (const f of ['core.js', 'food.js', 'chat.js', 'sw.js', 'appearance.js', 'layouts.js', ...fs.readdirSync(path.join(root, 'scripts')).filter(x => x.endsWith('.mjs')).map(x => 'scripts/' + x),
  ...(fs.existsSync(path.join(root, 'tests/e2e')) ? fs.readdirSync(path.join(root, 'tests/e2e')).filter(x => /\.m?js$/.test(x)).map(x => 'tests/e2e/' + x) : [])])
  files.push({name: f, text: read(f), offset: 0});
// 2. the app's inline module script
const html = read('index.html'), m = html.match(/<script type="module">([\s\S]*?)<\/script>/);
files.push({name: 'index.html', text: m[1], offset: html.slice(0, m.index).split('\n').length - 1, lintAs: 'index.html.mjs'});
// 3. Scriptable scripts: wrapped in the async function they run in
for (const f of ['health-sync.js', 'health-loader.js', 'trainerize-sync.js', 'trainerize-loader.js', 'widget.js', 'widget-loader.js'])
  files.push({name: f, text: `(async function(){\n${read(f)}\n})();`, offset: -1, lintAs: 'scriptable/' + f});

let problems = 0;
for (const f of files) {
  const [res] = await eslint.lintText(f.text, {filePath: path.join(root, f.lintAs || f.name)});
  for (const msg of res.messages) {
    problems++;
    console.log(`${f.name}:${(msg.line || 0) + f.offset}:${msg.column || 0}  ${msg.ruleId || 'parse'}  ${msg.message}`);
  }
}
// 4. named imports between the app's own modules must exist (a typo or a missing export is a blank app)
const exportsOf = {};
for (const mod of ['core.js', 'food.js']) exportsOf[mod] = new Set(Object.keys(await import(path.join(root, mod))));
const sources = [{name: 'index.html', text: m[1]}, ...files.filter(f => /\.m?js$/.test(f.name) && !f.lintAs)];
for (const f of sources)
  for (const imp of f.text.matchAll(/import\s*\{([^}]*)\}\s*from\s*'(?:\.\.?\/)+(core|food)\.js'/g)) {
    const mod = imp[2] + '.js';
    for (const raw of imp[1].split(',')) {
      const name = raw.trim().split(/\s+as\s+/)[0];
      if (name && !exportsOf[mod].has(name)) { problems++; console.log(`${f.name}: imports ${name} from ${mod}, which doesn't export it`); }
    }
  }
console.log(problems ? `lint: ${problems} problem(s)` : `lint: ${files.length} files clean`);
process.exitCode = problems ? 1 : 0;
