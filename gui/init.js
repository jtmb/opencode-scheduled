"use strict"

const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")
const { createScheduled } = require("./lib/state")
const { createViews } = require("./lib/views")

module.exports = plugin.defineWindow((ctx) => {
  const services = { Store: ctx.services.Store }
  for (const name of ["Server", "Servers", "Sessions", "Tabs", "Layout", "Dialog", "Menu", "Toast",
    "Workspace", "Contracts", "Composer", "Notifications"]) {
    services[name] = ctx.GetService(name)
  }
  const editors = {}
  for (const name of ["search", "name", "prompt", "tz", "onceAt", "everyN", "cron", "expires"]) {
    editors[name] = ctx.CreateEditor("")
  }
  const redraw = ctx.CreateSignal()
  const app = createScheduled(services, editors, {
    changed: () => redraw.Fire(),
    delay: (seconds, run) => task.delay(seconds, run),
    cancel: (handle) => task.cancel(handle),
  })
  const views = createViews(app)
  const version = () => `${app.revision}:${app.editorsKey()}`
  const open = () => app.open()
  function create(input, sessionId) {
    const composer = services.Composer
    const prompt = typeof input === "string" && input ? input : composer && composer.Text ? composer.Text() : ""
    app.open({ mode: "create", prompt, sessionId }, sessionId)
  }

  ctx.AddPanel({
    id: "main", title: "Automations", icon: "clock", width: 480,
    mobile: { title: "Automations", order: 30, kind: "menu", icon: "clock" },
    render: (v, props) => {
      app.setPanelProps(props.sessionId, props.directory, props.active)
      return v.Memo("panel", `${version()}:${props.sessionId}:${props.directory}:${props.active}`, views.panelView)
    },
  })
  ctx.AddDialog({
    id: "automations", title: "Automations", size: "large",
    render: (v) => v.Memo("dialog", version(), views.dialogView),
  })
  ctx.AddMenuItem({
    menu: "session.panel", id: "open", title: "Automations", order: 30, icon: "clock",
    keybind: "opencode-scheduled.open", run: open,
  })
  ctx.AddCommand({ id: "open", title: "Open automations", group: "Automations", section: "session",
    bind: "mod+shift+s", run: open })
  ctx.AddCommand({ id: "create", title: "New automation", group: "Automations", section: "session",
    slash: { name: "schedule", arguments: true }, run: (input) => create(input) })
  ctx.AddCommand({ id: "chats", title: "Open automation chats for this session", group: "Automations",
    section: "session", run: () => app.openScheduledChats() })
  ctx.AddSlot({
    id: "header", at: "session.header", order: 20,
    render: (v, props) => v.Memo("header", `${app.revision}:${props.server || ""}:${props.sessionId}`, () => {
      const session = app.slotSession(props)
      const running = app.runningIn(session) ? app.runningLabel(session) : ""
      const label = ["Automations", running, app.unread ? `${app.unread} unread` : ""].filter(Boolean).join(" · ")
      return ui.button({ key: "automations", icon: "clock", text: app.unread ? String(app.unread) : "",
        label, help: label, variant: "ghost-muted", size: "small", onPress: () => app.open(undefined, props.sessionId) })
    }),
  })
  ctx.AddSlot({
    id: "location-menu", at: "session.location.menu",
    render: (v, props) => ui.button({ key: "create", text: "New automation…", icon: "clock",
      variant: "ghost", onPress: () => create("", props.sessionId) }),
  })
  ctx.Disposing.Connect(() => app.dispose())
  app.configureDirectory(ctx.options.directory || app.core.DEFAULT_SCHEDULED_DIRECTORY)
  app.start()
})
