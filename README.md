<!-- plugin-readme: v1 ui -->
<p align="center"><img src="assets/splice.png" width="224" height="224" alt="Splice, the house mascot: an ink-drawn cyborg with a cable braid and red accents"></p>
<h1 align="center">Automations</h1>
<p align="center">Cron, interval and one-shot automations for OpenCode Desktop, in a panel docked beside your chat.</p>
<p align="center"><a href="#installation">Installation</a> · <a href="setup.md">Setup guide</a> · <a href="#features">Features</a> · <a href="#documentation">Documentation</a></p>
<p align="center"><img src="assets/readme/hero.png" width="800" alt="Three automations in the panel beside a sample chat"></p>

---

Use the clock beside your chat to see what runs, when it runs and where the
results go. OpenCode's own server runs the automations. The panel does not
start a separate scheduler.

## Features

### Find a running automation

The panel names the running automation. **This session** starts on. Turn it
off to search across chats. Filter by status or search for an ID, schedule,
prompt, command or code. The header clock counts unread runs across chats;
its hover label names running automations for the current chat only.

<p align="center"><img src="assets/readme/automations-panel.png" width="800" alt="Water plants is running while the other two automations are paused or done"></p>

### Create an automation

Choose **New automation** or type `/schedule` with your prompt. Pick a chat,
a one-time, interval or cron schedule, a time zone and an optional expiry.
A new child chat can use a model and variant of its own. An existing chat
uses its current model.

<p align="center"><img src="assets/readme/create-automation.png" width="800" alt="New automation form with a chat target, cron presets and expiry"></p>

### Inspect code and arguments

Open **Details** to read a prompt, code or shell command. Viewing source
never runs it. Only prompts have **Edit** and **Duplicate**. For an active,
non-event automation, **Run automation** asks its server to run it now.
Use **Runs** to inspect recent outcomes and output.

**Schedule** says whether the automation is active, paused, done or expired.
**Last run** is separate, because an active automation can have failed last
time; its row in the list then also says **Last run failed**. **Next run**
gives the time in your time zone, or says why there is none: paused, finished,
expired, or not reported by the server.

<p align="center"><img src="assets/readme/inspect-code.png" width="800" alt="Code returning 42 with a separate JSON arguments block and expiry date"></p>

### Investigate a failure

**Draft a fix in a new chat** creates a chat in the automation's project and
prepares a message with up to 2,000 characters from the end of the error.
Review the draft before sending it. If the destination changes or the
composer already has text, the panel leaves it alone.

<p align="center"><img src="assets/readme/repair-draft.png" width="800" alt="Soil sensor offline error and the button to draft a fix"></p>

## See it in action

<p align="center"><img src="assets/readme/demo.gif" width="800" alt="Opening Water plants, then switching from rendered Markdown to prompt source, then the Runs tab with run 2 and its conversation"></p>

These frames come from Desktop's off-screen renderer with synthetic data.

## Installation

```text
Read setup.md in this plugin (plugins/scheduled/setup.md in the monorepo). Preview changes first, preserve settings and permissions, check existing automations before enabling the engine, then install and verify the panel.
```

**Prefer the terminal?** From a checkout of the plugin, with Node and Bun installed:

```sh
bun install --frozen-lockfile
npm run verify
```

Follow [the setup guide](setup.md) for registration, backup and rollback.

## Usage

Open **Automations** from the panel menu or use **Open automations** in the
command palette (`Ctrl+Shift+S` on Windows). With no chat, the manager opens
in a dialog. **Open automation chats for this session** opens a linked chat
or lists the choices. The row menu offers pause, resume and delete where
applicable. Read the confirmation before deleting: owned chats may also be
removed. Editing replaces the automation and resets its run count.

### Export and import automations

Two buttons beside **New automation** move automations between machines and projects:

- **Export automations** (download icon) saves `automations-<count>-<date>.json`. When a filter or the "This session" switch
  hides some, it asks whether to export all of them or only the ones shown. The file holds each automation's name,
  schedule, prompt, target, expiry and state, plus the ID of the chat it uses (so an import can find that chat
  again) and the chat's model when known. It never holds run history, output, counters, automation IDs, folder paths
  or chat titles.
- **Import automations** (open-file icon) reads such a file and shows what will happen before anything is created:
  - An automation whose name is already used here is skipped.
  - Shell and code actions are skipped: an import never brings in commands to run. Create those by hand if you
    trust them.
  - An automation whose chat is not on this machine gets a new chat in the Automations project, with the exported
    model. It never points at a missing chat.
  - Imported automations start **paused**; resume each one when you are ready. One that cannot be paused is removed
    again and reported, with a warning if cleanup fails.
  - Automations are imported into this computer's own OpenCode server, named in the confirmation, never into a Swarm
    node. When a filter or search shows none of them, Export offers only "All automations".

The file format is `{ "format": "veyra-automations", "version": 1, "exportedAt", "automations": [...] }`. Files over
5 MB or 500 automations, of another format or of a newer version are refused with the reason. A bad entry is listed
as skipped, and the rest still import.

**Moving a whole project to another Swarm machine is different.** Swarm's project move (when Swarm is installed)
copies the project's automations through OpenCode's own automation API, not through this file or this plugin. It
keeps each one on the project's moved chat rather than making a new one, moves code actions paused, and reports shell
actions it cannot create (those keep running on the old machine until you recreate them by hand). Automations needs nothing from Swarm for this, and Swarm needs nothing from Automations.
See Swarm's `docs/PROJECT-MOVE.md`, "Automation phase".

### Run on another Swarm node

With an optional compatible Swarm provider (`opencode-swarm.nodes` v2), pick
**Run on** and a project on the connected node when creating a new chat.
That server runs the automation. No second machine is needed for local use.

## Configuration

Merge the entry with existing settings. Do not enable a disabled automation
engine without reviewing stored automations first.

```jsonc
{
  "plugins": [
    { "package": "./plugins/scheduled", "options": { "directory": "~/Automations" } }
  ]
}
```

`directory` sets the project folder for new automation chats. The server
expands `~` and environment variables. Without an override, the existing
`~/Scheduled` path is retained for compatibility; no folders are moved.

## Requirements

- OpenCode Desktop 2.6 with Psychoscript contract 1.21 or later and the native automation engine.
- A registered project directory for new chats and a connected server.
- Node.js 24 and Bun for development and verification.

## Documentation

- [Setup guide](setup.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Testing](docs/TESTING.md)

## Limits

- The server must be running. Unattended runs may wait for tool approvals.
- The panel records recent runs locally. The server supplies only the latest result.
- Chat ownership is local. Without ownership records the panel keeps the chats.
- The Swarm picker needs another connected node and is not pictured.
- File import skips code and shell actions. Export files can contain private
  prompts and source; keep them somewhere you trust.

## Credits and licence

Automations continues the history of `chucky747/opencode-scheduled`; the public
canonical repository is `jtmb/opencode-scheduled`. MIT licence.

Logo: `assets/splice.png` from
[jtmb/computer-use](https://github.com/jtmb/computer-use) (MIT); 448×448, 2× the
224×224 display size, downscaled from the 1024×1024 original.
