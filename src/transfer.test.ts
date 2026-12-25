// Card 31: Automations export and import. Synthetic automations only.
import { expect, test } from "bun:test"
import {
  AUTOMATIONS_FILE_FORMAT, AUTOMATIONS_FILE_MAX_BYTES, createInput, exportAutomations, exportFileName, parseAutomationsFile, planImport, planText,
  type SourceAutomation, utf8ByteLength,
} from "./transfer"

const now = new Date("2026-12-17T12:00:00Z")
test("sandbox file sizes match UTF-8 even with broken surrogate pairs", () => {
  for (const text of ["", "hello", "é中🚀", "\ud800a\udfff", "\udfff\ud800"]) {
    expect(utf8ByteLength(text)).toBe(new TextEncoder().encode(text).length)
  }
})
const rows: SourceAutomation[] = [
  { name: "Morning digest", status: "active", trigger: { type: "cron", cron: "0 9 * * 1-5", tz: "America/Toronto" },
    action: { type: "prompt", prompt: "Summarise my inbox", to: { session: "ses_digest" } }, sessionID: "ses_digest", directory: "/w/automations", expires: Date.UTC(2027, 0, 1) },
  { name: "Hourly check", status: "paused", trigger: { type: "every", every: "1 hours" },
    action: { type: "prompt", prompt: "Check the build", to: { subagent: "general", model: { providerID: "anthropic", id: "claude-sonnet-5-5" } } }, sessionID: "ses_parent" },
  { name: "Cleanup", status: "active", trigger: { type: "at", at: "2027-01-02T10:00:00Z" }, action: { type: "shell", command: "rm -rf /tmp/x" } },
]
const chats: Record<string, { title: string; model: { providerID: string; id: string } }> = {
  ses_digest: { title: "Digest chat", model: { providerID: "openai", id: "gpt-6" } },
}

test("export keeps the schedule, prompt, target and chat model; drops history, output and IDs", () => {
  const file = JSON.parse(exportAutomations(rows, { now, chat: (id) => chats[id] }))
  expect(file.format).toBe(AUTOMATIONS_FILE_FORMAT)
  expect(file.version).toBe(1)
  expect(file.exportedAt).toBe(now.toISOString())
  expect(file.automations[0]).toEqual({
    name: "Morning digest", status: "active", trigger: rows[0]!.trigger, action: rows[0]!.action,
    expires: "2027-01-01T00:00:00.000Z",
    session: { id: "ses_digest", model: { providerID: "openai", id: "gpt-6" } },
  })
  expect(file.automations[1].session).toEqual({ id: "ses_parent" })
  // Review finding 6: no folder paths or chat titles; no automation IDs, history or output.
  expect(JSON.stringify(file)).not.toMatch(/runCount|lastOutput|projectID|"state"|directory|\/w\/automations|Digest chat|"title"/)
  expect(exportFileName(1, now)).toBe("automations-1-2026-12-17.json")
  expect(exportFileName(3, now)).toBe("automations-3-2026-12-17.json")
})

test("round trip: every prompt automation parses back exactly", () => {
  const parsed = parseAutomationsFile(exportAutomations(rows, { now, chat: (id) => chats[id] }))
  expect(parsed.ok).toBe(true)
  if (!parsed.ok) return
  expect(parsed.items.map((i) => [i.name, !!i.automation, i.problem])).toEqual([
    ["Morning digest", true, undefined], ["Hourly check", true, undefined], ["Cleanup", true, undefined],
  ])
  expect(parsed.items[0]!.automation!.action).toEqual(rows[0]!.action)
  expect(parsed.items[1]!.automation!.action).toEqual(rows[1]!.action)
})

test("import plan: name clashes and shell/code actions are skipped; a missing chat gets a new chat, never a dangling target", () => {
  const parsed = parseAutomationsFile(exportAutomations(rows, { now }))
  if (!parsed.ok) throw new Error(parsed.error)
  const plan = planImport(parsed.items, ["hourly CHECK"], (id) => id === "ses_parent")
  expect(plan.map((p) => [p.name, p.kind, p.newChat])).toEqual([
    ["Morning digest", "add", true],
    ["Hourly check", "skip", false],
    ["Cleanup", "skip", false],
  ])
  expect(plan[1]!.reason).toMatch(/already exists/)
  expect(plan[2]!.reason).toMatch(/shell command/)
  // The missing chat is replaced by the new chat, for both the owner and the target.
  expect(createInput(plan[0]!, { sessionID: "ses_new" })).toEqual({
    sessionID: "ses_new", name: "Morning digest", trigger: rows[0]!.trigger,
    action: { type: "prompt", prompt: "Summarise my inbox", to: { session: "ses_new" } }, expires: "2027-01-01T00:00:00.000Z",
  })
  const text = planText(plan)
  expect(text).toMatch(/1 to import, 2 skipped/)
  expect(text).toMatch(/new chat is created in the Automations project/)
  expect(text).toMatch(/start paused/)
})

test("an existing chat is kept, and a subagent target keeps its agent and model", () => {
  const parsed = parseAutomationsFile(exportAutomations(rows.slice(0, 2), { now }))
  if (!parsed.ok) throw new Error(parsed.error)
  const plan = planImport(parsed.items, [], () => true)
  expect(plan.every((p) => p.kind === "add" && !p.newChat)).toBe(true)
  expect(createInput(plan[1]!, { sessionID: "ses_parent" }).action).toEqual(rows[1]!.action)
  // Two entries with the same name in one file: only the first is imported.
  const twice = planImport([...parsed.items, parsed.items[0]!], [], () => true)
  expect(twice.map((p) => p.kind)).toEqual(["add", "add", "skip"])
})

test("untrusted files: refused as a whole with a reason, or entry by entry", () => {
  const bad = (text: string) => { const r = parseAutomationsFile(text); return r.ok ? "ok" : r.error }
  expect(bad("")).toMatch(/empty/)
  expect(bad("{")).toMatch(/not valid JSON/)
  expect(bad(JSON.stringify({ format: "veyra-kanban-board", version: 1 }))).toMatch(/not an Automations export/)
  expect(bad(JSON.stringify({ format: AUTOMATIONS_FILE_FORMAT, version: 9, automations: [] }))).toMatch(/newer Automations/)
  expect(bad(JSON.stringify({ format: AUTOMATIONS_FILE_FORMAT, version: 1 }))).toMatch(/no automations/)
  expect(bad(JSON.stringify({ format: AUTOMATIONS_FILE_FORMAT, version: 1, automations: Array(501).fill({}) }))).toMatch(/more than 500/)
  expect(bad(" ".repeat(AUTOMATIONS_FILE_MAX_BYTES + 1) + "{}")).toMatch(/larger than/)
  const parsed = parseAutomationsFile(JSON.stringify({ format: AUTOMATIONS_FILE_FORMAT, version: 1, automations: [
    {},
    { name: "No schedule", action: { type: "prompt", prompt: "x" } },
    { name: "Bad date", trigger: { type: "at", at: "not a date" }, action: { type: "prompt", prompt: "x" } },
    { name: "Bad target", trigger: { type: "every", every: "5 minutes" }, action: { type: "prompt", prompt: "x", to: { elsewhere: 1 } } },
    { name: "Bad expiry", trigger: { type: "every", every: "5 minutes" }, action: { type: "prompt", prompt: "x" }, expires: "soon" },
    { name: "Fine", trigger: { type: "every", every: "5 minutes" }, action: { type: "prompt", prompt: "x" } },
  ] }))
  if (!parsed.ok) throw new Error(parsed.error)
  expect(parsed.items.map((i) => [i.name, i.problem ?? "ok"])).toEqual([
    ["Entry 1", "it has no name"], ["No schedule", "it has no schedule"], ["Bad date", "its date is not valid"],
    ["Bad target", "its target is not a chat or a subagent"], ["Bad expiry", "its expiry date is not valid"], ["Fine", "ok"],
  ])
  const plan = planImport(parsed.items, [], () => false)
  expect(plan.filter((p) => p.kind === "add").map((p) => p.name)).toEqual(["Fine"])
  expect(plan.find((p) => p.name === "Fine")!.newChat).toBe(true)
})

test("code actions are skipped like shell commands", () => {
  const parsed = parseAutomationsFile(JSON.stringify({ format: AUTOMATIONS_FILE_FORMAT, version: 1, automations: [
    { name: "Run code", trigger: { type: "every", every: "1 hours" }, action: { type: "code", code: "await tools.x()" } },
  ] }))
  if (!parsed.ok) throw new Error(parsed.error)
  const [entry] = planImport(parsed.items, [], () => true)
  expect(entry!.kind).toBe("skip")
  expect(entry!.reason).toMatch(/runs code; create it by hand/)
})

test("prototype keys are dropped while parsing", () => {
  const text = JSON.stringify({ format: AUTOMATIONS_FILE_FORMAT, version: 1, automations: [
    { name: "P", trigger: { type: "event", server: "s", event: "e", args: { ok: 1 } }, action: { type: "prompt", prompt: "x" } },
  ] }).replace('"args":{', '"args":{"__proto__":{"polluted":true},')
  const parsed = parseAutomationsFile(text)
  if (!parsed.ok) throw new Error(parsed.error)
  const trigger = parsed.items[0]!.automation!.trigger as { args: Record<string, unknown> }
  expect(Object.keys(trigger.args)).toEqual(["ok"])
  expect(({} as Record<string, unknown>).polluted).toBeUndefined()
})
