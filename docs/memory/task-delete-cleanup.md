---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"task-delete-cleanup","title":"Task deletion and cleanup","tags":["scheduled"],"kind":"tested-lesson","updated":"2026-12-27","verified":"2026-12-27","origin":"tested-lesson","sources":["gui/lib/state.js","tests/gui-page.test.mjs"],"claims":[{"id":"task-delete-cleanup","type":"tested-lesson","status":"active","evidence":["tests/gui-page.test.mjs"]}]}
---

# Separate deletion from cleanup

An owned-chat error escaped as a task failure after the task was gone.
Remove and repaint the row on confirmed deletion, protect shared chats and report
cleanup errors separately so retrying cannot target an absent task.
