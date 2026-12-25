---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"scheduled-header-manager","title":"Automations header always opens the manager","tags":["scheduled","desktop","navigation"],"kind":"decision","updated":"2026-12-20","verified":"2026-12-20","sources":["README.md","gui/init.js","tests/gui-page.test.mjs"]}
---

# Automations header always opens the manager

The chat-header **Automations** button opens the manager for that chat even when no scheduled task belongs to it. The click must not branch on task count, wait for the first automation fetch, or route to a destination chat. The panel menu item (`session.panel`) and the **Automations** command are the other manager entry points.

Direct navigation to linked automation chats is a separate palette command, **Open automation chats for this session**. Its no-match hint and one/many branches must not take over the header button.
