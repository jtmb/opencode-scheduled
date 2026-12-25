#!/usr/bin/env node
/*
 * Live dispatch proof for per-task models (card mxo4zhay-e-0cxqpb, plan 06.4).
 *
 * Starts a private, headless OpenCode server (`opencode serve`) with a synthetic
 * HOME/XDG/config/database under artifacts/temp, and a loopback stand-in
 * OpenAI-compatible provider with three models. The provider records which model
 * each request names and which marker its prompt carried. No account, no paid
 * request, no Desktop window, and the owner's service is never contacted.
 *
 * Checks:
 *   1. a timed "new child chat each run" task with model fixture/beta reaches beta;
 *   2. a manual run (automation.run) of a child task with model fixture/gamma reaches gamma;
 *   3. a child task with no model (Agent default) reaches the default, fixture/alpha;
 *   4. an ordinary prompt in the creating chat still reaches alpha;
 *   5. a child task whose model the provider does not offer sends no request at all,
 *      both when picked new (the host refuses it) and when a saved model is removed later.
 * Writes a JSON report to stdout and to the path given as argv[2] (optional).
 */
import { spawn, spawnSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const plugin = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const repo = resolve(plugin, "../..")
const run = `run-scheduled-dispatch-${process.pid}`
const root = join(repo, "artifacts", "temp", "scheduled-live", run)
function resolveCli() {
  if (process.env.OPENCODE_CLI) return process.env.OPENCODE_CLI
  if (process.platform !== "win32") return "opencode"
  const root = process.env.APPDATA && join(process.env.APPDATA, "rune-opencode.stable", "cli")
  if (root && existsSync(root)) {
    for (const version of readdirSync(root).sort((a, b) => b.localeCompare(a, "en", { numeric: true }))) {
      const path = join(root, version, "opencode-cli.exe")
      if (existsSync(path)) return path
    }
  }
  if (process.env.LOCALAPPDATA) {
    const dir = join(process.env.LOCALAPPDATA, "Programs", "ai.opencode.desktop")
    for (const path of [join(dir, "opencode-cli.exe"), join(dir, "resources", "opencode-cli.exe")]) {
      if (existsSync(path)) return path
    }
  }
  return "opencode"
}
const cli = resolveCli()
if (spawnSync(cli, ["--version"], { windowsHide: true, timeout: 10000 }).status !== 0)
  throw Error("Set OPENCODE_CLI to a working OpenCode CLI.")
const report = { run, checks: [], requests: [], notes: [] }
const check = (name, passed, observed) => {
  report.checks.push({ name, passed: Boolean(passed), observed })
  console.error(`${passed ? "PASS" : "FAIL"} ${name}: ${JSON.stringify(observed)}`)
}
const delay = (ms) => new Promise((done) => setTimeout(done, ms))

// --- loopback stand-in provider ---------------------------------------------
const MARKERS = ["MARK-TIMED", "MARK-MANUAL", "MARK-DEFAULT", "MARK-ORDINARY", "MARK-UNAVAILABLE", "MARK-REMOVED"]
// Runs that must reach the provider; the unavailable/removed ones must never arrive under any model.
const EXPECTED = MARKERS.filter((marker) => !["MARK-UNAVAILABLE", "MARK-REMOVED"].includes(marker))
function markerOf(input) {
  const text = JSON.stringify(input.messages ?? input.input ?? "")
  return MARKERS.find((marker) => text.includes(marker)) ?? null
}
const provider = createServer((req, res) => {
  let raw = ""
  req.on("data", (chunk) => { raw += chunk })
  req.on("end", () => {
    let input = {}
    try { input = JSON.parse(raw || "{}") } catch {}
    if (!req.url.endsWith("/chat/completions")) {
      res.writeHead(404, { "content-type": "application/json" }).end("{}")
      return
    }
    report.requests.push({ model: String(input.model ?? ""), marker: markerOf(input), at: Date.now() })
    const id = `fixture-${report.requests.length}`
    const model = String(input.model ?? "alpha")
    if (!input.stream) {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
        id, object: "chat.completion", created: 1, model,
        choices: [{ index: 0, message: { role: "assistant", content: "Fixture complete." }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      }))
      return
    }
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" })
    const emit = (delta, finish_reason = null) => res.write(`data: ${JSON.stringify({
      id, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta, finish_reason }],
    })}\n\n`)
    emit({ role: "assistant", content: "Fixture complete." })
    emit({}, "stop")
    res.write(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: 1, model, choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })}\n\n`)
    res.end("data: [DONE]\n\n")
  })
})

async function listen(server) {
  await new Promise((ok, error) => { server.once("error", error); server.listen(0, "127.0.0.1", ok) })
  return server.address().port
}
async function sparePort() {
  const probe = createServer()
  const port = await listen(probe)
  await new Promise((ok) => probe.close(ok))
  return port
}

let child
function stopServer() {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true })
  else try { process.kill(-child.pid, "SIGKILL") } catch {}
}

async function main() {
  const d = {
    home: join(root, "home"), config: join(root, "config", "opencode"), state: join(root, "state"),
    data: join(root, "data"), cache: join(root, "cache"), temp: join(root, "temp"), work: join(root, "work"),
  }
  for (const path of Object.values(d)) mkdirSync(path, { recursive: true })
  const providerPort = await listen(provider)
  const writeConfig = (models) => writeFileSync(join(d.config, "opencode.jsonc"), JSON.stringify({
    enabled_providers: ["fixture"], model: "fixture/alpha", small_model: "fixture/alpha",
    permissions: [{ action: "*", resource: "*", effect: "allow" }],
    provider: { fixture: { npm: "@ai-sdk/openai-compatible", name: "Fixture",
      options: { baseURL: `http://127.0.0.1:${providerPort}/v1`, apiKey: "synthetic-fixture" },
      models: Object.fromEntries(models.map((id) => [id, { name: id }])) } },
  }, null, 2))
  writeConfig(["alpha", "beta", "gamma"])

  const port = await sparePort()
  const password = randomBytes(18).toString("hex")
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    /^(PATH|PATHEXT|COMSPEC|SYSTEMROOT|WINDIR|PROGRAMFILES(\(X86\))?|PROGRAMW6432|PROGRAMDATA|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE|OS|LANG)$/i.test(name)))
  Object.assign(env, {
    HOME: d.home, USERPROFILE: d.home, APPDATA: join(d.home, "AppData", "Roaming"), LOCALAPPDATA: join(d.home, "AppData", "Local"),
    TEMP: d.temp, TMP: d.temp, XDG_CONFIG_HOME: dirname(d.config), XDG_STATE_HOME: d.state, XDG_DATA_HOME: d.data,
    XDG_CACHE_HOME: d.cache, OPENCODE_CONFIG_DIR: d.config, OPENCODE_CONFIG: join(d.config, "opencode.jsonc"),
    OPENCODE_DB: join(d.data, "opencode.db"),
    OPENCODE_DISABLE_PROJECT_CONFIG: "1", OPENCODE_DISABLE_AUTOUPDATE: "1", OPENCODE_DISABLE_CLAUDE_CODE: "1",
    OPENCODE_SERVER_PASSWORD: password,
  })
  const startServer = () => {
    child = spawn(cli, ["serve", "--hostname", "127.0.0.1", "--port", String(port)], {
      cwd: d.work, env, windowsHide: true, stdio: ["ignore", "ignore", "ignore"], detached: process.platform !== "win32",
    })
  }
  startServer()
  const base = `http://127.0.0.1:${port}`
  const auth = { authorization: `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}` }
  const api = async (method, path, body) => {
    const response = await fetch(base + path, {
      method, signal: AbortSignal.timeout(20_000),
      headers: { ...auth, ...(body ? { "content-type": "application/json" } : {}), "x-opencode-directory": d.work },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    const text = await response.text()
    let value
    try { value = JSON.parse(text) } catch { value = text }
    if (!response.ok) throw new Error(`${method} ${path} -> HTTP ${response.status}: ${text.slice(0, 300)}`)
    return value?.data ?? value
  }
  const waitReady = async () => {
    let ready
    for (let i = 0; i < 60 && !ready; i++) {
      try { ready = await api("GET", "/api/info") } catch { await delay(500) }
    }
    if (!ready) throw new Error("private server did not answer /api/info within 30 s")
    return ready
  }
  const info = await waitReady()
  report.host = { version: info.version ?? info?.data?.version ?? null }
  const location = { directory: d.work }

  // The creating chat has an explicit model, so "unchanged" below is a real comparison.
  const parent = await api("POST", "/api/session", { title: "dispatch parent", location, model: { providerID: "fixture", id: "alpha" } })
  const parentBefore = await api("GET", `/api/session/${parent.id}`)
  report.parentModelBefore = parentBefore.model ?? null
  const create = (name, trigger, to) => api("POST", "/api/experimental/automation", {
    sessionID: parent.id, name, trigger, action: { type: "prompt", prompt: `${name} — reply with one word.`, to },
  })
  const timed = await create("MARK-TIMED", { type: "every", every: "1 minute" }, { subagent: "general", model: "fixture/beta" })
  const manual = await create("MARK-MANUAL", { type: "at", at: "in 6 hours" }, { subagent: "general", model: "fixture/gamma" })
  const fallback = await create("MARK-DEFAULT", { type: "at", at: "in 6 hours" }, { subagent: "general" })
  report.automations = { timed: timed.action?.to, manual: manual.action?.to, fallback: fallback.action?.to }
  check("host keeps to.model on create", timed.action?.to?.model === "fixture/beta" && manual.action?.to?.model === "fixture/gamma", report.automations)

  // A model on a session target is rejected by the host.
  let rejected = false
  try {
    await api("POST", "/api/experimental/automation", { sessionID: parent.id, name: "bad", trigger: { type: "at", at: "in 6 hours" },
      action: { type: "prompt", prompt: "x", to: { session: parent.id, model: "fixture/beta" } } })
  } catch (error) { rejected = /HTTP 4\d\d/.test(error.message) }
  check("host rejects a model on a session target", rejected, { rejected })

  // A pick the provider no longer offers: the host must not substitute another model.
  const unavailable = { created: false, rejected: null }
  let missing
  try {
    missing = await create("MARK-UNAVAILABLE", { type: "at", at: "in 6 hours" }, { subagent: "general", model: "fixture/removed" })
    unavailable.created = true
    await api("POST", `/api/experimental/automation/${missing.id}/run`)
  } catch (error) { unavailable.rejected = String(error?.message ?? error).slice(0, 200) }
  report.unavailable = unavailable

  await api("POST", `/api/experimental/automation/${manual.id}/run`)
  await api("POST", `/api/experimental/automation/${fallback.id}/run`)
  await api("POST", `/api/session/${parent.id}/prompt`, { text: "MARK-ORDINARY reply with one word." })

  const seen = (marker) => report.requests.filter((request) => request.marker === marker).map((request) => request.model)
  const deadline = Date.now() + 150_000
  while (Date.now() < deadline && EXPECTED.some((marker) => seen(marker).length === 0)) await delay(1_000)
  // Give the unavailable run as long as the others took, plus a margin, to show it never arrives.
  await delay(10_000)

  check("manual run of a child task uses its model (gamma)", seen("MARK-MANUAL").length > 0 && seen("MARK-MANUAL").every((m) => m === "gamma"), seen("MARK-MANUAL"))
  check("timed run of a child task uses its model (beta)", seen("MARK-TIMED").length > 0 && seen("MARK-TIMED").every((m) => m === "beta"), seen("MARK-TIMED"))
  check("a child task with Agent default uses the default (alpha)", seen("MARK-DEFAULT").length > 0 && seen("MARK-DEFAULT").every((m) => m === "alpha"), seen("MARK-DEFAULT"))
  check("an ordinary turn in the creating chat stays on alpha", seen("MARK-ORDINARY").length > 0 && seen("MARK-ORDINARY").every((m) => m === "alpha"), seen("MARK-ORDINARY"))
  const parentAfter = await api("GET", `/api/session/${parent.id}`)
  const sameModel = (a, b) => !!a && !!b && a.providerID === b.providerID && (a.id ?? a.modelID) === (b.id ?? b.modelID)
  check("the creating chat's model is unchanged (fixture/alpha before and after)",
    sameModel(parentBefore.model, parentAfter.model) && (parentAfter.model.id ?? parentAfter.model.modelID) === "alpha",
    { before: parentBefore.model ?? null, after: parentAfter.model ?? null })
  const list = await api("GET", "/api/experimental/automation")
  report.runs = (Array.isArray(list) ? list : []).map((row) => ({ name: row.name, runCount: row.runCount, lastOutcome: row.lastOutcome ?? null }))
  const missingRow = report.runs.find((row) => row.name === "MARK-UNAVAILABLE")
  check("an unavailable model sends zero substitute requests", seen("MARK-UNAVAILABLE").length === 0,
    { requests: seen("MARK-UNAVAILABLE"), created: unavailable.created, rejected: unavailable.rejected, outcome: missingRow?.lastOutcome ?? null })

  // A saved pick that disappears later: save a task on beta, restart the same server
  // (same database) with beta removed, then run it. Nothing may reach the provider.
  const saved = await create("MARK-REMOVED", { type: "at", at: "in 6 hours" }, { subagent: "general", model: "fixture/beta" })
  stopServer()
  await delay(1_500)
  writeConfig(["alpha", "gamma"])
  startServer()
  await waitReady()
  let runError = null
  try { await api("POST", `/api/experimental/automation/${saved.id}/run`) } catch (error) { runError = String(error?.message ?? error).slice(0, 200) }
  await delay(15_000)
  const after = await api("GET", "/api/experimental/automation")
  const savedRow = (Array.isArray(after) ? after : []).find((row) => row.id === saved.id)
  report.removedLater = { runError, runCount: savedRow?.runCount ?? null, lastOutcome: savedRow?.lastOutcome ?? null, lastOutput: String(savedRow?.lastOutput ?? "").slice(0, 200) }
  check("a saved model removed later sends zero substitute requests", seen("MARK-REMOVED").length === 0,
    { requests: seen("MARK-REMOVED"), ...report.removedLater })
}

let failed = false
try {
  await main()
} catch (error) {
  failed = true
  report.notes.push(`error: ${String(error?.message ?? error)}`)
  console.error(error)
} finally {
  stopServer()
  provider.close()
  await delay(1_500)
  try { rmSync(root, { recursive: true, force: true, maxRetries: 3 }) } catch (error) { report.notes.push(`cleanup: ${error.message}`) }
  report.scratchRemoved = !existsSync(root)
  if (!report.scratchRemoved) failed = true
  report.passed = !failed && report.checks.length > 0 && report.checks.every((item) => item.passed)
  const text = JSON.stringify(report, null, 2)
  console.log(text)
  if (process.argv[2]) writeFileSync(process.argv[2], text)
  process.exit(report.passed ? 0 : 1)
}
