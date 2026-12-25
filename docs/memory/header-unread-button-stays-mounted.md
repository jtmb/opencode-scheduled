---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"header-unread-button-stays-mounted","title":"The Automations header button stays mounted as unread counts change","tags":["automations","desktop","accessibility","header"],"kind":"tested-lesson","updated":"2026-12-20","verified":"2026-12-20","origin":"tested-lesson","sources":["gui/init.js","tests/gui-page.test.mjs","README.md"],"claims":[{"id":"stable-header-button","type":"tested-lesson","evidence":["gui/init.js","tests/gui-page.test.mjs","README.md"]}]}
---

# The Automations header button stays mounted as unread counts change

The chat header keeps the same button while the unread count or the running label changes: the slot renders one button with the constant key `automations`, so the element is reconciled in place and keyboard focus is preserved. The icon-only button keeps its Automations name and count in the tooltip and accessible label, and opens the manager as before.

`tests/gui-page.test.mjs` "Automations registers a panel, fallback dialog and named icon-only header" checks the named icon-only header. The count update and clear check lived in the old harness suite, which the current GUI test scripts do not run.
