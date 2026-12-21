// Habit Rings Health: paste this into a new Scriptable script named "Habit Rings Health" (copy it from the app:
// Settings → Apple Health, which fills in your own site). The "Habit Rings Sync" shortcut runs it with your
// Apple Health numbers; it always uses the latest code from the site. Run it once here to save your GitHub token.
const SITE = 'https://naveendas96.github.io/habit-rings/';
const fm = FileManager.local();
const saved = fm.joinPath(fm.documentsDirectory(), 'habit-rings-health-code.js');
let code = null;
try {
  const r = new Request(SITE + 'health-sync.js?t=' + Date.now());
  code = await r.loadString();
  if (r.response.statusCode !== 200) throw new Error('HTTP ' + r.response.statusCode);
  fm.writeString(saved, code);
} catch (e) {
  code = fm.fileExists(saved) ? fm.readString(saved) : null;
}
if (code) await new (Object.getPrototypeOf(async function () {}).constructor)('SITE', code)(SITE);
else { Script.setShortcutOutput('Habit Rings Health: no connection'); Script.complete(); }
