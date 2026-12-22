// Private calendar delivery: builds the feed from habits.json and uploads it to a SECRET GitHub gist, so the feed
// never enters this public repo's Pages artifact or Actions logs. Run by the PRIVATE data repo's workflow
// (deploy/data-repo/calendar.yml), whose logs only you can see.
//   env GIST_TOKEN        token with the "gist" scope (secret in the data repo)
//   env CALENDAR_GIST_ID  the secret gist's id (secret in the data repo)
//   node scripts/publish-calendar.mjs habits.json
// Subscribe to https://gist.githubusercontent.com/<you>/<gist id>/raw/habit-rings.ics (always the latest version)
// and put that URL in habits.json settings.calendarUrl so the app shows it. To revoke: delete the gist, make a new one.
import fs from 'node:fs';
import { buildICS } from './build-ics.mjs';

const src = process.argv[2] || 'habits.json';
const {GIST_TOKEN: token, CALENDAR_GIST_ID: gist} = process.env;
if (!token || !gist) { console.error('publish-calendar: GIST_TOKEN and CALENDAR_GIST_ID must be set'); process.exit(2); }
if (!/^[0-9a-f]{20,40}$/i.test(gist)) { console.error('publish-calendar: CALENDAR_GIST_ID does not look like a gist id'); process.exit(2); }
const {text, count} = buildICS(JSON.parse(fs.readFileSync(src, 'utf8')));
const r = await fetch(`https://api.github.com/gists/${gist}`, {method: 'PATCH',
  headers: {Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json'},
  body: JSON.stringify({files: {'habit-rings.ics': {content: text}}})});
if (!r.ok) { console.error(`publish-calendar: GitHub answered ${r.status}`); process.exit(1); }   // status only: no URL, no body
console.log(`calendar: ${count} recurring events published`);
