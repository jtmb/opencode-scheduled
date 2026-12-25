---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"scheduled-spinner-only-while-running","title":"Automations spins only while a task is actually running","tags":["scheduled","desktop","status","spinner"],"kind":"decision","updated":"2026-12-20","verified":"2026-12-20","sources":["gui/lib/core.js","gui/lib/state.js","gui/init.js","tests/gui-refresh.test.mjs"]}
---

# Automations spins only while a task is actually running

## Decision

- The panel's activity row shows a spinner only while a task is actively running. Nothing else may make it spin. The chat-header button keeps its clock icon and carries only this chat's running text in its label.
- "Running" means the task's chat is busy with a turn that the task's own run started: the automation firing (`lastRunAt`) or a **Run task** press in this window. A chat busy for any other reason does not count (for example, someone working in an existing chat that a task was added to).
- A shared chat counts as busy with the run only if there has been no idle since the run and the busy period began no later than 15 s after it (`RUN_START_SLACK_MS`). A run that finished before a new user turn does not spin. A child run chat counts from the engine status (`status === "running"`) without busy-time timing. A recent run with neither engine status nor busy data is unknown: named in the panel without a spinner, not as running.
- A task that is due but has not started is still named ("<task> is due") without a spinner. A late or disabled engine must never leave a spinner running.
- Each chat header names only its own running tasks: same server, the task's own chat or target, or for a child run the parent chat and the run chat the engine reports running - never a stale earlier run chat. A job running in another chat must not light this chat's header (owner request 2026-12-14, card `mxo507zq-14-axy2sq`). The unread count and the panel list stay global. The header in `gui/init.js` calls `runningIn`, and `runningLabel(session)` names only matching runs, or nothing for a session, so due and unknown text stays in the panel.
- The task screen's **Run task** button keeps its own busy state, because the host cannot start a prompt while its chat is busy for any reason.

Regression tests: `tests/gui-refresh.test.mjs` "the header opens immediately; only visible rows clear unread runs, and the spinner stops" checks the spinner starts for a visible running row and stops when it finishes, and "header names only this chat's running child, not other chats, servers or old runs" checks the per-chat naming. The historical Desktop 2.5 DOM harness is `tests/legacy-solid-harness.mjs`; its results are not evidence for Desktop 2.6 (`docs/TESTING.md`). `sessionRuntime` in `gui/lib/core.js` holds the rules above.
