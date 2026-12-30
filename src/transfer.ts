// Card 31 (owner 2026-12-17): export automations to a file and import them on this or another machine.
// Pure functions only. The panel saves and reads the file, checks which chats exist, and creates the automations.

export const AUTOMATIONS_FILE_FORMAT = "veyra-automations"
export const AUTOMATIONS_FILE_VERSION = 1
export const AUTOMATIONS_FILE_MAX_BYTES = 5 * 1024 * 1024
export const AUTOMATIONS_FILE_MAX_ITEMS = 500
const MAX_ITEMS = AUTOMATIONS_FILE_MAX_ITEMS
const MAX_PROMPT = 200_000

// Desktop 2.6's GUI sandbox has no TextEncoder. Unpaired surrogates count as U+FFFD.
export function utf8ByteLength(text: string): number {
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.codePointAt(i)!
    bytes += code < 128 ? 1 : code < 2048 ? 2 : code <= 65535 ? 3 : 4
    if (code > 65535) i++
  }
  return bytes
}

export type Model = { providerID: string; id: string; variant?: string }
export type Trigger =
  | { type: "at"; at: string; tz?: string }
  | { type: "every"; every: string; tz?: string }
  | { type: "cron"; cron: string; tz?: string }
  | { type: "event"; server: string; event: string; args?: Record<string, unknown> }
/** A child run's model is the host's "providerID/modelID" or "providerID/modelID#variant" text, never an object. */
export type Target = { session: string } | { subagent: string; model?: string }
export type Action =
  | { type: "prompt"; prompt: string; to?: Target }
  | { type: "code"; code: string; args?: unknown }
  | { type: "shell"; command: string }

/** One exported automation. Run history, output, counters and IDs stay on the machine they came from. */
export type ExportedAutomation = {
  name: string
  status: "active" | "paused" | "done"
  trigger: Trigger
  action: Action
  expires?: string
  /**
   * The chat the automation used on the source machine (its ID, used to find it again on import) and that chat's
   * model. Review finding 6 (card 31): the folder path and chat title are not exported; import never used them.
   */
  session?: { id: string; model?: Model }
}

export type AutomationsFile = {
  format: typeof AUTOMATIONS_FILE_FORMAT
  version: number
  exportedAt: string
  automations: ExportedAutomation[]
}

/** The fields of an automation this module reads (a subset of the client's AutomationInfo). */
export type SourceAutomation = {
  tz?: string
  name: string
  status: "active" | "paused" | "done"
  trigger: Trigger
  action: Action
  expires?: number
  directory?: string
  sessionID?: string
}

export function exportAutomations(
  rows: readonly SourceAutomation[],
  options: { now?: Date; chat?: (sessionID: string) => { model?: Model } | undefined } = {},
): string {
  const automations = rows.map((row): ExportedAutomation => {
    const target = row.action.type === "prompt" && row.action.to && "session" in row.action.to ? row.action.to.session : undefined
    const sessionID = target ?? row.sessionID
    const chat = sessionID ? options.chat?.(sessionID) : undefined
    const trigger = clone(row.trigger)
    if (trigger.type !== "event" && !trigger.tz && row.tz) trigger.tz = row.tz
    return {
      name: row.name,
      status: row.status,
      trigger,
      action: clone(row.action),
      ...(typeof row.expires === "number" ? { expires: new Date(row.expires).toISOString() } : {}),
      ...(sessionID ? { session: { id: sessionID, ...(chat?.model ? { model: chat.model } : {}) } } : {}),
    }
  })
  const file: AutomationsFile = { format: AUTOMATIONS_FILE_FORMAT, version: AUTOMATIONS_FILE_VERSION, exportedAt: (options.now ?? new Date()).toISOString(), automations }
  return `${JSON.stringify(file, null, 1)}\n`
}

export function exportFileName(count: number, now = new Date()) {
  return `automations-${count}-${now.toISOString().slice(0, 10)}.json`
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const UNSAFE = new Set(["__proto__", "constructor", "prototype"])
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)
const isStr = (v: unknown, max = 10_000): v is string => typeof v === "string" && v.length > 0 && v.length <= max
const optStr = (v: unknown, max = 200) => v === undefined || (typeof v === "string" && v.length <= max)

function readModel(v: unknown): Model | undefined {
  if (!isObj(v) || !isStr(v.providerID, 200) || !isStr(v.id, 200) || !optStr(v.variant)) return undefined
  return { providerID: v.providerID, id: v.id, ...(typeof v.variant === "string" && v.variant ? { variant: v.variant } : {}) }
}

// Audit card my3zlnju-5c-uviwqv: the host stores a child run's model as "providerID/modelID[#variant]". An older file
// may hold the chat-style object; it is converted. Anything else is reported, never replaced by the agent's default.
const MODEL_TEXT = /^[^\s/#]{1,200}\/[^\s#]{1,200}(?:#[^\s#/]{1,200})?$/
function readChildModel(v: unknown): { model?: string } | string {
  if (v === undefined || v === null || v === "") return {}
  if (typeof v === "string") return MODEL_TEXT.test(v) ? { model: v } : `its subagent model "${v.slice(0, 80)}" is not a provider/model name`
  const legacy = readModel(v)
  if (legacy) {
    const text = `${legacy.providerID}/${legacy.id}${legacy.variant ? `#${legacy.variant}` : ""}`
    if (MODEL_TEXT.test(text)) return { model: text }
  }
  return "its subagent model is not a provider/model name"
}

function readTrigger(v: unknown): Trigger | string {
  if (!isObj(v)) return "it has no schedule"
  if (!optStr(v.tz)) return "its time zone is not text"
  const tz = typeof v.tz === "string" && v.tz ? { tz: v.tz } : {}
  if (v.type === "at") return isStr(v.at, 100) && !Number.isNaN(new Date(v.at).getTime()) ? { type: "at", at: v.at, ...tz } : "its date is not valid"
  if (v.type === "every") return isStr(v.every, 100) ? { type: "every", every: v.every, ...tz } : "its interval is missing"
  if (v.type === "cron") return isStr(v.cron, 200) ? { type: "cron", cron: v.cron, ...tz } : "its cron expression is missing"
  if (v.type === "event") {
    if (!isStr(v.server, 200) || !isStr(v.event, 200)) return "its event is incomplete"
    return { type: "event", server: v.server, event: v.event, ...(isObj(v.args) ? { args: v.args } : {}) }
  }
  return "its schedule type is not known"
}

function readAction(v: unknown): Action | string {
  if (!isObj(v)) return "it has no action"
  if (v.type === "prompt") {
    if (!isStr(v.prompt, MAX_PROMPT)) return "its prompt is empty or too long"
    if (v.to === undefined) return { type: "prompt", prompt: v.prompt }
    if (isObj(v.to) && isStr(v.to.session, 200)) return { type: "prompt", prompt: v.prompt, to: { session: v.to.session } }
    if (isObj(v.to) && isStr(v.to.subagent, 200)) {
      const model = readChildModel(v.to.model)
      if (typeof model === "string") return model
      return { type: "prompt", prompt: v.prompt, to: { subagent: v.to.subagent, ...model } }
    }
    return "its target is not a chat or a subagent"
  }
  if (v.type === "code" && isStr(v.code, MAX_PROMPT)) return { type: "code", code: v.code, ...(v.args !== undefined ? { args: v.args } : {}) }
  if (v.type === "shell" && isStr(v.command, MAX_PROMPT)) return { type: "shell", command: v.command }
  return "its action type is not known"
}

export type ParsedItem = { index: number; automation?: ExportedAutomation; problem?: string; name: string }
export type ParsedFile = { ok: true; exportedAt: string | null; items: ParsedItem[] } | { ok: false; error: string }

/** Reads an untrusted automations file. Never throws. A bad entry is reported on its own; the rest still import. */
export function parseAutomationsFile(text: string): ParsedFile {
  if (typeof text !== "string" || !text.trim()) return { ok: false, error: "The file is empty." }
  if (utf8ByteLength(text) > AUTOMATIONS_FILE_MAX_BYTES) return { ok: false, error: `The file is larger than ${AUTOMATIONS_FILE_MAX_BYTES / 1024 / 1024} MB.` }
  let value: unknown
  try {
    value = JSON.parse(text, (key, item) => (UNSAFE.has(key) ? undefined : item))
  } catch (error) {
    return { ok: false, error: `The file is not valid JSON (${(error as Error).message}).` }
  }
  if (!isObj(value) || value.format !== AUTOMATIONS_FILE_FORMAT) return { ok: false, error: "The file is not an Automations export (its format is not veyra-automations)." }
  if (typeof value.version !== "number" || !Number.isInteger(value.version) || value.version < 1) return { ok: false, error: "The file has no valid format version." }
  if (value.version > AUTOMATIONS_FILE_VERSION) return { ok: false, error: `The file was written by a newer Automations (format ${value.version}); update the plugin to import it.` }
  if (!Array.isArray(value.automations)) return { ok: false, error: "The file has no automations." }
  if (value.automations.length > MAX_ITEMS) return { ok: false, error: `The file has more than ${MAX_ITEMS} automations.` }
  const items = value.automations.map((raw, index): ParsedItem => {
    const name = isObj(raw) && isStr(raw.name, 200) ? raw.name.trim() : ""
    if (!name) return { index, name: `Entry ${index + 1}`, problem: "it has no name" }
    const r = raw as Record<string, unknown>
    const trigger = readTrigger(r.trigger)
    if (typeof trigger === "string") return { index, name, problem: trigger }
    const action = readAction(r.action)
    if (typeof action === "string") return { index, name, problem: action }
    if (r.expires !== undefined && (!isStr(r.expires, 100) || Number.isNaN(new Date(r.expires as string).getTime()))) return { index, name, problem: "its expiry date is not valid" }
    const status = r.status === "paused" || r.status === "done" ? r.status : "active"
    const s = isObj(r.session) && isStr(r.session.id, 200) ? r.session : undefined
    const model = s ? readModel(s.model) : undefined
    return {
      index, name,
      automation: {
        name, status, trigger, action,
        ...(typeof r.expires === "string" ? { expires: r.expires } : {}),
        ...(s ? { session: { id: s.id as string, ...(model ? { model } : {}) } } : {}),
      },
    }
  })
  return { ok: true, exportedAt: typeof value.exportedAt === "string" ? value.exportedAt : null, items }
}

export type PlanEntry = {
  name: string
  /** add: created; skip: not created, with the reason. */
  kind: "add" | "skip"
  reason?: string
  automation?: ExportedAutomation
  /** The chat the automation used is not on this machine: a new chat is created for it in the Automations project. */
  newChat: boolean
}

/**
 * What an import would do. Names already used on this server are skipped (names are unique there), shell and code
 * actions are skipped (an import never brings in commands to run), and an automation whose chat does not exist
 * here gets a new chat instead of pointing at a missing one.
 */
export function planImport(items: readonly ParsedItem[], existingNames: readonly string[], chatExists: (sessionID: string) => boolean): PlanEntry[] {
  const taken = new Set(existingNames.map((n) => n.trim().toLowerCase()))
  return items.map((item): PlanEntry => {
    const a = item.automation
    if (!a) return { name: item.name, kind: "skip", reason: item.problem, newChat: false }
    if (a.action.type !== "prompt") return { name: a.name, kind: "skip", reason: `it runs ${a.action.type === "shell" ? "a shell command" : "code"}; create it by hand if you trust it`, newChat: false }
    const key = a.name.toLowerCase()
    if (taken.has(key)) return { name: a.name, kind: "skip", reason: "an automation with this name already exists here", newChat: false }
    taken.add(key)
    const target = a.action.to && "session" in a.action.to ? a.action.to.session : undefined
    const owner = target ?? a.session?.id
    return { name: a.name, kind: "add", automation: a, newChat: !owner || !chatExists(owner) }
  })
}

/** The automation.create input for a planned entry. `chat` is the chat to use: the existing one, or the new one. */
export function createInput(entry: PlanEntry, chat: { sessionID: string }): Record<string, unknown> {
  const a = entry.automation!
  if (a.action.type !== "prompt") throw new Error("Only prompt automations are imported.")
  const to = a.action.to && "subagent" in a.action.to ? a.action.to : { session: chat.sessionID }
  return {
    sessionID: chat.sessionID,
    name: a.name,
    trigger: clone(a.trigger),
    action: { type: "prompt", prompt: a.action.prompt, to: clone(to) },
    ...(a.expires ? { expires: a.expires } : {}),
  }
}

export function planText(plan: readonly PlanEntry[]): string {
  const adds = plan.filter((p) => p.kind === "add")
  const skips = plan.filter((p) => p.kind === "skip")
  const lines = [`${adds.length} to import, ${skips.length} skipped.`]
  for (const p of adds) lines.push(`+ ${p.name}${p.newChat ? " (its chat is not on this machine: a new chat is created in the Automations project)" : ""}`)
  for (const p of skips) lines.push(`- ${p.name}: ${p.reason}`)
  lines.push("Imported automations start paused; resume each one when you are ready.")
  return lines.join("\n")
}
