---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"child-parent","title":"Child parent chats","tags":["automation"],"kind":"tested-lesson","updated":"2026-12-27","verified":"2026-12-27","origin":"tested-lesson","sources":["gui/lib/state.js","gui/lib/deletion.js","tests/gui-page.test.mjs"],"claims":[{"id":"child-parent","type":"tested-lesson","status":"active","evidence":["tests/gui-page.test.mjs"]}]}
---

# Child parent retention

The output target is a run, not the imported parent. Match ownership
against the parent session ID, disclose retention and exclude the parent
from cleanup even if a run identifier resembles it.
