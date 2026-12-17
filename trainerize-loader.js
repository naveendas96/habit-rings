// Trainerize Sync: paste this into a new Scriptable script named "Trainerize Sync".
// A nightly Shortcuts automation runs it; it always uses the latest code from the site.
const CODE_URL = 'https://naveendas96.github.io/habit-rings/trainerize-sync.js';
const fm = FileManager.local();
const saved = fm.joinPath(fm.documentsDirectory(), 'trainerize-sync-code.js');
let code = null;
try {
  const r = new Request(CODE_URL + '?t=' + Date.now());
  code = await r.loadString();
  if (r.response.statusCode !== 200) throw new Error('HTTP ' + r.response.statusCode);
  fm.writeString(saved, code);
} catch (e) {
  code = fm.fileExists(saved) ? fm.readString(saved) : null;
}
if (code) await new (Object.getPrototypeOf(async function () {}).constructor)(code)();
else { Script.setShortcutOutput('Trainerize Sync: no connection'); Script.complete(); }
