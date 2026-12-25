---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"project-move-shell-code-rule","title":"A Swarm project move carries code automations paused and reports shell ones; this plugin's file import still skips both and is not used by the move","tags":["automations","scheduled","swarm","project-move","shell","code","card-06"],"kind":"decision","updated":"2026-12-19","verified":"2026-12-19","sources":["README.md","docs/ARCHITECTURE.md","src/transfer.ts"],"origin":"user-instruction"}
---

# Project move: the shell and code rule

- **Owner decision (card 06, recorded on 06.1):** a project move carries shell and code automations, paused.
- **What the host allows:** 2.5.1's `experimental.automation.create` takes prompt and code actions only. So the move
  creates code automations (paused) and reports shell ones by name. A shell automation's source copy keeps running on
  the source machine; the owner recreates it by hand on the target and pauses one of the two.
- **Two import rules, on purpose:** this plugin's file import (`src/transfer.ts`, `veyra-automations` v1) still skips
  shell and code and makes new chats, because its file may come from anywhere. The move carries a project the owner
  already runs, and binds each automation to its moved chat.
- **Independent:** the move goes through the host API from Swarm (`src/move/automations.ts` there). It never calls
  this plugin or reads its file, and this plugin needs nothing from Swarm.

Sources: README.md, docs/ARCHITECTURE.md, src/transfer.ts
