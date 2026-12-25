# Automations (opencode-scheduled) — handoff

Last updated: 2026-12-01. Component `plugins/scheduled`: the **Automations** GUI
plugin for OpenCode Desktop (version 0.1.0, package id `opencode-scheduled`).
Product documentation is `README.md`; the code map is `docs/ARCHITECTURE.md`.

## What it is

A docked **Automations** side panel for OpenCode Desktop. A task is a saved prompt
plus a schedule (once, every N minutes/hours/days, or a cron expression) kept in
OpenCode's own `experimental.automations` engine. The plugin runs no scheduler
and patches nothing in the app; it lists each connected server's tasks, creates
and manages their chats, and keeps a local history of runs.

## Current state

- The task-row actions menu with Delete, the spinner that turns only while a
  task is actually running, the panel opening scoped to the current chat, the
  conservative delete rule with the child-run chat cascade, and the
  documentation in this file and `docs/ARCHITECTURE.md` are committed and
  published. The Automations rename is private `7436e8d` plus memory `970f3d5`,
  and public `83e7e88` plus memory `9d44c353`. Desktop 2.6 loads the native
  `gui/plugin.toml` window. The legacy Desktop 2.5 bundle
  (`dist/gui-experimental.cjs`), its Solid sources and its DOM harness were
  removed on 2026-12-21 (card 12.5, DoD 1); rebuild `gui/lib/core.js` with
  `npm run build:gui-core` after any change under `src/`.
- Delete removes a chat only when the plugin's `owned` store record names that
  exact session. The old "configured project folder and same title" fallback is
  gone: a same-titled user chat is kept, and the confirmation names the chat that
  stays.
- Deleting a **new child each run** task cascades with confirmation to the run
  chats the engine named `ses_<automation id>_<run>`, found by listing the task's
  directory; a run chat still reported running is kept.
- 2026-12-14 (card `mxo4zhay-e-0cxqpb`): per-task model. The host (2.5.1) allows a
  model only on **New child chat each run** tasks, so the form offers **Model** /
  **Agent default** there, keeps a stored model on edit and duplicate (even one the
  server no longer lists, with a notice), and **Run task** on a child task now calls
  `automation.run` instead of prompting the previous run's child chat (a defect
  found here). Tasks in an existing chat show that they use the chat's model.
  7 new harness tests fail on the previous bundle and pass now; full `bun test`
  87 pass, 0 fail (`docs/planning/evidence/job-model-20261214.log`). Live dispatch
  proof: `node tests/live-dispatch.mjs <report.json>` starts a private headless
  OpenCode server (synthetic home, loopback stand-in provider with three models)
  and passed 7/7 on 2.5.1: timed child → its model, manual run → its model, Agent
  default → default model, ordinary turn unchanged, session-target model rejected
  (`docs/planning/evidence/live-dispatch-20261214.json`). It removes its scratch.
- 2026-12-15 (same card): the live dispatch proof gained two checks and now passes
  9/9. A model the provider does not offer is refused at create (HTTP 400, no
  request). A saved model removed later makes the run fail with "Model … is not
  available" (`lastOutcome: failed`); the server was restarted on the same database
  with the model removed, and zero requests were sent. The form was clicked in an
  isolated packaged Desktop window (the repository's
  `scripts/acceptance/desktop-ui-pass.mjs --plan=model-picker`; evidence the
  repository's `docs/planning/evidence/model-picker-20261215/`): header button →
  panel → New task → Send to "New child chat each run" shows Model with "Agent
  default" and the server's models; "This session" shows the chat-model note
  instead. The stand-in model received 0 requests while the panel and form were
  open. That pass found the Model button blank for Agent default (the host Select
  shows nothing for an empty value); it now has the placeholder "Agent default",
  pinned by a harness assertion. Final: typecheck 0, build 0, `bun test` 87 pass;
  bundle sha256 `55221A6C…BCA3`. The card 10 spinner pass was repeated on this
  bundle, with the same results.
- 2026-12-15 (same card, review fixes): variants are offered as their own choices
  (`provider/model#variant`) in both child and new-chat modes. A stored variant the
  server lists is no longer called "not listed". The child catalog is read for the
  chat's own directory. The catalog has loading/ready/error states: "not listed"
  appears only after a successful load, and a failed load says the stored choice is
  kept (offline edit). A child job's Run task stays unavailable while the engine
  still runs it (no 5 s re-enable). The Prompt field has `aria-label="Prompt"`.
  `live-dispatch.mjs` now gives the creating chat an explicit model and compares it
  before and after (9/9). Live remote target (the repository's
  `scripts/acceptance/desktop-ui-pass.mjs --plan=remote-model`, with
  `scripts/acceptance/remote-fixture.mjs`): a second private server is added in
  Settings → Server → Add server → Use password, and a chat on it is opened. A job
  "New child chat each run" with Model = Beta, every minute, is created there and
  stored on the remote as `to.model = fixture/beta`. The clock run and Run task each
  reached the remote provider as `beta` (runCount 2). Evidence: the repository's
  `docs/planning/evidence/model-remote-20261215/`. Keyboard only: Enter, ArrowDown,
  Enter on the Model field chooses a model, with focus kept
  (`docs/planning/evidence/model-picker-20261215/06-2b-model-chosen-by-keyboard.png`).
  The per-job model block now has 16 tests; on the d7d2045 bundle 15 fail and 1
  passes (`docs/planning/evidence/job-model-before-d7d2045.md`). Final bundle sha256
  `E9E01D1C…D7F5`; all Desktop evidence above was rerun on it.
- 2026-12-14 (card `mxo507zq-14-axy2sq`): the header spinner is scoped to its own
  chat and server. Before, one window-wide `running` value lit every chat header.
  Five new harness tests failed on the old bundle and pass now (`bun test` 80 pass,
  0 fail); evidence `docs/planning/evidence/spinner-scope-20261214.log`. Live check
  on 2026-12-15 in an isolated packaged Desktop window (the repository's
  `scripts/acceptance/desktop-ui-pass.mjs --plan=spinner`): two chats, each with a
  job held in progress by the stand-in model. Chat A's header stayed idle while
  only B ran. Each header spun while both ran. B's stopped when its run finished
  while A's kept spinning, then both were idle. The host's own busy times matched
  at every step. Evidence: the repository's `docs/planning/evidence/spinner-20261215/`
  (7 captures and the step report). Final checks: typecheck 0, build 0, `bun test`
  87 pass / 0 fail; bundle sha256 `0DB77D22…4958`.
- The running spinner reads the engine's `data.session.status` for the run chat,
  so a child run counts in a chat this window never opened. Without an engine
  status and without synced busy times, a recent run start is shown as
  `<task>: run status unknown`, never as idle. A shared chat busy with the user's
  own turn still does not spin.
- Registration: one side panel (`main`, side region, width 560), one
  `session.panel` menu item (`open`, whose `keybind` is the plugin's own
  `<id>.open` command), commands `chats`, `open` (`mod+shift+s`) and `create`
  (`/schedule`), and two slots, `session.header` and `session.location.menu`.
  There is no Settings page.
- Product name (2026-12-01): the user-facing name is **Automations**, matching
  the app's native entry. The package id `opencode-scheduled`, the store keys,
  `ScheduledRpc`, the `${ctx.id}:main` panel key and the `/schedule` slash
  command are unchanged. Every icon-bearing surface (mobile view, `session.panel`
  menu, header button, location menu) uses the native `clock` icon, and the side
  tab's `label` renders that clock beside **Automations** while `title`
  ("Automations") stays the accessible name.
- New task chats are created in a project the plugin names **Automations**
  (`project.update`). The create path renames the session's local project in the
  configured directory whenever its name is not already "Automations", so a
  project previously named "Scheduled" or a custom-named project is renamed on
  the next task-chat creation there. The owner's configured directory is not
  moved: the current install keeps `~/Scheduled`.
- Built against the `@opencode/plugin` and `@opencode/client` 2.4.3 packages
  (`package.json` and `bun.lock`); that is the API of Desktop 2.4.3, where
  `IconName` includes `clock` and `PanelTab.label` exists. The bundle was not
  changed beyond the rebuild.

## Verified locally (historical, 2026-12-01 rename)

The current figures are in the dated entries above (2026-12-15: typecheck 0, build 0,
`bun test` 87 pass; bundle `0DB77D22…4958`). This table records the earlier rename.
These ran on the files of that time with the headless test harness, which loads the
built bundle with stand-in host components. It is not a run of the packaged app.

| Check | Command | Result |
| --- | --- | --- |
| Types | `npx --yes bun run typecheck` | exit 0 |
| Tests | `npx --yes bun test` | 74 pass, 0 fail, 339 `expect()` calls (includes the new clock/label assertions); before the delete/spinner change the same suite was 67 pass, 0 fail, 305 calls, and the five new harness assertions failed against the old bundle |
| Build | `npx --yes bun run build` | exit 0 |
| Bundle syntax | `node --check dist/gui-experimental.cjs` | exit 0 |
| Bundle identity | SHA-256 of `dist/gui-experimental.cjs` | after the rename and the 2.4.3 bump: `D55C61051243BA0A4085B21EBA570EE5F449F55EDF3BA90EE5C82D4E09633B37`; before: `10D1F92E21FE81821FD932DC68561FE3E65C1BFDBBF1B35E87F37BFE2A4934E9` |

## Not verified in the packaged app

Implemented and covered by the local tests, but not exercised in the running
app: deleting a task from its row menu (including the child-run cascade). The
header spinner (engine status, per-chat scope) was exercised on 2026-12-15 in an
isolated packaged Desktop window (entry above; the repository's
`docs/planning/evidence/spinner-20261215/`), and the header's **Automations**
label and `clock` icon show in those captures. The isolated probe opens chats and
reads headers from inside the window (`scripts/acceptance/desktop-ui-probe`), so
the old lack of a keyboard route no longer blocks checks.

## Open work, in order

1. Look at deleting a task from its row menu (including the child-run cascade)
   in the packaged app, using the isolated probe.
2. (Done 2026-12-14/15.) The memory note
   `docs/memory/scheduled-spinner-only-while-running.md` names the engine status,
   the unknown state and the per-chat scope, and was re-verified after the live pass.
3. The build target is now 2.4.3 (`@opencode/plugin` and `@opencode/client`),
   matching Desktop 2.4.3. On an older host the `clock` icon may not resolve and
   `PanelTab.label` may be ignored; no older host was tested. The engine's
   run-chat naming rule (`ses_<automation id>_<run>`, `ses_aut_` prefix) is
   repeated in `src/gui.tsx` because the GUI bundle may not import that package;
   re-check it if the target moves again.
4. `docs/monorepo-surfaces.md` still records this component as having no
   `HANDOFF.md`; it has one. Build owns that table.
5. The product-name decision is recorded through the reviewed helper as
   `docs/memory/product-name-automations-native-clock-icon.md` (origin
   `user-instruction`, owner request 2026-12-01): the name is **Automations**, the
   sidebar/menu/header/location-menu icon is the native `clock`, and the 2.4.3
   packages are the build target; internal ids and the configured `~/Scheduled`
   directory stay unchanged.
6. `repo_memory.py check plugins/scheduled` reports `source-changed` for the
   three older notes because README, `src/gui.tsx` and the harness changed in this
   rename. Their claims still match the current code; re-verify them on the next
   memory-curator pass. The new note itself has no findings.

## Rerun the checks

```powershell
npm run build:gui-core
node scripts/stamp-build-id.mjs
npm run verify
```

None of these needs the packaged app.
