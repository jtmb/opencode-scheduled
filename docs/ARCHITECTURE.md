# Automations architecture

## Desktop 2.6

`package.json` exposes `gui/plugin.toml` through `./gui-experimental`.
The host loads `gui/init.js` as a Psychoscript window. `src/index.ts` is
separate: it registers the build fingerprint and `opencode-scheduled.paths`
for portable directory expansion and bounded local JSON import. The client
never needs Node filesystem access. A remote file picker uses workspace
access instead. Import targets the local server and fails if it is absent.
In a chat on another machine Desktop runs that machine's copy and refuses it
every other server; import and new automations then target that machine.
The first load finds out which servers refuse, so both wait for it.

`gui/lib/views.js` builds native controls. `gui/lib/state.js` owns row state,
editors, refreshes and actions. `gui/lib/records.js` reads chat, model
and stored records. `gui/lib/api.js` passes the selected server
on each request. `gui/lib/core.js` is generated from `src/gui-core.ts` and
its imports; it is the only compiled part of the window. Never edit it by hand.

## Entry points and scope

The clock, session panel menu and Open automations command open the same
480 px panel. With no session, the manager uses a dialog. `/schedule`
and the location menu open the editor. The This session switch filters by
server as well as chat; it does not change the global unread count.
The header keeps a clock and optional number. Its hover text names only
runs linked to that chat. The panel spinner requires a running automation,
not just an overdue schedule or unknown status.

## Storage and refresh

The server owns definitions and execution. The global `state` store retains
`seen`, `history` and `owned` as JSON strings. Keys combine server ID, a NUL
separator and automation ID. A single-server view can read old unqualified
records. History stores up to 20 records per key; the Runs preview shows up
to eight. A matching name or folder alone does not prove chat ownership.

The window reloads lists every ten seconds and checks running state every
five seconds. A failed server keeps stale rows; it cannot authorize a manual
run. A newer refresh requested while loading is coalesced into a follow-up.

**Instant pause and resume** (card 11, vf-11). The owner saw pause and resume take up to 30 s, because the toggle
waited for a full refresh of every server before changing the row or freeing the button. Now:
- `patchStatus(key, status)` shows the new status at once, and a failed host call puts the old one back,
  with a toast.
- That status is an overlay until the action settles (`settleStatus`). A list already in flight, or the 10 s poll,
  cannot put the old status back while the host call is pending.
  - Each patch returns a token. An action settles, or rolls back, only its own patch, so in the standalone manager
    (list and detail side by side) one view finishing never drops the other's pending status.
- The button is free as soon as the host answers; the refresh runs in the background.
- `load()` gives each server `SERVER_LIST_TIMEOUT_MS` (8 s). A server that does not answer keeps its last known
  rows, marked `stale`, and never holds up the others.
- A refresh asked for while a load runs is queued and runs once after it. It used to be dropped, so a pause showed
  only at the next 10 s poll.

## Actions

Details shows a prompt, shell command or code and optional JSON arguments.
Only the prompt editor can create replacements. For paused edits, confirm
that the replacement is paused before removing the original. On failure,
try to remove the replacement and report unsuccessful cleanup explicitly.

Run automation posts the ID, not the displayed source, to the owning
server's `/api/experimental/automation/<id>/run` endpoint. Active, fresh,
non-event rows are eligible. The pending request disables duplicate clicks.
Failure repair creates a chat in the same project, checks the selected tab,
server, session and directory, then fills only an empty composer. It does
not submit. The last 2,000 characters of output are diagnostic data.

## Transfer boundaries

Because the engine owns the automations, other components can change them
without this plugin. Swarm's project move (card 06.6) creates, pauses and
deletes them through the same host API, and never calls this plugin or reads
its `veyra-automations` file. The two import rules differ on purpose:

- **This plugin's import** (`src/transfer.ts`) brings automations from a file
  of unknown origin. It skips shell and code actions and makes new chats.
- **The project move** carries a project the owner already runs. It binds each
  automation to its moved chat, moves code actions paused (owner decision
  06.1), and reports shell actions, which the host's create API cannot take.

The panel shows moved automations like any others, after the next list refresh.

The optional `opencode-swarm.nodes` v2 contract provides remote choices.
The normal local panel works without Swarm. See [Testing](TESTING.md) for
isolated verification, including the simulated services and their limits.
