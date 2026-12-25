---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"scheduled-panel-scoped-default","title":"Scheduled panel opens scoped to the current chat","tags":["scheduled","desktop","panel","scope"],"kind":"decision","updated":"2026-12-20","verified":"2026-12-20","sources":["gui/lib/state.js","gui/lib/views.js","README.md"],"origin":"user-instruction"}
---

# Scheduled panel opens scoped to the current chat

## Decision

- The docked panel's **This session** switch starts on in a new Automations window; the choice is not persisted, so a change lasts for that window. The panel opens listing only the tasks that belong to the chat it is docked in, and the All/Active/Paused/Done counts and the search apply inside that scope.
- Turning the switch off shows every task from every connected server. A chat with no tasks of its own opens on the "No automations for this session" empty state; the panel's **New automation** button (key `new-task`) opens the create form.
- Deliberate consequence: `startCreate` preselects **This session** when the switch is on, so a task created from the panel starts by targeting the current chat. `/schedule` in a chat preselected that already, and edit and duplicate keep their own target rules.
- The manager dialog fallback, used when no session is open, has no scope switch (the switch is rendered only for a docked panel) and always lists every task.

Regression tests: `tests/gui-refresh.test.mjs` "the header opens immediately; only visible rows clear unread runs, and the spinner stops" drives the scope switch (the scoped list shows only the docked chat's row, turning it off shows the other chat's row) and checks that unread clears only for visible rows. The historical Desktop 2.5 DOM harness is `tests/legacy-solid-harness.mjs`; its results are not evidence for Desktop 2.6 (`docs/TESTING.md`).
