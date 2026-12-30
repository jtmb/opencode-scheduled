# Shared repository memory

This short index points to durable, source-backed project decisions shared by Codex and OpenCode. Keep active assignments and current acceptance status in the project handoff. Existing ChatGPT memory remains intact.

## Notes

- [Automations header always opens the manager](docs/memory/scheduled-header-manager.md)
- [Automations spins only while a task is actually running](docs/memory/scheduled-spinner-only-while-running.md)
- [Scheduled panel opens scoped to the current chat](docs/memory/scheduled-panel-scoped-default.md)
- [Product name Automations uses the native clock icon](docs/memory/product-name-automations-native-clock-icon.md)
- [The Automations header button stays mounted as unread counts change](docs/memory/header-unread-button-stays-mounted.md)
- [A task's own model exists only for new-child-each-run tasks](docs/memory/scheduled-per-task-model.md)
- [Automations export/import: v1 safety, child models, and effective schedule time zone](docs/memory/automations-export-import.md)
- [Pause and resume show at once; one slow server never holds up the list](docs/memory/toggle-does-not-wait-for-refresh.md)
- [A Swarm project move carries code automations paused and reports shell ones; this plugin's file import still skips both and is not used by the move](docs/memory/project-move-shell-code-rule.md)
- [Editing a paused automation pauses its replacement before removing the original](docs/memory/paused-edit-confirms-replacement-paused.md)
- [Seen timestamps are keyed by server and automation, never by automation ID alone](docs/memory/seen-timestamps-keyed-by-server-and-automation.md)
- [VF-14 naming: visible labels say automation, internal keys and RPC stay, and the export file is automations-<count>-<date>.json](docs/memory/vf-14-automation-naming.md)
- [Shell and code automations preview as inert text and offer no Edit or Duplicate, so their action is never converted to a prompt](docs/memory/shell-code-inert-preview-no-prompt-edit.md)
- [Manual Run dispatches once to the owning automation endpoint, only for active non-event fresh rows; failure repair only prepares a bounded unsent draft in a matching empty composer](docs/memory/manual-run-owning-engine-and-repair-draft.md)
- [Automations visual standard on Desktop 2.6 uses Kanban vocabulary](docs/memory/visual-standard-2-6.md)
- [Next run and last result are separate facts; no next run says why](docs/memory/next-run-and-last-result-are-separate.md)
- [The automation form keeps a seconds interval and refuses an interval it cannot show instead of saving its placeholder](docs/memory/edit-form-keeps-seconds-interval.md)
- [Editing a one-time automation keeps its instant; event automations cannot be edited or duplicated by the form](docs/memory/one-time-edit-keeps-instant.md)
- [Saved child agent](docs/memory/saved-child-agent.md)
- [Task deletion and cleanup](docs/memory/task-delete-cleanup.md)
- [Child parent chats](docs/memory/child-parent.md)
- [In a chat on another machine the panel is that machine's copy and reaches only its server](docs/memory/remote-copy-reaches-one-server.md)
