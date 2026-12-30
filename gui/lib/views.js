// The Automations Psychoscript views for OpenCode 2.6 (card 12.5): the side panel (list, filters, session scope,
// search, detail with Details/Runs, create/edit/duplicate form) and the no-session dialog (list and detail side by
// side, or the form). Ported from the 2.5 SolidJS GUI (src/gui.tsx). All host access goes through the state object
// (gui/lib/state.js); this file only draws ui.* trees.
"use strict"

const helpers = require("./ui")
const ui = helpers.ui
const TONE = helpers.TONE
const body = helpers.body
const meta = helpers.meta
const title = helpers.title
const screen = helpers.screen
const button = helpers.button
const iconButton = helpers.iconButton
const field = helpers.field
const titled = helpers.titled
const rowHelper = helpers.row
const rule = helpers.rule
const card = helpers.card
const emptyState = helpers.emptyState
const dot = helpers.dot

function toneColor(tone) {
  if (tone === "success") return TONE.success
  if (tone === "warning") return TONE.warning
  if (tone === "danger") return TONE.danger
  return TONE.faint
}
function rowId(row) {
  return `${row.server}:${row.id}`
}
function textNode(content, key, props) {
  return body(content, key, props)
}
function errorNotice(key, text) {
  return ui.box({ key: key + ":box", px: 12, pt: 8, minW: 0 }, [helpers.alert(key, text)])
}

function createViews(app) {
  const core = app.core
  const editors = app.editors

  function statusDot(row, key) {
    return dot(key, core.statusTone(row))
  }

  function subtitle(surface, row, docked) {
    const prompt = row.action && row.action.type === "prompt"
    const parts = [prompt ? "Prompt" : app.destination(row), core.cadence(row)]
    if (prompt) parts.push(core.targetsChat(row, docked) ? "In this chat" : app.listDestination(row))
    if (row.multiServer) parts.unshift(row.serverLabel || row.server)
    if (row.stale) parts.push(`Not updated: ${row.serverLabel || row.server} did not answer`)
    return parts.join(" · ")
  }

  function activityItem() {
    if (!app.activity()) return ui.spacer({ key: "activity-gap" })
    const items = []
    if (app.runningRows().length > 0) items.push(ui.loader({ key: "activity-spinner", size: 12 }))
    items.push(meta(app.runningLabel(), "activity-label", { color: TONE.muted, truncate: true, noWrap: true }))
    return ui.row({ key: "activity", gap: 5, align: "center", grow: 1, minW: 0, label: app.runningLabel() }, items)
  }

  function transferButtons(surface) {
    return [
      iconButton("export-automations", "download", "Export automations", {
        disabled: surface.importing,
        onPress: () => { void app.exportNow(surface) },
      }),
      iconButton("import-automations", "open-file", "Import automations", {
        disabled: surface.importing,
        onPress: () => { void app.importNow(surface) },
      }),
    ]
  }

  function filterTabs(surface) {
    const counts = app.counts(surface)
    const tabs = [
      { id: "all", label: `All ${counts.all}` },
      { id: "active", label: `Active ${counts.active}` },
      { id: "paused", label: `Paused ${counts.paused}` },
      { id: "done", label: `Done ${counts.done}` },
    ]
    return helpers.tabsStrip("filter-tabs", tabs, surface.filter, (id) => app.setFilter(surface, id))
  }

  // ---- rows --------------------------------------------------------------------------------------------------------
  function rowFrame(surface, row, docked) {
    const rk = rowId(row)
    const tone = core.statusTone(row)
    const unread = !!row.lastRunAt && row.lastRunAt > app.seenAt(row.key)
    const menuKey = "row-menu:" + rk
    const left = [
      ui.row({ key: "head", gap: 8, align: "center", minW: 0 }, [
        statusDot(row, "dot"),
        title(row.name, "name", { grow: 1, minW: 0, truncate: true, noWrap: true }),
        unread ? dot("unread", "success") : null,
        meta(app.sessionRuntime(row) === "running" ? "Running" : core.statusLabel(row), "status", { color: app.sessionRuntime(row) === "running" ? TONE.info : TONE.muted, shrink: false, noWrap: true }),
      ].filter(Boolean)),
      ui.box({ key: "sub-indent", pl: 14, minW: 0 }, [meta(subtitle(surface, row, docked), "sub", { truncate: true, noWrap: true })]),
      // The schedule and the last result are separate facts: an active automation can have failed last time.
      row.status === "active" && (row.nextDueAt || row.lastOutcome === "failed") ? ui.row({ key: "next-indent", pl: 14, gap: 4 }, [
        row.nextDueAt ? meta(`Next ${core.relative(row.nextDueAt, app.now)}`, "next") : null,
        row.nextDueAt && row.lastOutcome === "failed" ? meta("·", "next-dot") : null,
        row.lastOutcome === "failed" ? meta("Last run failed", "last-failed", { color: TONE.danger }) : null,
      ].filter(Boolean)) : null,
    ].filter(Boolean)
    return ui.frame({
      key: "row:" + rk,
      direction: "row",
      gap: 8,
      align: "start",
      px: 10,
      py: 8,
      radius: 6,
      hover: "surface-hover",
      selected: surface.selected === row.key,
      focusable: true,
      role: "button",
      label: row.name,
      keys: ["Enter"],
      onKey: (event) => {
        if (event && (event.keyName === "Enter" || event.key === "Enter")) app.selectRow(surface, row.key)
      },
      onPress: () => app.selectRow(surface, row.key),
    }, [
      ui.col({ key: "main", gap: 2, grow: 1, minW: 0 }, left),
      ui.box({ key: "menu", shrink: false }, [
        iconButton(menuKey, "outline-dots", `Actions for ${row.name}`, {
          disabled: app.isBusy(row.key),
          onPress: () => { void app.openTaskMenu(row, menuKey, surface, false) },
        }),
      ]),
    ])
  }

  function rowsList(surface, rows, docked) {
    return ui.col({ key: "rows", gap: 2, minW: 0 }, rows.map((row) => rowFrame(surface, row, docked)))
  }

  function listBody(surface, docked) {
    if (app.error && !app.rows.length) {
      return ui.row({ key: "retry-row", px: 6, pt: 4 }, [
        ui.button({ key: "retry", text: "Retry", icon: "refresh", variant: "neutral", size: "small", onPress: () => { void app.load() } }),
      ])
    }
    if (app.loading && app.rows.length === 0) {
      return ui.box({ key: "initial-loading", px: 12, py: 24 }, [helpers.loading("loading-automations", "Loading automations…")])
    }
    const filtered = app.filteredRows(surface)
    if (!filtered.length) {
      if (surface.scoped && docked && app.scopedRows(surface).length === 0) {
        return emptyState("empty-scope", "No automations for this session", "Schedule a prompt to run in this chat.")
      }
      if (app.rows.length === 0) {
        return emptyState("empty-all", "No automations yet", "Create a prompt that runs on its own schedule in the Automations project.")
      }
      return emptyState("empty-filter", "Nothing matches this filter", "Try another filter or clear the search.")
    }
    return rowsList(surface, filtered, docked)
  }

  // ---- detail ------------------------------------------------------------------------------------------------------
  function historyForRow(row) {
    const latest = core.latestRun(row)
    const stored = app.historyFor(row)
    if (!latest) return stored.slice(0, 8)
    const recorded = stored.find((entry) => entry.run === latest.run && entry.at === latest.at)
    return [recorded || latest].concat(stored.filter((entry) => entry.run !== latest.run)).slice(0, 8)
  }

  function promptPreview(surface, promptText) {
    return ui.col({ key: "prompt-preview", gap: 4, pb: 12, minW: 0 }, [
      ui.row({ key: "prompt-head", align: "center", justify: "between" }, [
        title("Prompt", "prompt-label"),
        iconButton("prompt-toggle", surface.promptRendered ? "outline-code-brackets" : "file-document", surface.promptRendered ? "Show prompt source" : "Render prompt as Markdown", {
          onPress: () => app.setPromptRendered(surface, !surface.promptRendered),
        }),
      ]),
      ui.col({ key: "prompt-content", fill: "surface-2", border: "border-weak", borderWidth: 0.5, radius: 8, maxH: 460, scrollY: true, px: 12, py: 8, minW: 0 }, [
        surface.promptRendered
          ? ui.markdown({ key: "prompt-markdown", source: promptText, size: 13, lineHeight: 18 })
          : ui.code({ key: "prompt-code", content: promptText, language: "text", wrap: true }),
      ]),
    ])
  }

  /** Why there is no next run, never one phrase for paused, finished and not reported. */
  function nextRunText(row) {
    if (row.status === "paused") return "None while paused"
    if (row.status !== "active") return row.lastOutcome === "expired" ? "None, it has expired" : "None, it has finished"
    return row.nextDueAt ? `${core.dateTime(row.nextDueAt)} · ${core.relative(row.nextDueAt, app.now)}` : "Not reported"
  }

  function detailRow(key, labelText, valueNodes, last) {
    const values = Array.isArray(valueNodes) ? valueNodes : [textNode(valueNodes, key + ":value", { wrap: true, selectable: true })]
    return ui.col({ key: key, gap: 0, minW: 0 }, [
      ui.row({ key: key + ":row", gap: 16, py: 8, align: "start", minW: 0 }, [
        body(labelText, key + ":k", { color: TONE.muted, shrink: false, w: 110 }),
        ui.col({ key: key + ":v", gap: 2, grow: 1, minW: 0 }, values),
      ]),
      last ? null : rule(key + ":rule"),
    ].filter(Boolean))
  }

  function detailsPane(surface, row) {
    const items = []
    if (row.lastOutcome === "failed" && row.status !== "done") {
      items.push(ui.col({ key: "failed-card", gap: 8, w: "full", minW: 0, fill: "surface-2", border: TONE.danger, borderWidth: 0.5, radius: 8, px: 12, py: 10 }, [
        helpers.alert("failed-run", "Last run failed"),
        row.lastOutput ? ui.code({ key: "failed-output", content: row.lastOutput, language: "text", wrap: true }) : null,
        ui.row({ key: "repair-row", gap: 8 }, [
          ui.button({ key: "repair-draft", text: "Draft a fix in a new chat", variant: "neutral", size: "small",
            disabled: !row.directory || row.stale || app.isBusy(row.key), onPress: () => { void app.repairDraft(row) } }),
        ]),
      ].filter(Boolean)))
    }
    const action = row.action || {}
    if (action.type === "prompt") items.push(promptPreview(surface, action.prompt))
    else {
      const source = action.type === "shell" ? action.command : action.type === "code" ? action.code : undefined
      items.push(ui.col({ key: "action-preview", gap: 4, pb: 12, minW: 0 }, [
        title(app.destination(row), "action-label"),
        typeof source === "string" && source.length
          ? ui.code({ key: "action-source", content: source, language: action.type === "shell" ? "bash" : "javascript", wrap: true })
          : meta("Source unavailable", "action-unavailable", { color: TONE.muted }),
      ]))
      if (action.type === "code" && action.args !== undefined) {
        items.push(title("Arguments", "args-label"))
        items.push(ui.code({ key: "action-args", content: JSON.stringify(action.args, null, 2), language: "json", wrap: true }))
      }
    }
    const rows = []
    rows.push(detailRow("detail-schedule", "Schedule", core.statusLabel(row)))
    rows.push(detailRow("detail-next-run", "Next run", nextRunText(row)))
    if (row.expires && row.status !== "done") rows.push(detailRow("detail-expiry", "Expires", core.dateTime(row.expires)))
    const lastRunNodes = row.lastRunAt
      ? [
        textNode(`${core.dateTime(row.lastRunAt)} · ${core.relative(row.lastRunAt, app.now)}`, "detail-last-run-when", { wrap: true, selectable: true }),
        row.lastOutcome
          ? textNode(core.outcomeLabel(row.lastOutcome), "detail-last-run-outcome-text", { color: row.lastOutcome === "failed" ? TONE.danger : TONE.strong })
          : null,
      ].filter(Boolean)
      : "Not run yet"
    rows.push(detailRow("detail-last-run", "Last run", lastRunNodes))
    rows.push(detailRow("detail-runs", "Runs", String(row.runCount)))
    rows.push(detailRow("detail-created", "Created", core.dateTime(row.time && row.time.created)))
    if (action.type === "prompt") {
      rows.push(detailRow("detail-chat", "Chat", app.destination(row)))
      rows.push(detailRow("detail-model", "Model", app.modelLabel(row)))
    }
    rows.push(detailRow("detail-folder", "Folder", row.directory || "No folder", !row.multiServer))
    if (row.multiServer) rows.push(detailRow("detail-server", "Server", row.serverLabel || row.server, true))
    items.push(card("detail-rows", rows))
    return ui.col({ key: "details-pane", gap: 8, w: "full", minW: 0 }, items)
  }

  function runChatView(row, entry, history) {
    if (!core.hasRunDestination(entry)) return meta("No conversation recorded for this run.", "run-chat-none", { color: TONE.muted })
    const record = app.ensureRunMessages(row, entry)
    if (!record) return meta("No conversation recorded for this run.", "run-chat-none", { color: TONE.muted })
    if (record.error) return helpers.alert("run-chat-error", record.error)
    let entries = []
    if (!record.loading) {
      try {
        entries = core.chatEntries(core.messagesForRun(record.messages, entry, history))
      } catch (error) {
        entries = []
      }
    }
    if (record.loading && entries.length === 0) {
      return ui.row({ key: "run-chat-loading", role: "status", label: "Loading conversation", gap: 8, align: "center", justify: "center", py: 16 }, [
        ui.loader({ key: "run-chat-loader", size: 16 }),
        meta("Loading conversation…", "run-chat-loading-text"),
      ])
    }
    if (!record.loading && entries.length === 0) return emptyState("run-chat-empty", "No matching messages", "No unambiguous conversation was found for this run.")
    return ui.col({ key: "run-chat", gap: 12, minW: 0 }, entries.map((item, index) => {
      if (item.kind === "user") {
        return ui.row({ key: "msg:" + index, justify: "end", minW: 0 }, [
          // 2.6.6 accepts only numeric sizes ("85%" stopped the panel drawing); cap the bubble at a readable width.
          ui.box({ key: "msg:" + index + ":bubble", maxW: 480, shrink: true, fill: "surface-2", border: "border-weak", borderWidth: 0.5, radius: 8, px: 11, py: 8, minW: 0 }, [
            body(item.text, "msg:" + index + ":text", { wrap: true }),
          ]),
        ])
      }
      return ui.box({ key: "msg:" + index, minW: 0 }, [ui.markdown({ key: "msg:" + index + ":md", source: item.text, size: 13, lineHeight: 18 })])
    }))
  }

  function runsPane(surface, row) {
    const history = historyForRow(row)
    if (!history.length) return emptyState("no-runs", "No runs yet", "Runs appear here after the automation runs.")
    let active
    if (surface.selectedRun !== undefined) active = history.find((entry) => entry.run === surface.selectedRun)
    if (!active) active = history[0]
    // Runs are list rows like the automation list (hover fill, Enter selects, the chosen run stays filled),
    // not full-width buttons with centred text.
    const recent = ui.col({ key: "recent-runs", gap: 2, minW: 0, w: "full", role: "region", label: "Recent runs" }, history.map((entry) => {
      const selected = !!active && active.run === entry.run
      const failed = entry.outcome === "failed"
      return ui.frame({
        key: "run:" + entry.run,
        direction: "row",
        gap: 8,
        align: "center",
        px: 10,
        py: 6,
        radius: 6,
        hover: "surface-hover",
        selected: selected,
        focusable: true,
        role: "button",
        label: `Run ${entry.run}, ${core.dateTime(entry.at)}, ${core.outcomeLabel(entry.outcome)}`,
        keys: ["Enter"],
        onKey: (event) => {
          if (event && (event.keyName === "Enter" || event.key === "Enter")) app.selectRun(surface, entry.run)
        },
        onPress: () => app.selectRun(surface, entry.run),
      }, [
        ui.box({ key: "run-dot", w: 6, h: 6, radius: 3, shrink: false, fill: failed ? TONE.danger : "icon-weak" }),
        body(`Run ${entry.run}`, "run-name", { color: TONE.strong, weight: 530, shrink: false }),
        meta(core.dateTime(entry.at), "run-when", { grow: 1, minW: 0, truncate: true, noWrap: true }),
        meta(core.outcomeLabel(entry.outcome), "run-outcome", { color: failed ? TONE.danger : TONE.muted, shrink: false, noWrap: true }),
      ])
    }))
    const activeSection = ui.col({ key: "active-run", gap: 8, minW: 0, role: "region", label: `Run ${active.run} conversation` }, [
      title(`Run ${active.run} conversation`, "active-run-title"),
      active.output
        ? ui.col({ key: "run-output", maxH: 180, minW: 0, border: "border-weak", borderWidth: 0.5, radius: 6, scrollY: true }, [
          ui.code({ key: "run-output-code", content: active.output, language: "text", wrap: true }),
        ])
        : null,
      runChatView(row, active, history),
    ].filter(Boolean))
    return ui.col({ key: "runs-pane", gap: 16, minW: 0 }, [recent, activeSection])
  }

  function detailView(surface, row, docked, showBack) {
    const rk = rowId(row)
    const tone = core.statusTone(row)
    const running = app.detailRunning(row)
    const canRun = app.canRun(row)
    const summaryParts = [core.cadence(row), row.tz]
    if (row.status === "active" && row.nextDueAt) summaryParts.push(`Next ${core.relative(row.nextDueAt, app.now)}`)
    if (core.targetsChat(row, docked)) summaryParts.push("In this chat")
    if (row.multiServer) summaryParts.push(row.serverLabel || row.server)
    const menuKey = "detail-menu:" + rk
    const tabs = [{ id: "details", label: "Details" }, { id: "runs", label: "Runs" }]
    return ui.col({ key: "detail", grow: 1, minH: 0, gap: 0, minW: 0 }, [
      ui.frame({ key: "detail-header", direction: "col", gap: 0, shrink: false }, [
        ui.row({ key: "detail-bar", gap: 8, align: "center", px: 12, py: 10 }, [
          showBack ? iconButton("detail-back", "arrow-left", "Back", { onPress: () => app.backToList(surface) }) : null,
          ui.col({ key: "detail-titles", gap: 2, grow: 1, minW: 0 }, [
            screen(row.name, "detail-name", { truncate: true, noWrap: true }),
            ui.row({ key: "detail-meta", gap: 6, align: "center", minW: 0 }, [
              statusDot(row, "detail-dot"),
              meta(core.statusLabel(row), "detail-status", { shrink: false, noWrap: true }),
              meta("·", "detail-meta-sep", { shrink: false }),
              meta(summaryParts.filter(Boolean).join(" · "), "detail-summary-text", { grow: 1, minW: 0, truncate: true, noWrap: true }),
            ]),
          ]),
          canRun ? ui.button({
            key: "run-task",
            text: running ? "Running" : "Run automation",
            variant: "contrast",
            size: "small",
            loading: running,
            disabled: app.isBusy(row.key) || running,
            onPress: () => app.startRun(row),
          }) : null,
          iconButton(menuKey, "outline-dots", "Automation actions", {
            disabled: app.isBusy(row.key),
            onPress: () => { void app.openTaskMenu(row, menuKey, surface, true) },
          }),
        ].filter(Boolean)),
        rule("detail-header-rule"),
      ]),
      ui.box({ key: "detail-tabs", px: 12, pt: 4 }, [
        helpers.tabsStrip("detail-tabs-strip", tabs, surface.tab, (id) => app.setTab(surface, id)),
      ]),
      ui.frame({ key: "detail-body", direction: "col", grow: 1, minH: 0, scrollY: true, px: 12, py: 12, gap: 12, minW: 0 }, [
        surface.tab === "details" ? detailsPane(surface, row) : runsPane(surface, row),
      ]),
    ])
  }

  // ---- form --------------------------------------------------------------------------------------------------------
  function formView(surface) {
    const form = surface.form
    if (!form) return emptyState("form-missing", "Nothing to edit", "Close this view and open an automation again.")
    const sourceInfo = app.formSourceFor(surface)
    const source = sourceInfo.source
    const editing = !!source
    const isEditRow = !!form.editRowKey && editing && !form.cloneKey
    const heading = form.editRowKey ? "Edit automation" : form.cloneKey ? "Duplicate automation" : "New automation"
    const current = app.formCurrentSession(surface)
    const targetMode = form.targetMode
    const remote = targetMode === "new" ? app.remoteNodeFor(surface) : undefined
    const blocked = targetMode === "new" ? core.nodeBlockedReason(remote) : undefined
    const tiedText = core.tiedToText({
      mode: targetMode,
      remoteName: remote ? remote.name : undefined,
      remoteDirectory: form.nodeDir,
      scheduledDirectory: app.getScheduledDirectory(),
      currentTitle: current ? app.chatTitle(current.serverId, current.id) : undefined,
    })
    const nameValue = editors.name.Text()
    const cronValue = editors.cron.Text()
    const children = []

    if (isEditRow) {
      children.push(ui.row({ key: "edit-notice", gap: 8, align: "start", px: 8, py: 8, minW: 0, border: "border-weak", borderWidth: 0.5, radius: 6 }, [
        ui.icon("circle-exclamation", { key: "edit-notice-icon", color: TONE.warning, size: 16 }),
        body("Editing replaces the automation, so its run count restarts. The chat and its messages are untouched.", "edit-notice-text", { grow: 1, minW: 0, wrap: true }),
      ]))
    }

    children.push(titled("name-field", "Name", field("name", "Name", editors.name, {
      disabled: form.busy,
      invalid: !nameValue.trim() && !!form.error,
    })))
    children.push(titled("prompt-field", "Prompt", field("prompt", "Prompt", editors.prompt, {
      disabled: form.busy,
      multiline: true,
      placeholder: "Check the deploy, summarize what changed, and report only if something needs attention.",
    }), "Write it so it still makes sense days from now, without this conversation."))

    children.push(ui.col({ key: "target-section", gap: 12, minW: 0 }, [
      titled("send-to-field", "Send to", ui.select({
        key: "send-to",
        label: "Send to",
        value: targetMode,
        disabled: form.busy,
        options: app.formTargetOptions(surface),
        onChange: (event) => app.chooseTargetMode(surface, event && event.value),
      })),
      targetMode === "new" && app.swarm.active() && !source ? (function () {
        const nodes = app.swarm.nodes().filter((node) => app.canReach(node.id))
        const local = app.scheduledServer()
        const nodeValue = form.nodeID || (local ? local.id : "")
        const nodeOptions = nodes.map((node) => ({ value: node.id, label: node.name }))
        if (nodeValue && !nodeOptions.some((option) => option.value === nodeValue)) nodeOptions.unshift({ value: nodeValue, label: nodeValue })
        const items = [
          titled("node-field", "Run on", ui.select({
            key: "node-select",
            label: "Run on",
            value: nodeValue,
            disabled: form.busy,
            options: nodeOptions,
            onChange: (event) => app.chooseNode(surface, event && event.value),
          }), "The automation runs on that server's own automation engine, also while this app is closed."),
        ]
        if (remote) {
          const projects = app.swarm.projects(remote.id)
          const projectOptions = projects.map((project) => ({ value: project.worktree, label: project.name }))
          items.push(titled("project-field", `Project on ${remote.name}`, ui.select({
            key: "project-select",
            label: `Project on ${remote.name}`,
            value: form.nodeDir || "",
            placeholder: "Choose a project",
            disabled: form.busy,
            options: projectOptions,
            onChange: (event) => app.chooseProject(surface, event && event.value),
          })))
        }
        return ui.col({ key: "swarm-fields", gap: 12, minW: 0, label: "Run location" }, items)
      })() : null,
      blocked ? ui.row({ key: "node-blocked", gap: 6, role: "alert", minW: 0 }, [
        ui.icon("circle-exclamation", { key: "node-blocked-icon", color: TONE.warning, size: 16 }),
        body(blocked, "node-blocked-text", { color: TONE.warning, grow: 1, minW: 0, wrap: true }),
      ]) : null,
      targetMode === "new" ? meta(
        remote
          ? `Each automation gets its own chat in the chosen project on ${remote.name}. Its runs appear there, and the dashboard links to it.`
          : "Each automation gets its own chat in the Automations project. Its runs appear there, and the dashboard links to it.",
        "new-session-note",
        { color: TONE.muted, wrap: true },
      ) : null,
      targetMode === "other" ? (function () {
        const chats = app.formOpenChats(surface)
        const options = chats.map((session) => ({ value: session.id, label: app.chatTitle(session.serverId, session.id) }))
        return titled("other-chat-field", "Chat", ui.select({
          key: "other-chat",
          label: "Chat",
          value: form.otherID,
          placeholder: options.length ? "Choose a chat" : "No other open chats",
          disabled: form.busy,
          options: options,
          onChange: (event) => app.setOtherID(surface, event && event.value),
        }))
      })() : null,
      targetMode === "child" ? titled("child-agent-field", "Child agent", ui.box({ key: "child-agent-box", border: "border-weak", borderWidth: 0.5, radius: 6, px: 8, py: 6, minW: 0 }, [
        body(form.childAgent, "child-agent-value", { color: TONE.muted }),
      ]), "Each run starts a fresh child session with this agent.") : null,
    ].filter(Boolean)))

    if (targetMode === "new") {
      const templateModel = app.templateModelOf(form)
      const modelControl = form.models.length > 0
        ? ui.select({
          key: "model-select",
          label: "Model",
          value: form.modelKey,
          placeholder: "Choose a model",
          disabled: form.busy,
          options: form.models.map((option) => ({ value: option.value, label: option.label })),
          onChange: (event) => app.setModelKey(surface, event && event.value),
        })
        : ui.box({ key: "model-value-box", border: "border-weak", borderWidth: 0.5, radius: 6, px: 8, py: 6, minW: 0 }, [
          body(templateModel ? `${templateModel.providerID}/${templateModel.id}` : "Inherited from this chat", "model-value", { color: TONE.muted, wrap: true }),
        ])
      children.push(titled("model-field", "Model", modelControl, form.models.length > 0 ? "The new automation chat starts on this model." : "The new automation chat inherits the model from this chat."))
    }
    if (targetMode === "child") {
      children.push(titled("child-model-field", "Model", ui.select({
        key: "child-model-select",
        label: "Model",
        value: form.childModel,
        placeholder: "Agent default",
        disabled: form.busy,
        options: app.childModelOptions(surface),
        onChange: (event) => app.setChildModel(surface, event && event.value),
      }), "Each run's child chat uses this model. Agent default leaves the choice to the agent."))
      if (app.childModelMissing(surface)) {
        children.push(ui.row({ key: "model-missing", gap: 6, role: "alert", minW: 0 }, [
          ui.icon("circle-exclamation", { key: "model-missing-icon", color: TONE.warning, size: 16 }),
          body(`${form.childModel} is not listed by this server. The automation keeps it unchanged; choose another model if it no longer exists.`, "model-missing-text", { color: TONE.warning, grow: 1, minW: 0, wrap: true }),
        ]))
      }
      if (form.catalog === "error") {
        children.push(meta(
          form.childModel
            ? `This server's model list could not be loaded. The automation keeps ${form.childModel}.`
            : "This server's model list could not be loaded. The automation uses the agent default.",
          "model-unavailable",
          { color: TONE.muted, wrap: true },
        ))
      }
    }
    if (targetMode === "current" || targetMode === "other") {
      children.push(meta("Runs use that chat's current model. To pick a model for this automation alone, send it to a new child chat each run.", "model-note", { color: TONE.muted, wrap: true }))
    }

    children.push(ui.col({ key: "schedule-section", gap: 12, minW: 0 }, [
      titled("schedule-mode-field", "Schedule", ui.select({
        key: "schedule-mode",
        label: "Schedule",
        value: form.scheduleMode,
        disabled: form.busy,
        options: [
          { value: "once", label: "Once" },
          { value: "every", label: "Every interval" },
          { value: "cron", label: "Cron / calendar" },
        ],
        onChange: (event) => app.setScheduleMode(surface, event && event.value),
      })),
      titled("time-zone-field", "Time zone", field("time-zone", "Time zone", editors.tz, { disabled: form.busy })),
      form.scheduleMode === "once" ? titled("run-at-field", "Run at", field("run-at", "Run at", editors.onceAt, {
        disabled: form.busy,
        placeholder: "YYYY-MM-DDTHH:MM",
      }), form.onceSeed && form.onceSeed.unsupported && editors.onceAt.Text().trim() === form.onceSeed.shown
        ? `Stored as "${form.onceSeed.unsupported}" from when it was saved, so its due time is not known. Choose the date and time again before saving.`
        : /Z$/i.test(editors.onceAt.Text().trim())
          ? "Shown in UTC (the Z at the end). Remove the Z to enter a time in the time zone above."
          : "Date and time in the time zone above, like 2026-12-20T09:00.") : null,
      form.scheduleMode === "every" ? ui.col({ key: "every-fields", gap: 12, minW: 0 }, [
        titled("every-n-field", "Repeat every", field("every-n", "Repeat every", editors.everyN, { disabled: form.busy }),
          form.everyUnsupported ? `Stored as "${form.everyUnsupported}", which this form cannot show. Choose the interval again before saving.` : undefined),
        titled("every-unit-field", "Unit", ui.select({
          key: "every-unit",
          label: "Unit",
          value: form.everyUnit,
          disabled: form.busy,
          options: [
            { value: "seconds", label: "Seconds" },
            { value: "minutes", label: "Minutes" },
            { value: "hours", label: "Hours" },
            { value: "days", label: "Days" },
          ],
          onChange: (event) => app.setEveryUnit(surface, event && event.value),
        })),
      ]) : null,
      form.scheduleMode === "cron" ? ui.col({ key: "cron-fields", gap: 8, minW: 0 }, [
        titled("cron-field", "Cron expression", field("cron", "Cron expression", editors.cron, {
          disabled: form.busy,
          placeholder: "0 9 * * 1-5",
          invalid: !cronValue.trim() && !!form.error,
        }), "Five fields: minute hour day-of-month month day-of-week. Runs at most once a minute."),
        ui.row({ key: "cron-presets", gap: 6, wrap: true }, core.SCHEDULE_PRESETS.map((preset, index) =>
          ui.button({
            key: "cron-preset:" + index,
            text: preset.label,
            variant: "neutral",
            size: "small",
            disabled: form.busy,
            onPress: () => app.setCronPreset(surface, preset.value),
          }))),
      ]) : null,
      titled("expires-field", "Expires (optional)", field("expires", "Expires (optional)", editors.expires, {
        disabled: form.busy,
        placeholder: "YYYY-MM-DDTHH:MM",
      }), "Leave empty to keep the automation until you delete it."),
      targetMode === "child" ? meta("Each run creates a child session under this chat. The child does not report back, but the last child is linked from the automation.", "child-note", { color: TONE.muted, wrap: true }) : null,
    ].filter(Boolean)))

    if (form.error) {
      const duplicate = form.duplicateKey ? app.rowByKey(form.duplicateKey) : undefined
      children.push(ui.col({ key: "form-error-wrap", gap: 6, minW: 0 }, [
        helpers.alert("form-error", form.error),
        duplicate ? ui.row({ key: "duplicate-open-row", gap: 8 }, [
          ui.button({
            key: "open-duplicate",
            text: `Open “${duplicate.name}”`,
            variant: "ghost",
            size: "small",
            onPress: () => app.openExisting(surface, duplicate),
          }),
        ]) : null,
      ].filter(Boolean)))
    }

    return ui.col({ key: "scheduled-form", grow: 1, minH: 0, gap: 0, minW: 0 }, [
      ui.frame({ key: "form-header", direction: "col", gap: 0, shrink: false }, [
        ui.row({ key: "form-bar", gap: 8, align: "center", px: 12, py: 10 }, [
          surface.kind === "panel" ? iconButton("form-back", "arrow-left", "Back", { onPress: () => app.cancelForm(surface) }) : null,
          ui.col({ key: "form-titles", gap: 2, grow: 1, minW: 0 }, [
            screen(heading, "form-heading", { truncate: true }),
            meta(tiedText, "form-tied-text", { truncate: true, noWrap: true }),
          ]),
        ].filter(Boolean)),
        rule("form-header-rule"),
      ]),
      ui.frame({ key: "form-body", direction: "col", grow: 1, minH: 0, scrollY: true, px: 12, pt: 12, pb: 12, gap: 16, minW: 0 }, [
        ui.col({ key: "form-fields", gap: 16, w: "full", maxW: 640, minW: 0 }, children),
      ]),
      ui.frame({ key: "form-footer-frame", direction: "col", gap: 0, shrink: false }, [
        rule("form-footer-rule"),
        ui.row({ key: "form-footer", gap: 8, justify: "end", px: 12, py: 12 }, [
          button("form-cancel", "Cancel", { variant: "ghost", onPress: () => app.cancelForm(surface) }),
          ui.button({
            key: "form-submit",
            text: isEditRow ? "Save automation" : "Create automation",
            variant: "contrast",
            size: "normal",
            loading: form.busy,
            disabled: form.busy || !!blocked,
            onPress: () => { void app.submitForm(surface) },
          }),
        ]),
      ]),
    ])
  }

  // ---- panel and dialog ---------------------------------------------------------------------------------------------
  function panelHeader(surface) {
    return ui.frame({ key: "list-header", direction: "col", gap: 0, shrink: false }, [
      ui.row({ key: "list-header-bar", gap: 8, align: "center", px: 12, py: 10 }, [
        ui.col({ key: "list-titles", gap: 2, grow: 1, minW: 0 }, [
          screen("Automations", "list-title", { truncate: true, noWrap: true }),
          app.activity() ? activityItem() : meta(listSummary(surface), "list-summary", { truncate: true, noWrap: true }),
        ]),
        ...transferButtons(surface),
        ui.button({ key: "new-task", text: "New automation", variant: "contrast", size: "small", icon: "plus", onPress: () => app.startCreate(surface) }),
      ]),
      rule("list-header-rule"),
    ])
  }

  function listSummary(surface) {
    const counts = app.counts(surface)
    if (app.error && !app.rows.length) return "Unavailable"
    if (app.loading && !app.rows.length) return "Loading…"
    if (!counts.all) return "No automations"
    return `${counts.all} automation${counts.all === 1 ? "" : "s"} · ${counts.active} active`
  }

  function panelFilters(surface, docked) {
    const rowItems = [ui.field({ key: "search", label: "Search", editor: editors.search, placeholder: "Search automations", icon: "magnifying-glass", grow: 1, minW: 0 })]
    if (docked) {
      rowItems.push(ui.row({ key: "scope-row", gap: 6, align: "center", shrink: false }, [
        meta("This session", "scope-label", { color: TONE.muted, noWrap: true }),
        ui.switch({
          key: "scope-switch",
          label: "This session",
          checked: surface.scoped,
          onChange: (event) => app.setScoped(surface, !!(event && event.checked)),
        }),
      ]))
    }
    return ui.col({ key: "panel-filters", gap: 0, shrink: false, minW: 0 }, [
      ui.box({ key: "filter-tabs-wrap", px: 12, minW: 0 }, [filterTabs(surface)]),
      ui.row({ key: "filter-row", gap: 12, align: "center", px: 12, pt: 10, pb: 6, minW: 0 }, rowItems),
    ])
  }

  function panelView() {
    const surface = app.panel
    const docked = app.dockedSession(surface)
    if (surface.active && surface.mode === "list" && !app.selectedRow(surface)) app.markSeen(app.filteredRows(surface).map(row => row.key))
    const selectedRow = app.selectedRow(surface)
    const items = []
    if (surface.mode === "list" && !selectedRow) {
      items.push(panelHeader(surface))
      items.push(panelFilters(surface, docked))
    }
    if (app.error) items.push(errorNotice("monitor-error", app.error))
    if (surface.mode === "list") {
      if (selectedRow) {
        items.push(detailView(surface, selectedRow, docked, true))
      } else {
        items.push(ui.frame({ key: "list-scroll", direction: "col", grow: 1, minH: 0, scrollY: true, px: 6, pb: 8, gap: 2, minW: 0 }, [listBody(surface, docked)]))
      }
    } else if (surface.mode === "create") {
      items.push(formView(surface))
    }
    return ui.col({ key: "scheduled-panel", grow: 1, minH: 0, gap: 0, minW: 0, role: "region", label: "Automations" }, items)
  }

  function dialogListView(surface) {
    const counts = app.counts(surface)
    const filtered = app.filteredRows(surface)
    const selectedRow = app.selectedRow(surface)
    const empty = app.loading && app.rows.length === 0
      ? ui.box({ key: "dialog-loading", px: 12, py: 24 }, [helpers.loading("dialog-loading-status", "Loading automations…")])
      : filtered.length === 0
        ? emptyState(
          "dialog-empty",
          app.rows.length === 0 ? "No automations yet" : "Nothing matches this filter",
          app.rows.length === 0 ? "Create one in the Automations project." : "Try another filter or clear the search.",
        )
        : ui.col({ key: "dialog-rows", gap: 2, minW: 0 }, filtered.map((row) => rowFrame(surface, row, undefined)))
    const listPane = ui.frame({ key: "dialog-list-pane", direction: "col", w: 280, shrink: false, minH: 0, border: "border-weak", borderWidth: 0.5, radius: 8, minW: 0 }, [
      ui.frame({ key: "dialog-list-scroll", direction: "col", grow: 1, minH: 0, scrollY: true, px: 6, py: 6, gap: 2, minW: 0 }, [empty]),
    ])
    const detailPane = ui.frame({ key: "dialog-detail-pane", direction: "col", grow: 1, minW: 0, minH: 0, border: "border-weak", borderWidth: 0.5, radius: 8 }, [
      selectedRow
        ? detailView(surface, selectedRow, undefined, false)
        : emptyState("dialog-no-selection", "No automation selected", "Select an automation from the list."),
    ])
    return ui.col({ key: "dialog-list", gap: 12, minH: 0, minW: 0 }, [
      ui.box({ key: "dialog-tabs-wrap", minW: 0 }, [filterTabs(surface)]),
      ui.row({ key: "dialog-search-row", gap: 8, align: "center", minW: 0 }, [
        ui.box({ key: "dialog-search-wrap", grow: 1, minW: 0 }, [
          ui.field({ key: "search", label: "Search", editor: editors.search, placeholder: "Search automations" }),
        ]),
        ui.button({ key: "dialog-new-task", text: "New automation", variant: "contrast", size: "small", icon: "plus", onPress: () => app.startCreate(surface) }),
      ]),
      ui.frame({ key: "dialog-panes", direction: "row", gap: 12, h: 480, minH: 0, minW: 0 }, [listPane, detailPane]),
    ])
  }

  function dialogView() {
    const surface = app.dialog
    if (surface.mode === "list" && !app.selectedRow(surface)) app.markSeen(app.filteredRows(surface).map(row => row.key))
    const items = [
      meta("Chat-tied prompts that run on the OpenCode automations engine.", "dialog-description", { color: TONE.muted, wrap: true }),
    ]
    if (app.error) {
      items.push(errorNotice("monitor-error", app.error))
      if (String(app.error).toLowerCase().indexOf("disabled") !== -1) {
        items.push(meta("Add experimental.automations: true to the OpenCode config, then reload.", "automations-disabled-hint", { color: TONE.muted, wrap: true }))
      }
    }
    if (surface.mode === "list") items.push(dialogListView(surface))
    else if (surface.mode === "create") {
      items.push(ui.frame({ key: "dialog-form-wrap", direction: "col", h: 480, minH: 0, minW: 0 }, [formView(surface)]))
    }
    return ui.col({ key: "scheduled-dialog", gap: 12, minH: 0, minW: 0, role: "region", label: "Automations" }, items)
  }

  return {
    panelView: panelView,
    dialogView: dialogView,
    detailView: detailView,
    formView: formView,
    rowFrame: rowFrame,
    historyForRow: historyForRow,
    filterTabs: filterTabs,
    errorNotice: errorNotice,
    toneColor: toneColor,
    rowId: rowId,
  }
}

module.exports = { createViews }
