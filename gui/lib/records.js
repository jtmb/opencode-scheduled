// Plain helpers for the records the Automations window reads. No host services and no state.
"use strict"

function normalizeDirectory(value) {
  return String(value == null ? "" : value).replace(/\\/g, "/").replace(/\/+$/, "")
}
function plural(count, one, many) {
  return count === 1 ? one : many
}
function dedupe(options) {
  return Array.from(new Map(options.map((option) => [option.value, option])).values())
}
function normalizeModel(value) {
  if (!value || typeof value !== "object") return undefined
  const providerID = value.providerID || value.providerId
  const id = value.id || value.modelID || value.modelId
  if (typeof providerID !== "string" || !providerID || typeof id !== "string" || !id) return undefined
  return Object.assign({ providerID: providerID, id: id }, typeof value.variant === "string" && value.variant ? { variant: value.variant } : {})
}
function parseRecord(text) {
  try {
    const value = JSON.parse(typeof text === "string" && text ? text : "{}")
    return value && typeof value === "object" && !Array.isArray(value) ? value : {}
  } catch (error) {
    return {}
  }
}
function adaptSession(s) {
  if (!s || typeof s.id !== "string" || !s.id) return null
  const serverId = typeof s.serverId === "string" && s.serverId ? s.serverId : s.server && s.server.id ? s.server.id : typeof s.server === "string" ? s.server : undefined
  if (!serverId) return null
  return {
    id: s.id,
    serverId: serverId,
    server: { id: serverId },
    directory: typeof s.directory === "string" ? s.directory : "",
    pending: false,
    title: typeof s.title === "string" ? s.title : undefined,
    raw: s,
  }
}
function matchesChat(chat, session) {
  return chat.server === session.server.id && chat.ids.indexOf(session.id) !== -1
}

module.exports = { normalizeDirectory, plural, dedupe, normalizeModel, parseRecord, adaptSession, matchesChat }
