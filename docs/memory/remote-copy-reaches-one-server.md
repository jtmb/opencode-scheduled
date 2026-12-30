---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"remote-copy-reaches-one-server","title":"In a chat on another machine the panel is that machine's copy and reaches only its server","tags":["automations","remote","desktop-2.6.6"],"kind":"tested-lesson","updated":"2026-12-30","verified":"2026-12-30","sources":["gui/lib/rpc.js","gui/lib/api.js","gui/lib/state.js","tests/gui-page.test.mjs","README.md"],"origin":"tested-lesson","claims":[{"id":"remote-copy-reaches-one-server","type":"tested-lesson","status":"active","evidence":["gui/lib/rpc.js","gui/lib/api.js","gui/lib/state.js","tests/gui-page.test.mjs"]}]}
---

# A remote chat runs the remote plugin copy

- **Symptom (card my9n7vx8-6-0ec5n3).** In a chat on another machine the panel showed `Remote plugin cannot target server "local"`, listed nothing and so offered nothing to delete.
- **Cause.** Desktop 2.6.6 loads the chat machine's own copy of a plugin and refuses it every other server. The panel asked every connected server and showed the refusal as its own error.
- **Fix.** A refusal carries no HTTP status and can arrive as a failed response or as a rejected request; both are marked `outOfReach`. Those servers are skipped, not reported. If every server refuses, the panel says so in plain words.
- **Reach is learned, not known.** Only a first load shows which servers refuse, so import and new automations wait for it before choosing a machine. A refusal can end: every load asks again, and so does a change of chat. Import goes to another machine only when the local server itself was refused, never merely because it is disconnected.
- **Rule.** A GUI plugin that talks to several servers must treat this refusal as "not mine", never as a failure. The fix has to be installed on the other machine, because its copy is the one that runs.
