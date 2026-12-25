---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"product-name-automations-native-clock-icon","title":"Product name Automations uses the native clock icon","tags":["scheduled","automations","naming","icon","desktop"],"kind":"decision","updated":"2026-12-20","verified":"2026-12-20","sources":["gui/init.js","package.json","README.md","src/rpc.ts"],"origin":"user-instruction","review":{"basis":"user-instruction","reference":"Owner request 2026-12-01: rename Scheduled to Automations and use the same icon as automations in the sidebar"},"claims":[{"id":"product-name-automations","type":"decision","status":"active","evidence":["gui/init.js","README.md"]},{"id":"native-clock-icon","type":"decision","status":"active","evidence":["gui/init.js"]},{"id":"internal-ids-unchanged","type":"decision","status":"active","evidence":["package.json","src/rpc.ts"]}]}
---

# Product name Automations uses the native clock icon

The plugin presents as **Automations** everywhere the user sees it: panel tab, mobile view, session panel menu, command palette, header button, dialogs, toasts, empty states and the created project name. It uses the `clock` icon from the Desktop icon catalog, the same as the app's native Automations sidebar entry.

Internal ids stay stable: the package and repository remain `opencode-scheduled`, the RPC id (`opencode-scheduled.paths`) and helper names are unchanged, the `/schedule` command remains, and the configured task directory is not moved, so existing tasks and config keep working.

The build targets `@opencode/plugin` and `@opencode/client` 2.4.3; 2.3.2 did not include the `clock` icon name. Evidence: `gui/init.js`, `src/rpc.ts`, `package.json`, README.
