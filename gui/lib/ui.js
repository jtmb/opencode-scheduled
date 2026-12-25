// Small visual helpers for the Automations Psychoscript views on OpenCode 2.6 (card 12.5). Host semantic tokens
// only: title 13/530, body 13/440, meta 11/440, screen 15/530. User or automation text is passed as a `{1}`
// argument, never as the format string.
"use strict"

const ui = require("@opencode/ui")

const FONT = Object.freeze({
  title: Object.freeze({ size: 13, weight: 530, lineHeight: 18 }),
  body: Object.freeze({ size: 13, weight: 440, lineHeight: 18 }),
  meta: Object.freeze({ size: 11, weight: 440, lineHeight: 14 }),
  screen: Object.freeze({ size: 15, weight: 530, lineHeight: 20 }),
})

const TONE = Object.freeze({
  text: "text-base",
  strong: "text-strong",
  muted: "text-weak",
  faint: "text-weaker",
  success: "status-success",
  warning: "status-warning",
  danger: "status-danger",
  info: "status-info",
})

/** Text in one of the legacy font roles. */
function label(content, role, key, props) {
  return ui.text("{1}", Object.assign({ key: key, color: TONE.strong }, FONT[role || "body"], props || {}), String(content == null ? "" : content))
}
function body(content, key, props) { return label(content, "body", key, props) }
function meta(content, key, props) { return label(content, "meta", key, Object.assign({ color: TONE.muted }, props || {})) }
function title(content, key, props) { return label(content, "title", key, Object.assign({ color: TONE.strong }, props || {})) }
function screen(content, key, props) { return label(content, "screen", key, Object.assign({ color: TONE.strong }, props || {})) }

function button(key, text, props) {
  return ui.button(Object.assign({ key: key, text: text, variant: "ghost", size: "small" }, props || {}))
}
function iconButton(key, icon, help, props) {
  return ui.iconButton(Object.assign({ key: key, icon: icon, label: help, help: help, variant: "ghost-muted", size: "small" }, props || {}))
}
function field(key, labelText, editor, props) {
  return ui.field(Object.assign({ key: key, label: labelText, editor: editor, w: "full", minW: 0 }, props || {}))
}
function titled(key, labelText, control, hint) {
  const items = [meta(labelText, key + ":label", { color: TONE.muted, weight: 530 }), control]
  if (hint) items.push(meta(hint, key + ":hint", { wrap: true }))
  return ui.col({ key: key, gap: 4, w: "full", minW: 0 }, items)
}
function loading(key, text) {
  return ui.row({ key: key, role: "status", label: text, gap: 8, align: "center", justify: "center", py: 24 }, [
    ui.loader({ key: key + ":spinner", size: 16 }),
    body(text, key + ":text", { color: TONE.strong }),
  ])
}
function alert(key, text, tone) {
  return ui.row({ key: key, gap: 6, align: "start", role: "alert", minW: 0 }, [
    ui.icon("circle-exclamation", { key: key + ":icon", color: tone || TONE.danger, size: 16 }),
    body(text, key + ":text", { color: tone || TONE.danger, grow: 1, minW: 0, wrap: true }),
  ])
}
function section(key, heading, children) {
  return ui.col({ key: key, gap: 8, pt: 8 }, [title(heading, key + ":heading")].concat(children || []))
}
/** A read-only key/value row like the host settings-row shape. */
function row(key, name, value, last) {
  return ui.row({ key: key, gap: 16, py: 8, align: "start", minW: 0 }, [
    body(name, key + ":k", { w: 140, shrink: false, color: TONE.muted, truncate: true, noWrap: true }),
    body(value, key + ":v", { grow: 1, minW: 0, wrap: true, selectable: true }),
  ])
}
function rule(key) { return ui.divider({ key: key }) }
function card(key, children, props) {
  return ui.col(Object.assign({ key: key, gap: 0, w: "full", fill: "surface-2", border: "border-weak", borderWidth: 0.5, radius: 8, px: 12, py: 4, minW: 0 }, props || {}), children || [])
}
function emptyState(key, heading, description, children) {
  const items = [
    title(heading, key + ":title", { textAlign: "center" }),
    body(description, key + ":description", { color: TONE.muted, wrap: true, textAlign: "center" }),
  ]
  for (const child of children || []) if (child) items.push(child)
  return ui.col({ key: key, gap: 8, align: "center", justify: "center", py: 32, px: 16, minW: 0 }, items)
}
function dot(key, tone) {
  const fill = tone === "success" ? "status-success" : tone === "warning" ? "status-warning" : tone === "danger" ? "status-danger" : "text-weaker"
  return ui.box({ key: key, w: 6, h: 6, radius: 3, fill: fill, shrink: false })
}
function tabsStrip(key, tabs, active, onChange) {
  const selection = {
    key: key,
    label: tabs.map(function (tab) { return tab.label }).join(", "),
    value: active,
    onChange: function (event) {
      const next = event && event.value
      if (typeof next === "string" && next) onChange(next)
    },
  }
  if (typeof ui.tabs === "function") {
    return ui.tabs(Object.assign({}, selection, {
      variant: "underline",
      items: tabs.map(function (tab) { return { id: tab.id, label: tab.label } }),
    }))
  }
  const icons = { all: "bullet-list", active: "circle-check", paused: "stop", done: "circle-check", details: "file-document", runs: "history" }
  return ui.segmented(Object.assign({}, selection, {
    items: tabs.map(function (tab) { return { id: tab.id, label: tab.label, icon: tab.icon || icons[tab.id] || "bullet-list" } }),
  }))
}

module.exports = { ui: ui, FONT: FONT, TONE: TONE, label: label, body: body, meta: meta, title: title, screen: screen,
  button: button, iconButton: iconButton, field: field, titled: titled, loading: loading, alert: alert, section: section,
  row: row, rule: rule, card: card, emptyState: emptyState, dot: dot, tabsStrip: tabsStrip }
