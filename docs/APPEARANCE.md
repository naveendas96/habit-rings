# Appearance: six layouts and Classic

One app, several ways to show it. A layout decides how **Today** is composed and how every screen looks. It never
computes, stores or sends anything.

| File | Role |
|---|---|
| `appearance.js` | The look preference: allowed values, validation, defaults, preview/apply/cancel, presets. A small blocking script in `<head>`, so the look is known before the first paint. Exposes `window.HRLook`, fires `ht-look`. |
| `layouts.js` | Markup for Today in the six layouts, the ring sheet, header icons, Settings → Appearance. Draws what `todayModel()` in `index.html` computed. |
| `themes.css` | Tokens and rules. Everything except the Appearance screen itself needs `html[data-ui]`, which Classic never has. |
| `index.html` | `todayModel()` is computed once and drawn by Classic or by a layout. Ticks, options, snooze and tasks go through the same click handler and the same `Store`. |
| `art/`, `fonts/` | Decorative pictures (lazy) and the DM Sans / Fraunces files with their licences. |

## Which look a device gets
- New install: **Bento**. A device that already has any `ht.*` data: **Classic**, until its owner chooses.
- Stored per device and profile in `localStorage["ht.ui.v1:<repo or local>"]`. It is not in backups, in the data repo, or in the sync queue.
- Unknown values fall back field by field; an unreadable record means Classic.
- If `appearance.js` or `layouts.js` fails to load or throws, Today is drawn by Classic.
- The ring style (Vivid, Jewel, …) is a separate, older setting and is not touched.

## Root attributes
`data-layout`, `data-theme` (light/dark, resolved), `data-palette`, `data-density`, `data-art`, and `data-ui` (any layout but Classic).

## Adding to it
- **A habit row** must be `.habit[data-id]` (plus `data-due` for a task) holding a `[role=checkbox]`; the shared handler does the rest. A layout's own controls use `data-lay`.
  Never use `data-ui` for a control: it is the root attribute, and `closest('[data-ui]')` would match the page.
- **A palette** goes in both `appearance.js` and `themes.css`; `scripts/test-appearance.mjs` checks that they agree and reach 4.5:1.
- **A picture** is chosen by meaning (`artFor`), never by habit id.
- After changing a new file, raise its `?v=` in `index.html`: GitHub Pages lets phones keep files for 10 minutes.

## Tests
```bash
npm run test:e2e                 # Classic and the layout tests
```
```bash
LOOK=bento npm run test:e2e      # the shared tests in one layout (bento, pulse, zen, journey, aura, mono)
```
