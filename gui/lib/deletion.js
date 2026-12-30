"use strict"

function isChild(row) {
  return row.action && row.action.type === "prompt" && row.action.to && !!row.action.to.subagent
}

function confirmation(row, sessionID, owned, shared, title, runs) {
  const start = `"${row.name}" will stop and be removed.`
  if (isChild(row)) {
    const parent = !sessionID ? "" : shared ? " The shared parent chat stays."
      : owned ? " The parent chat created on import stays." : " The parent chat stays."
    const cleanup = !runs ? " Its run chats stay: they could not be checked."
      : runs.length ? ` Delete ${runs.length} run ${runs.length === 1 ? "chat" : "chats"} too.`
      : " No run chats will be deleted."
    return start + parent + cleanup
  }
  if (!sessionID) return start
  if (owned && shared) return start + " Its chat stays because another automation uses it."
  if (owned) return `"${row.name}" will stop and be removed, together with its chat and messages.`
  return start + ` Its chat "${title}" stays: the plugin did not create it.`
}

module.exports = { isChild, confirmation }
