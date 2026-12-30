// Host-free helpers shared by the Automations Psychoscript window half (gui/lib/*) and its unit tests.
// Every function here is pure or takes injected callbacks, so it runs without OpenCode, SolidJS or the DOM.
// Compiled to gui/lib/core.js by scripts/build-gui-core.mjs alongside header.ts, run-chat.ts and transfer.ts.
import { targetSessionID } from "./header"

export const SERVER_LIST_TIMEOUT_MS = 8_000
export const RUN_START_SLACK_MS = 15_000
export const RUN_CLOCK_SLACK_MS = 2_000
export const RUN_SESSION_PREFIX = "ses_aut_"
export const DEFAULT_SCHEDULED_DIRECTORY = "~/Scheduled"

export const SCHEDULE_PRESETS: ReadonlyArray<{ label: string; value: string }> = Object.freeze([
  { label: "Daily 09:00", value: "0 9 * * *" },
  { label: "Weekdays 09:00", value: "0 9 * * 1-5" },
  { label: "Mondays 09:00", value: "0 9 * * 1" },
  { label: "Hourly", value: "0 * * * *" },
])

export type EveryUnit = "seconds" | "minutes" | "hours" | "days"
export type ScheduleMode = "once" | "every" | "cron"
export type Runtime = "running" | "idle" | "unknown"
export type FormMode = "new" | "current" | "other" | "child"

type AutomationAction = {
  type: string
  prompt?: string
  to?: { session?: string; subagent?: string; model?: string }
}

type AutomationRowLike = {
  id: string
  name: string
  server: string
  serverLabel?: string
  key: string
  multiServer?: boolean
  sessionID?: string
  directory: string
  trigger: any
  tz: string
  status: string
  action: AutomationAction
  expires?: number
  nextDueAt?: number
  runCount: number
  lastRunAt?: number
  lastOutcome?: string
  lastOutput?: string
  state?: unknown
  time: { created: number; updated: number }
  stale?: boolean
}

export type ChatHistoryEntry = {
  run: number
  at: number
  outcome: string
  output?: string
  sessionID?: string
  prompt?: string
}

export type ChatEntry = { kind: "user" | "assistant"; text: string }

export function normalizeDirectory(value: string): string {
  return String(value == null ? "" : value).replace(/\\/g, "/").replace(/\/+$/, "")
}

export function withTimeout<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${what} did not answer within ${Math.round(ms / 1000)} s`)),
      ms,
    )
  })
  return Promise.race([work, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer)
  })
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

/** Local date and minute, spelled out by hand because OpenCode 2.6 has no locale data. */
export function dateTime(ms?: number): string {
  // Words, never a lone dash, for a time that is missing (design rule 22).
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "Unknown"
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return "Unknown"
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

export function relative(ms?: number, now: number = Date.now()): string {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms === 0) return "never"
  const delta = ms - now
  const abs = Math.abs(delta)
  const unit = abs < 60_000 ? "s" : abs < 3_600_000 ? "m" : abs < 86_400_000 ? "h" : "d"
  const value =
    unit === "s"
      ? Math.round(abs / 1_000)
      : unit === "m"
        ? Math.round(abs / 60_000)
        : unit === "h"
          ? Math.round(abs / 3_600_000)
          : Math.round(abs / 86_400_000)
  const rounded = Math.max(1, value)
  return delta >= 0 ? `in ${rounded}${unit}` : `${rounded}${unit} ago`
}

export function deriveName(prompt: string): string {
  const line = String(prompt == null ? "" : prompt)
    .split(/\r?\n/)
    .map((item) => item.replace(/^[#>*\-\s]+/, "").trim())
    .find(Boolean)
  if (!line) return ""
  const clean = line.replace(/\s+/g, " ").replace(/[.a?,]+$/, "")
  return clean.length > 64 ? `${clean.slice(0, 63).trimEnd()}…` : clean
}

export function outcomeLabel(outcome?: string): string {
  if (!outcome) return "No result yet"
  return outcome.charAt(0).toUpperCase() + outcome.slice(1)
}

export function statusLabel(row: Pick<AutomationRowLike, "status" | "lastOutcome">): string {
  if (row.status === "paused" && row.lastOutcome === "failed") return "Paused after failure"
  if (row.status === "done" && row.lastOutcome === "expired") return "Expired"
  return row.status.charAt(0).toUpperCase() + row.status.slice(1)
}

export function statusTone(row: Pick<AutomationRowLike, "status" | "lastOutcome">): "success" | "warning" | "danger" | "faint" {
  if (row.status === "active") return "success"
  if (row.status === "paused") return row.lastOutcome === "failed" ? "danger" : "warning"
  return "faint"
}

/** One muted line for the header picker: status and the task's last run. */
export function chatStatusLine(row: AutomationRowLike, now?: number): string {
  const last = row.lastRunAt ? `${dateTime(row.lastRunAt)} — ${relative(row.lastRunAt, now)}` : "Never run"
  return `${statusLabel(row)} — Last run ${last}`
}

export function cadence(row: Pick<AutomationRowLike, "trigger">): string {
  const trigger = row.trigger || { type: "cron" }
  if (trigger.type === "at") return `Once — ${dateTime(Date.parse(String(trigger.at)))}`
  if (trigger.type === "every") return `Every ${trigger.every}`
  if (trigger.type === "cron") {
    const known: Record<string, string> = {
      "0 9 * * *": "Daily at 09:00",
      "0 9 * * 1-5": "Weekdays at 09:00",
      "0 9 * * 1": "Mondays at 09:00",
      "0 * * * *": "Hourly",
    }
    return known[trigger.cron] ?? `Cron ${trigger.cron}`
  }
  return `On ${trigger.server}/${trigger.event}`
}

export function toLocalInput(ms: number): string {
  const date = new Date(ms)
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

/**
 * The wall-clock time of an instant in a time zone, as the form's `YYYY-MM-DDTHH:MM`. The host reads a one-time
 * `at` without an offset in the task's zone, so the form must show the instant in that zone, not in the window's.
 * Undefined when the zone is empty or the host has no time zone data.
 */
export function wallTimeIn(ms: number, timeZone: string): string | undefined {
  if (!timeZone || !Number.isFinite(ms)) return undefined
  try {
    const parts: Record<string, string> = {}
    const format = new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    })
    for (const part of format.formatToParts(new Date(ms))) parts[part.type] = part.value
    if (!parts.year || !parts.month || !parts.day || !parts.hour || !parts.minute) return undefined
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour === "24" ? "00" : parts.hour}:${parts.minute}`
  } catch (error) {
    return undefined
  }
}

/** What the form shows for a stored one-time trigger, and what to send back while it stays untouched. */
export type OnceSeed = {
  /** The text put in the Run at field. */
  shown: string
  /** The stored instant to send back while the field and the zone are unchanged. */
  kept?: { at: string; tz: string }
  /** A relative stored time ("in 6 hours") whose due time is not known: saving is refused until a time is chosen. */
  unsupported?: string
}

/**
 * Seeds the Run at field from a stored `at` trigger. An absolute instant is shown in the task's zone and kept. A
 * relative one uses the row's known due time when there is one; otherwise it is reported as unsupported, never
 * replaced by a new default time.
 */
export function seedOnce(at: string, tz: string, nextDueAt: number | undefined, now: number): OnceSeed {
  const text = String(at == null ? "" : at).trim()
  // Without an offset the stored value is already a wall-clock time in the task's zone: show it as it is.
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(text)) return { shown: text.slice(0, 16), kept: { at: text, tz } }
  const relative = /^in\s/i.test(text)
  const instant = relative ? (typeof nextDueAt === "number" && Number.isFinite(nextDueAt) ? nextDueAt : NaN) : new Date(text).getTime()
  const placeholder = toLocalInput(now + 10 * 60_000)
  if (Number.isNaN(instant)) return { shown: placeholder, unsupported: text || "no time" }
  // Without time zone data (Desktop's script engine has none) the instant is shown in UTC with an explicit "Z", which
  // the host reads as UTC; the window's own clock would be read in the task's zone and move the time.
  const shown = wallTimeIn(instant, tz) ?? `${new Date(instant).toISOString().slice(0, 16)}Z`
  return { shown, kept: { at: relative ? new Date(instant).toISOString() : text, tz } }
}

/**
 * A stored interval as the form's number and unit. Seconds stay seconds (a 90-second task is never shown, or saved
 * back, as 90 minutes). An interval the form cannot show exactly comes back with `unsupported` set to the stored text
 * (or "no interval") and a placeholder of 1 hour, so `buildTrigger` can refuse to save that placeholder over it.
 */
export function parseEvery(value: string): { n: number; unit: EveryUnit; unsupported?: string } {
  const text = String(value == null ? "" : value).trim()
  const match = text.match(/^(\d+)\s+(second|minute|hour|day)s?$/i)
  if (!match || Number(match[1]) < 1) return { n: 1, unit: "hours", unsupported: text || "no interval" }
  const n = Number(match[1])
  const raw = match[2].toLowerCase()
  const unit: EveryUnit = raw.startsWith("second") ? "seconds" : raw.startsWith("minute") ? "minutes" : raw.startsWith("hour") ? "hours" : "days"
  return { n, unit }
}

export function runSessionID(automationID: string, run: number): string {
  return `ses_${automationID}_${run}`
}

export function isRunSessionID(sessionID: string): boolean {
  return typeof sessionID === "string" && sessionID.startsWith(RUN_SESSION_PREFIX)
}

/** The chat a task's current run writes to: the next run's child chat for a subagent task, else its target. */
export function currentRunChatID(row: Pick<AutomationRowLike, "id" | "action" | "runCount" | "sessionID">): string | undefined {
  if (row.action && row.action.type === "prompt" && row.action.to && row.action.to.subagent) {
    return runSessionID(row.id, row.runCount + 1)
  }
  return targetSessionID(row as any)
}

export function latestRun(row: Pick<AutomationRowLike, "lastRunAt" | "runCount" | "lastOutcome" | "lastOutput" | "action" | "sessionID">): ChatHistoryEntry | undefined {
  if (!row.lastRunAt || row.runCount < 1) return undefined
  return {
    run: row.runCount,
    at: row.lastRunAt,
    outcome: row.lastOutcome ?? "unknown",
    output: row.lastOutput,
    sessionID: row.action && row.action.type === "prompt" ? targetSessionID(row as any) : undefined,
    prompt: row.action && row.action.type === "prompt" ? row.action.prompt : undefined,
  }
}

export function targetsChat(row: Pick<AutomationRowLike, "server" | "action" | "sessionID" | "id" | "runCount" | "lastOutput">, session?: { id: string; server: { id: string } }): boolean {
  if (!session) return false
  if (row.server !== session.server.id) return false
  if (!row.action || row.action.type !== "prompt" || (row.action.to && row.action.to.subagent)) return false
  return targetSessionID(row as any) === session.id
}

export function countUnread(rows: ReadonlyArray<Pick<AutomationRowLike, "lastRunAt"> & { key: string }>, seen: Record<string, number>): number {
  return rows.filter((row) => !!row.lastRunAt && row.lastRunAt > (seen[row.key] ?? 0)).length
}

export function sortRows<T extends Pick<AutomationRowLike, "status" | "nextDueAt" | "time">>(rows: readonly T[]): T[] {
  const rank: Record<string, number> = { active: 0, paused: 1, done: 2 }
  return [...rows].sort(
    (a, b) =>
      (rank[a.status] ?? 9) - (rank[b.status] ?? 9) ||
      (a.nextDueAt ?? Number.MAX_SAFE_INTEGER) - (b.nextDueAt ?? Number.MAX_SAFE_INTEGER) ||
      b.time.updated - a.time.updated,
  )
}

export type TriggerResult =
  | { ok: true; trigger: { type: "at" | "every" | "cron"; at?: string; every?: string; cron?: string; tz?: string } }
  | { ok: false; error: string }

export function buildTrigger(draft: {
  mode: ScheduleMode
  onceAt: string
  everyN: string
  everyUnit: EveryUnit
  cron: string
  tz: string
  /**
   * The stored interval the form could not show (from `parseEvery`). The form clears it as soon as the user types a
   * number or picks a unit, so while it is set the placeholder is still untouched and must not be saved.
   */
  everyUnsupported?: string
  /** The stored one-time trigger (from `seedOnce`): sent back unchanged while Run at and the zone are untouched. */
  onceSeed?: OnceSeed
}): TriggerResult {
  const tz = String(draft.tz == null ? "" : draft.tz).trim()
  if (draft.mode === "once") {
    const value = String(draft.onceAt == null ? "" : draft.onceAt).trim()
    const seed = draft.onceSeed
    if (seed && seed.unsupported && value === seed.shown) {
      return { ok: false, error: `This automation runs "${seed.unsupported}" from when it was saved, and its due time is not known. Choose the date and time again before saving; nothing was changed.` }
    }
    if (seed && seed.kept && value === seed.shown && tz === seed.kept.tz) {
      return { ok: true, trigger: { type: "at", at: seed.kept.at, ...(tz ? { tz } : {}) } }
    }
    if (!value) return { ok: false, error: "Choose a date and time." }
    if (Number.isNaN(new Date(value).getTime())) return { ok: false, error: "Choose a valid date and time." }
    return { ok: true, trigger: { type: "at", at: value, ...(tz ? { tz } : {}) } }
  }
  if (draft.mode === "every") {
    const n = Number(draft.everyN)
    if (!Number.isFinite(n) || n < 1) return { ok: false, error: "Interval must be at least 1." }
    if (draft.everyUnsupported) {
      return { ok: false, error: `This automation repeats every "${draft.everyUnsupported}", which this form cannot show. Choose the interval again in seconds, minutes, hours or days before saving; nothing was changed.` }
    }
    return { ok: true, trigger: { type: "every", every: `${Math.floor(n)} ${draft.everyUnit}`, ...(tz ? { tz } : {}) } }
  }
  const expression = String(draft.cron == null ? "" : draft.cron).trim()
  if (!expression) return { ok: false, error: "Enter a cron expression." }
  return { ok: true, trigger: { type: "cron", cron: expression, ...(tz ? { tz } : {}) } }
}

export type ExpiryResult = { ok: true; value?: string } | { ok: false; error: string }

export function parseExpiry(value: string): ExpiryResult {
  const text = String(value == null ? "" : value).trim()
  if (!text) return { ok: true, value: undefined }
  const parsed = new Date(text)
  if (Number.isNaN(parsed.getTime())) return { ok: false, error: "Choose a valid expiry date." }
  return { ok: true, value: parsed.toISOString() }
}

export type ModelOption = {
  value: string
  label: string
  id: string
  providerID: string
  variant?: string
}

/** The `model.list` response turned into pickers, each variant a separate "provider/model#variant" choice. */
export function modelOptionsFrom(result: any, options: { dedupe?: boolean } = {}): ModelOption[] {
  const list: any[] = Array.isArray(result && result.data) ? result.data : Array.isArray(result) ? result : []
  const out: ModelOption[] = []
  for (const model of list) {
    if (!model || model.enabled === false) continue
    const id = model.modelID || model.id
    const base: ModelOption = {
      value: `${model.providerID}/${id}`,
      label: `${model.name} · ${model.providerID}`,
      id,
      providerID: model.providerID,
    }
    out.push(base)
    const variants = (Array.isArray(model.variants) ? model.variants : [])
      .map((variant: any) => (typeof variant === "string" ? variant : variant && variant.id))
      .filter((variant: unknown): variant is string => typeof variant === "string" && variant.length > 0)
    for (const variant of variants) {
      out.push({ ...base, value: `${base.value}#${variant}`, label: `${model.name} · ${variant} · ${model.providerID}`, variant })
    }
  }
  if (!options.dedupe) return out
  return Array.from(new Map(out.map((option) => [option.value, option])).values())
}

export function chatEntries(messages: readonly any[]): ChatEntry[] {
  const entries: ChatEntry[] = []
  for (const message of messages || []) {
    if (message && message.type === "user" && typeof message.text === "string" && message.text.trim()) {
      entries.push({ kind: "user", text: message.text.trim() })
      continue
    }
    if (message && message.type === "assistant") {
      const content = Array.isArray(message.content) ? message.content : []
      const text = content
        .filter((part: any) => part && part.type === "text" && typeof part.text === "string")
        .map((part: any) => part.text)
        .join("\n\n")
        .trim()
      if (text) entries.push({ kind: "assistant", text })
    }
  }
  return entries
}

/**
 * Whether a task is running, from the engine's own run status when the host has it.
 * A child run chat belongs to one run, so its status needs no attribution; a shared chat can be busy with the user's
 * own turn, so it stays "running" only when the busy period began with the task's own run. Without either an engine
 * status or synced busy times, a recent run start is reported as unknown, never as idle.
 */
export function sessionRuntime(
  row: Pick<AutomationRowLike, "id" | "key" | "action" | "runCount" | "lastRunAt" | "sessionID" | "lastOutput">,
  ctx: {
    statusOf: (sessionID: string) => string | undefined
    infoFor: (sessionID: string) => { time?: { busy?: number; idle?: number } } | undefined
    startedAt?: number
    now: number
  },
): Runtime {
  const child = !!row.action && row.action.type === "prompt" && !!row.action.to && !!row.action.to.subagent
  const runID = currentRunChatID(row as any)
  if (!runID) return "idle"
  // The engine increments runCount after a run, so the in-flight run is the next one; checking both tolerates order.
  const ids = child ? [runSessionID(row.id, row.runCount + 1), runSessionID(row.id, row.runCount)] : [runID]
  const statuses = ids.map((id) => ctx.statusOf(id))
  const status = statuses.includes("running")
    ? "running"
    : statuses.length > 0 && statuses.every((value) => value === "idle")
      ? "idle"
      : undefined
  const info = ctx.infoFor(targetSessionID(row as any) ?? runID)
  const busy = info?.time?.busy
  const idle = info?.time?.idle
  const starts = [row.lastRunAt, ctx.startedAt].filter((at): at is number => typeof at === "number" && at > 0)
  const ownTurn = () => {
    if (typeof busy !== "number") return false
    if (typeof idle === "number" && idle >= busy) return false
    return starts.some(
      (at) =>
        (typeof idle !== "number" || at + RUN_CLOCK_SLACK_MS >= idle) &&
        busy <= at + RUN_START_SLACK_MS,
    )
  }
  if (status === "idle") return "idle"
  if (status === "running") {
    if (child) return "running"
    if (typeof busy === "number") return ownTurn() ? "running" : "idle"
    return "unknown"
  }
  if (typeof busy === "number") return ownTurn() ? "running" : "idle"
  return starts.some((at) => ctx.now - at <= RUN_START_SLACK_MS) ? "unknown" : "idle"
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

/**
 * Card 11 vision review: a failed action says which action failed and why in words. A server refusal reads as a
 * sentence instead of "UnexpectedStatus: 503", and an undone status change says so.
 */
export function failureText(error: unknown, restored: boolean): string {
  const message = errorMessage(error)
  const status = /UnexpectedStatus:\s*(\d{3})/.exec(message)?.[1]
  const why = status ? `The server refused it (HTTP ${status}).` : message
  return restored ? `${why} The previous status is shown again.` : why
}

/** The system time zone when Intl has one; empty when the host has no locale data (the API then uses its own). */
export function defaultTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    return typeof zone === "string" ? zone : ""
  } catch (error) {
    return ""
  }
}

/** The "Tied to …" line on the create/edit form. */
export function tiedToText(input: {
  mode: FormMode
  remoteName?: string
  remoteDirectory?: string
  scheduledDirectory: string
  currentTitle?: string
}): string {
  if (input.mode === "new" && input.remoteName) {
    return input.remoteDirectory
      ? `Tied to: a new session in ${input.remoteDirectory} on ${input.remoteName}`
      : `Tied to: a new session on ${input.remoteName}; choose a project.`
  }
  if (input.mode === "new") {
    return input.scheduledDirectory
      ? `Tied to: a new session in ${input.scheduledDirectory}`
      : "Tied to: set the Automations project directory in the plugin options."
  }
  return input.currentTitle ? `Tied to: ${input.currentTitle}` : "Open a chat to schedule work."
}

/** Why a node cannot take a new automation, or undefined when it can (Swarm v2 node shape). */
export function nodeBlockedReason(node: any): string | undefined {
  if (!node) return undefined
  if (node.capabilities && node.capabilities.automations === false) return `Enable experimental.automations on ${node.name}.`
  const reachable = node.healthy !== false && node.health !== "offline" && node.health !== "incompatible" && node.health !== "unknown"
  if (!reachable) return `${node.name} is not reachable right now.`
  return undefined
}
