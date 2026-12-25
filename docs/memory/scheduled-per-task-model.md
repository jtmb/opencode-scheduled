---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"scheduled-per-task-model","title":"A task's own model exists only for new-child-each-run tasks","tags":["scheduled","automations","model","host-limit","owner-decision"],"kind":"decision","updated":"2026-12-20","verified":"2026-12-20","sources":["gui/lib/state.js","tests/gui-page.test.mjs","README.md","tests/live-dispatch.mjs","docs/planning/evidence/live-dispatch-20261214.json"],"origin":"user-instruction","claims":[{"id":"child-task-model","type":"decision","status":"active","evidence":["gui/lib/state.js","tests/gui-page.test.mjs"]},{"id":"session-task-uses-chat-model","type":"observation","status":"active","evidence":["README.md"]},{"id":"child-run-through-engine","type":"decision","status":"active","evidence":["gui/lib/state.js"]},{"id":"unavailable-model-never-substituted","type":"tested-lesson","status":"active","evidence":["tests/live-dispatch.mjs","docs/planning/evidence/live-dispatch-20261214.json"]}]}
---
# A task's own model exists only for new-child-each-run tasks

## Decision (owner request 2026-12-14, card `mxo4zhay-e-0cxqpb`)

OpenCode 2.5.1's automation API accepts `to: { subagent, model: "providerID/modelID[#variant]" }` and rejects `model` when `to` is a session, so:

- **New child chat each run** offers **Model** (or **Agent default**), saved on the task, kept on edit and duplicate, and kept with a notice when unlisted - never silently replaced.
- Tasks in an existing chat run on that chat's current model; the form says so and offers no picker. No model switching in a shared chat.
- **Run task** on a child calls the engine (`automation.run`), so a manual run uses the task's model.

Variants are stored as `provider/model#variant`; the catalog comes from the chat's own server and directory (a stored choice is "not listed" only after the catalog loaded); a child job from another server is created there with that server's list.

Tested lesson: the host never substitutes a missing model - a create naming an unavailable model is refused (HTTP 400) and a removed model fails its run with the same message, with zero provider requests.

Evidence: `gui/lib/state.js`, `tests/gui-page.test.mjs` (remote child keeps the chat directory and the selected or default model; a paused remote edit keeps the saved variant), `tests/live-dispatch.mjs`, `docs/planning/evidence/live-dispatch-20261214.json`.
