---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"visual-standard-2-6","title":"Automations visual standard on Desktop 2.6 uses Kanban vocabulary","tags":["automations","scheduled","gui","visual-standard","desktop-2.6","card-12.5"],"kind":"tested-lesson","updated":"2026-12-21","verified":"2026-12-21","sources":["gui/lib/views.js","gui/lib/ui.js","tests/gui-page.test.mjs"],"origin":"tested-lesson","review":{"basis":"tested-lesson","reference":"Visual standard review 2026-12-21, repository-root docs/planning/evidence/vf-12-5-remaining-2-6-20261218/visual-standard/automations/review.md"},"claims":[{"id":"list-header","type":"tested-lesson","status":"active","evidence":["gui/lib/views.js"]},{"id":"row-interaction","type":"tested-lesson","status":"active","evidence":["gui/lib/views.js"]},{"id":"detail-layout","type":"tested-lesson","status":"active","evidence":["gui/lib/views.js","gui/lib/ui.js"]},{"id":"form-and-error","type":"tested-lesson","status":"active","evidence":["gui/lib/views.js","gui/lib/ui.js"]},{"id":"tone-choice","type":"tested-lesson","status":"active","evidence":["gui/lib/ui.js","gui/lib/views.js"]},{"id":"numeric-layout-sizes","type":"tested-lesson","status":"active","evidence":["gui/lib/views.js","tests/gui-page.test.mjs","tests/ui-props-guard.mjs"]}]}
---

# Automations visual standard on Desktop 2.6 uses Kanban vocabulary

2026-12-21 visual-standard pass for card 12.5, judged against the `opencode-visual-design-concepts` pre-ship checklist with Kanban's native vocabulary as reference (root note `plugin-visual-standard-kanban`). Line numbers are the final 2026-12-21 snapshot after the concurrent `views.js` edits.

## List

- `panelHeader` (`gui/lib/views.js:642`) draws `screen("Automations")` (15/530, `text-strong`) over `listSummary` (`:656`): counts, "Loading…", "No automations", or "Unavailable" when the server errors and no rows are loaded. Import and Export are icon-only with `help` labels (`transferButtons`, `:65`), and the list header has one contrast primary, `New automation` with a plus icon (`:650`).
- `rowFrame` (`:90`) is a focusable `ui.frame` with `hover: "surface-hover"`, `role: "button"` and `keys: ["Enter"]`; Enter or a press selects the row. Status text is quiet meta (`TONE.muted`) and turns to the info colour only while running (`:100`). The row menu is the `outline-dots` icon labelled `Actions for <name>`, keyed `row-menu:<server>:<id>` (`:94`, `:126`); the detail menu is `outline-dots` labelled `Automation actions`, keyed `detail-menu:<server>:<id>` (`:340`, `:364`).

## Detail

- `detailView` (`:331`) has a two-line header: `screen(row.name)` over a meta line carrying the status dot, status and summary (`:346-353`). `Run automation` is the detail screen's one contrast primary (`:355-363`), and `action-label` and `Arguments` are `title()` 13/530 headings (`:213`, `:219`).
- `runsPane` (`:283`) draws Recent runs as focusable `ui.frame` rows keyed `run:<n>` with `hover: "surface-hover"`, `selected` on the chosen run and `keys: ["Enter"]`; each row has a 6px dot, strong `Run N`, date meta and outcome meta in danger when failed (`:291-318`).
- `card` (`gui/lib/ui.js:72`) is filled `surface-2` with a `border-weak` border at 0.5 and radius 8. `detailsPane` (`views.js:196`) uses it for the key/value rows (`:246`). A failed last run is a danger-bordered card (same fill, 0.5 and radius 8, border `status-danger`) holding the alert, the output and a small neutral "Draft a fix in a new chat" button (`:199`).

## Defect at cause

- **Desktop 2.6.6 accepts only numeric layout sizes (2026-12-21).** The run-conversation user bubble used `maxW: "85%"`, so the panel stopped drawing with `maxW must be a number, got string` as soon as a fired run had a conversation. `runChatView` now uses `maxW: 480` (`gui/lib/views.js:274`); `tests/ui-props-guard.mjs` enforces the numeric type from `tests/ui-props.json`, and the regression test `a run's conversation draws within the 2.6 prop contract` (`tests/gui-page.test.mjs:264`) asserts the width is a number.

## Form and error

- `formView` (`:381`) puts the fields full width in a column capped at `maxW: 640` (`:621`), with labels above their controls through `titled` (`ui.js:44`); the cron presets are neutral buttons (`views.js:578`).
- On a list error with no rows, `listBody` (`:138`) shows a neutral `Retry` button with the `refresh` icon (`:141`).

## Tone

- `TONE` (`ui.js:15`) maps strong to `text-strong`, muted to `text-weak` and faint to `text-weaker`; `label` defaults to strong (`:27`) and `meta` to muted (`:31`). The views use these for names and meta instead of `text-base`, which drew grey on Desktop 2.6. `TONE.text` (`text-base`) is still defined, but no view under `gui/` uses it.

Evidence (repository root): `docs/planning/evidence/vf-12-5-remaining-2-6-20261218/visual-standard/automations/` holds `review.md`, the renders and `check.log` (`npm run verify`, exit 0: 38 unit and 35 GUI tests).
