import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"

test("production TypeScript strings use automation outside documented compatibility names", () => {
  const allowed = new Map([
    ['id: "opencode-scheduled",', "plugin ID"],
    ['id: "opencode-scheduled.paths",', "RPC ID"],
    ['id: "opencode-scheduled.build",', "build ID"],
    ['export const DEFAULT_SCHEDULED_DIRECTORY = "~/Scheduled"', "existing project directory"],
    ['console.warn("[scheduled] path expansion unavailable", error)', "console diagnostic"],
  ])
  const root = new URL("../src/", import.meta.url)
  const failures = []
  for (const file of readdirSync(root, { recursive: true })) {
    if (!file.endsWith(".ts") || file.endsWith(".test.ts")) continue
    const source = readFileSync(new URL(file.replaceAll("\\", "/"), root), "utf8")
    for (const [index, raw] of source.split(/\r?\n/).entries()) {
      const line = raw.trim()
      if (!/\b(tasks?|scheduled)\b/i.test(line)) continue
      const where = `${file}:${index + 1}`
      if (/^(?:\/\/|\/\*\*|\* )/.test(line)) console.log(where, "source comment")
      else if (allowed.has(line)) console.log(where, allowed.get(line))
      else failures.push(`${where}: ${line}`)
    }
  }
  assert.deepEqual(failures, [])
})

test("panel labels and guidance use automation, not task", () => {
  const views = readFileSync(new URL("../gui/lib/views.js", import.meta.url), "utf8")
  // Keep stable action IDs used for focus and dispatch, not visible labels.
  const labels = views.replace(/key:\s*"(?:run-task|new-task|dialog-new-task|scheduled-form|scheduled-panel|scheduled-dialog)"/g, "")
  assert.deepEqual(labels.split("\n").filter(line => /\b(?:tasks?|scheduled)\b/i.test(line)), [])
  const state = readFileSync(new URL("../gui/lib/state.js", import.meta.url), "utf8")
  // The RPC registration and console diagnostic retain the package ID.
  const feedback = state.replace("opencode-scheduled.paths", "").replace("[scheduled]", "")
  assert.deepEqual(feedback.split("\n").filter(line => /\b(?:tasks?|scheduled)\b/i.test(line)), [])
  for (const label of ["Run automation", "Automation actions", "New automation", "Search automations"]) {
    assert.ok(views.includes(`"${label}"`), label)
  }
})
