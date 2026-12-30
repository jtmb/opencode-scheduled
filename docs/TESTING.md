# Testing

For child automations, the parent chat stays even when import created it.
Only unshared run chats are cleanup candidates. The `child parent` tests
import, reopen and delete with no runs, multiple runs, a shared parent
and a parent without an ownership record. `deleteParent` and
`deleteParentResult` show the confirmation and result off-screen.

The `delete automation:` cases in `tests/gui-page.test.mjs` simulate task
and chat failures separately. A rejected task deletion keeps the row and
all chats. Once deletion succeeds, a failed cleanup names the chats to
check manually. Keep any chat still used by another automation.

Run from `plugins/scheduled`:

The saved-child cases exercise both Edit and Duplicate with `Reviewer`
and `general`. The child agent shown in the form and sent with the model
variant must match the saved target. New child tasks default to `general`.

`npm run check:gui` includes a wording check for the panel, menus, dialogs
and notifications. Keep the public name “Automation” separate from stable
action keys, the RPC identifier and diagnostic prefix. The test lists those
exceptions explicitly so a new label cannot silently reuse the old name.

The `gui-page.test.mjs` action cases load the actual Desktop panel at 320 px
with a fake server. They check that a shell command and code appear as
plain, read-only text. Opening either detail must send only GET requests
and must not offer the prompt-only editor or duplicate form. The matching
off-screen capture cases are `code:light` and `shell:dark`; `renderedHover`
switches to prompt source before hovering the Markdown control.

The manual-run test checks one request to the selected server's automation
endpoint, never a direct prompt, and rejects duplicate clicks, event triggers,
stale rows and inactive automations. Repair tests simulate a fresh chat,
an occupied composer, another server, a tab switch and plugin disposal.
The only server write for a repair is creation of the chat. A repair draft
contains at most the last 2,000 characters of diagnostic output and is
never submitted by the panel. Use `failed:light` and `failed:dark` to
inspect the action without contacting a server.

```sh
npm run build:gui-core
node scripts/stamp-build-id.mjs
npm run verify
```

Desktop 2.6 loads `gui/init.js`. Verification checks the build fingerprint and generated core,
typechecks the source, runs Bun tests and loads the panel through the synthetic Desktop host with
property validation. The legacy DOM harness is not evidence for this renderer.

For isolated Windows captures, set `AUTOMATIONS_OFFSCREEN_EXE` to the reviewed Desktop 2.6.6
executable and run `node tests/panel-appearance.mjs <output-directory> populated narrow:light empty loading error detail create`.
Other cases: `runs` (the Runs tab with a fired run and its conversation), `code`, `shell`, `failed`, `running`, and
the hover cases `hover` (Export), `importHover`, `rowHover`, `backHover`, `menuHover`, `promptHover`, `renderedHover`,
`formHover`. `editSeconds` opens the Edit form of a "90 seconds" automation through the row menu, and
`editUnsupported` opens one stored as "2 weeks" and presses Save to show the hint and the refusal. `editOnce` opens a one-time automation stored as a UTC instant
in New York (Desktop has no time zone data, so it is shown with a `Z`), and `editRelative` opens one stored as
"in 6 hours" with no known due time and presses Save. The window tests for one-time triggers set `process.env.TZ`
to `Pacific/Honolulu` so the window zone differs from every task zone. A hover case fails unless the host draws the named tooltip (the accessible label alone is always in the
tree, so checking it proved nothing). `tests/gui-page.test.mjs` also draws a run conversation under the props guard: Desktop 2.6.6 refuses
non-numeric sizes such as `maxW: "85%"` and stops drawing the panel (fixed 2026-12-21).
Append `:light` to any case for the light theme. The runner checks the executable and library
before launch, substitutes synthetic data and removes each temporary profile. It does not prove
live server dispatch. The 2026-12-21 visual-standard pass (Kanban vocabulary: a titled header with a
status line, strong names over weak meta, `…` row menus, filled cards, full-width form fields) and
its vision checklist are in `docs/planning/evidence/vf-12-5-remaining-2-6-20261218/visual-standard/automations/`
at the monorepo root; the README images were scaled from those captures. For the live dispatch check use `node tests/live-dispatch.mjs <report.json>`
with `OPENCODE_CLI` pointing to the intended CLI and a loopback fixture provider.

The remote form tests use two simulated servers. They check the model request's chat directory,
the selected variant or agent default, and which server receives the create and resume requests.
Identical automation IDs on different servers must not share status or read timestamps.
Reading a run on one server must leave the other unread after refresh. Only rows in the
active list after filtering are acknowledged. When editing a paused job,
confirm the replacement is paused before deleting the original. A refused pause must remove
the replacement instead. If that cleanup also fails, report the replacement ID and warn that
it may still run. These checks do not establish connectivity to another machine.

The header test runs two simulated child jobs at once. Each parent and its active
run chat should name only its own job. An earlier run, an unrelated chat and a
matching session ID on another server should show the plain clock label. The
unread count remains global, separate from the running label.

## Refresh and row identity

`tests/gui-page.test.mjs` holds pause requests open and checks immediate
status, rollback and protection against an older list. `tests/gui-refresh.test.mjs`
checks queued refreshes, stale server recovery, scoped running labels and
separate unread timestamps for matching IDs on different servers.

The migrated header test drives the ten-second refresh with a fake timer,
holds the first response open, checks the count changing from two to one
to zero with the session switch, and verifies that the spinner stops.

The historical Desktop 2.5 DOM harness `tests/legacy-solid-harness.mjs` and
the retired SolidJS bundle were removed on 2026-12-21 (card 12.5, DoD 1).
Desktop 2.6 loads `gui/plugin.toml`; use `npm run verify` for current source
and window checks.
