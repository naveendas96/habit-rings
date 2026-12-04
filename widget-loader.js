// Habit Rings widget: paste this into a new Scriptable script once.
// It always runs the latest widget code from your Habit Rings site.
const CODE_URL = 'https://naveendas96.github.io/habit-rings/widget.js';
const fm = FileManager.local();
const saved = fm.joinPath(fm.documentsDirectory(), 'habit-rings-widget-code.js');
let code = null;
try {
  const r = new Request(CODE_URL + '?t=' + Date.now());
  code = await r.loadString();
  if (r.response.statusCode !== 200) throw new Error('HTTP ' + r.response.statusCode);
  fm.writeString(saved, code);
} catch (e) {
  code = fm.fileExists(saved) ? fm.readString(saved) : null;
}
if (code) {
  await new (Object.getPrototypeOf(async function () {}).constructor)(code)();
} else {
  const w = new ListWidget();
  w.addText('Habit Rings: no connection yet');
  Script.setWidget(w);
  Script.complete();
}
