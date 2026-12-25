---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"next-run-and-last-result-are-separate","title":"Next run and last result are separate facts; no next run says why","tags":["scheduled","automations","gui","status","next-run"],"kind":"tested-lesson","updated":"2026-12-22","verified":"2026-12-22","sources":["gui/lib/views.js","tests/gui-page.test.mjs"],"origin":"tested-lesson","claims":[{"id":"no-next-run-always-has-a-reason","type":"tested-lesson","status":"active","evidence":["gui/lib/views.js","tests/gui-page.test.mjs"]},{"id":"last-result-is-its-own-fact","type":"tested-lesson","status":"active","evidence":["gui/lib/views.js","tests/gui-page.test.mjs"]}]}
---

# Next run and last result are separate facts; no next run says why

Schedule state, the next run and the last result are shown as separate facts, so one never stands in for another. When there is no next run, `nextRunText` in `gui/lib/views.js` always says why: "None while paused", "None, it has expired", "None, it has finished", or "Not reported" for an active automation with no time. A next run that exists shows its date-time and relative time.

Never use one phrase for paused, finished and not reported; the last run's outcome keeps its own row and failure card. Proof: `tests/gui-page.test.mjs` (Active/Not reported, Paused, Paused after failure, Done, Expired).
