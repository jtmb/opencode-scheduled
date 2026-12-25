import test from "node:test"
import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import { createHost, textOf, findByKey, fire } from "./psychoscript-host.cjs"
import { createScheduled } from "../gui/lib/state.js"

function remoteForm(catalog, editing, rejectPause = false) {
  const calls = []
  const chat = { id: "ses_remote", server: "lab", directory: "/work/rose garden" }
  const editors = {}
  for (const field of ["name", "prompt", "tz", "onceAt", "everyN", "cron", "expires", "search"]) {
    let text = ""
    editors[field] = { Text: () => text, SetText: value => { text = value } }
  }
  const app = createScheduled({
    Servers: { List: () => [{ key: "local", isLocal: true }, { key: "lab" }] },
    Sessions: { Routed: () => chat, Get: () => chat },
    Server: { RequestAsync: async (method, path, body, options) => {
      calls.push({ method, path, body, ...options })
      if (path.startsWith("/api/model?")) return catalog()
      if (rejectPause && path.endsWith("/pause")) return { ok: false, status: 409 }
      return { ok: true, json: method === "POST" ? { id: "aut_new" } : [] }
    } },
  }, editors)
  app.setPanelProps(chat.id, chat.directory, true)
  app.startCreate(app.panel, editing, undefined, { sessionId: chat.id, preferCurrent: true, prompt: "Check soil" })
  app.chooseTargetMode(app.panel, "child")
  editors.name.SetText("Garden")
  app.panel.form.scheduleMode = "cron"
  editors.cron.SetText("0 9 * * *")
  return { app, calls, chat }
}

for (const scenario of ["listed", "offline", "missing", "pause refused"]) {
  test(`paused remote edit preserves the saved variant: ${scenario}`, async () => {
    let resolve
    const pending = new Promise(done => { resolve = done })
    const row = { ...sample, id: "aut_old", key: "lab\0aut_old", server: "lab", sessionID: "ses_remote",
      status: "paused", directory: "/work/rose garden", trigger: { type: "cron", cron: "0 9 * * *" },
      action: { type: "prompt", prompt: "Check soil", to: { subagent: "general", model: "demo/rose#fast" } } }
    const { app, calls } = remoteForm(() => pending, row, scenario === "pause refused")
    try {
      assert.equal(app.childModelMissing(app.panel), false)
      assert.equal(app.panel.form.catalog, "loading")
      resolve({ ok: scenario !== "offline", status: scenario === "offline" ? 503 : 200,
        json: { data: scenario === "missing" ? [] : [{ providerID: "demo", id: "rose", name: "Rose", variants: ["fast"] }] } })
      await new Promise(done => setImmediate(done))
      assert.equal(app.panel.form.catalog, scenario === "offline" ? "error" : "ready")
      assert.equal(app.childModelMissing(app.panel), scenario === "missing")
      assert.equal(app.childModelOptions(app.panel).filter(m => m.value === "demo/rose#fast").length, 1)
      await app.submitForm(app.panel)
      const writes = calls.filter(c => c.method !== "GET")
      assert.equal(writes[0]?.body.action.to.model, "demo/rose#fast", app.panel.form?.error)
      assert.ok(writes.every(c => c.server === "lab"))
      assert.deepEqual(writes.map(c => [c.method, c.path.split("/automation").pop()]), [
        ["POST", ""], ["POST", "/aut_new/pause"], ["DELETE", scenario === "pause refused" ? "/aut_new" : "/aut_old"],
      ])
      if (scenario === "pause refused") assert.match(app.panel.form.error, /pause/i)
    } finally { app.dispose() }
  })
}

for (const variant of [true, false]) {
  test(`remote child uses the chat directory and ${variant ? "selected variant" : "agent default"}`, async () => {
    const models = variant ? [{ providerID: "demo", modelID: "rose", name: "Rose", variants: ["fast"] }] : []
    const { app, calls, chat } = remoteForm(() => ({ ok: true, json: { data: models } }))
    try {
      await new Promise(resolve => setImmediate(resolve))
      const reads = calls.filter(c => c.path.startsWith("/api/model?"))
      assert.equal(reads.length, 1)
      assert.equal(reads[0].server, "lab")
      assert.equal(reads[0].directory, chat.directory)
      assert.equal(new URLSearchParams(reads[0].path.split("?")[1]).get("location[directory]"), chat.directory)
      assert.equal(app.panel.form.catalog, "ready")
      assert.deepEqual(app.panel.form.models.map(m => m.value), variant ? ["demo/rose", "demo/rose#fast"] : [])
      if (variant) app.setChildModel(app.panel, "demo/rose#fast")
      await app.submitForm(app.panel)
      const writes = calls.filter(c => c.method !== "GET")
      assert.equal(writes.length, 1, app.panel.form?.error)
      assert.equal(writes[0].server, "lab")
      assert.equal(writes[0].path, "/api/experimental/automation")
      assert.equal(writes[0].body.sessionID, chat.id)
      assert.deepEqual(writes[0].body.action.to, variant
        ? { subagent: "general", model: "demo/rose#fast" } : { subagent: "general" })
    } finally { app.dispose() }
  })
}

test("resume targets only the remote copy when automation IDs collide", async () => {
  const requests = []
  let resumed = false
  const app = createScheduled({
    Servers: { List: () => [{ key: "local" }, { key: "lab" }] },
    Server: { RequestAsync: async (method, path, body, { server }) => {
      requests.push([method, path, server])
      if (method === "POST") resumed = true
      return { ok: true, json: [{ id: "aut_shared", name: server,
        status: server === "lab" && resumed ? "active" : "paused", action: { type: "shell" } }] }
    } },
  }, {})
  try {
    await app.load()
    assert.equal(app.rows.length, 2)
    requests.length = 0
    await app.toggleStatus(app.rows.find(r => r.server === "lab"))
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(requests, [["POST", "/api/experimental/automation/aut_shared/resume", "lab"],
      ["GET", "/api/experimental/automation", "lab"]])
    assert.deepEqual(Object.fromEntries(app.rows.map(r => [r.server, r.status])), { local: "paused", lab: "active" })
  } finally { app.dispose() }
})

const sample = { name: "Water plants", status: "active", trigger: { type: "every", every: "1 hour" },
  action: { type: "prompt", prompt: "Check soil", to: { session: "ses_old" } } }

for (const outcome of ["success", "cancel", "bad-file", "create-error", "pause-error", "cleanup-error"]) {
  test(`import to local server: ${outcome}`, async () => {
    const calls = []
    const notices = []
    const file = JSON.stringify({ format: "veyra-automations", version: 1, automations: [
      sample, { ...sample, name: "Not trusted", action: { type: "shell", command: "unused" } },
    ] })
    const app = createScheduled({
      Servers: { List: () => [{ key: "remote" }, { key: "local", isLocal: true }] },
      Workspace: { PickFileAsync: async () => ["sample.json"],
        ReadFileAsync: async () => ({ text: outcome === "bad-file" ? "{}" : file }) },
      Dialog: { ConfirmAsync: async () => outcome !== "cancel" },
      Toast: { Show: event => notices.push(event) },
      Server: { RequestAsync: async (method, path, body, opts) => {
        if (method === "GET") return path.includes("/session/") ? { ok: false, status: 404 } : { ok: true, json: [] }
        calls.push({ method, path, body, server: opts.server })
        if (method === "POST" && path === "/api/session") return { ok: true, json: { id: "ses_new" } }
        if (path.endsWith("automation") && outcome === "create-error") return { ok: false, status: 409 }
        if (path.endsWith("/pause") && ["pause-error", "cleanup-error"].includes(outcome)) return { ok: false, status: 503 }
        if (method === "DELETE" && outcome === "cleanup-error") return { ok: false, status: 503 }
        return { ok: true, json: { id: "aut_test" } }
      } },
    }, {})
    try {
      app.configureDirectory("/work/sample")
      await app.importNow(app.panel)
      assert.equal(app.panel.importing, false)
      if (["bad-file", "cancel"].includes(outcome)) {
        assert.deepEqual(calls, [])
        assert.equal(notices.length, outcome === "cancel" ? 0 : 1)
        return
      }
      assert.ok(calls.every(c => c.server === "local"))
      assert.equal(calls.filter(c => c.path.endsWith("automation")).length, 1)
      assert.equal(calls[1].body.action.to.session, "ses_new")
      const deleted = calls.filter(c => c.method === "DELETE").map(c => c.path)
      const automation = "/api/experimental/automation/aut_test"
      const chat = "/api/session/ses_new"
      assert.deepEqual(deleted, { success: [], "pause-error": [automation, chat], "create-error": [chat],
        "cleanup-error": [automation] }[outcome])
      if (outcome !== "create-error") assert.equal(calls[2].path, `${automation}/pause`)
      if (outcome === "cleanup-error") assert.match(notices.at(-1).description, /may still run/)
      assert.equal(notices.at(-1).variant, outcome === "success" ? "success" : "error")
    } finally { app.dispose() }
  })
}

test("an empty filtered export asks before sharing all rows", async () => {
  let choice
  let offered
  const saves = []
  const app = createScheduled({
    Dialog: { SelectAsync: async ({ options }) => { offered = options; return choice } },
    Workspace: { SaveDownloadAsync: async (name, text) => saves.push(JSON.parse(text)) },
  }, {})
  try {
    app.rows = [sample]
    app.panel.filter = "paused"
    await app.exportNow(app.panel)
    assert.deepEqual(offered.map(o => o.value), ["all"])
    assert.equal(saves.length, 0)
    choice = "all"
    await app.exportNow(app.panel)
    assert.equal(saves[0].automations[0].name, sample.name)
  } finally { app.dispose() }
})

for (const succeeds of [true, false]) {
  test(`pause is immediate and ${succeeds ? "persists" : "rolls back"} after the server responds`, async () => {
    const row = { id: "aut_test", status: "active", name: "Water plants", action: { type: "shell" } }
    let release
    const pending = new Promise(resolve => { release = resolve })
    const notices = []
    const calls = []
    const app = createScheduled({
      Servers: { List: () => [{ key: "local", state: "ready" }] },
      Toast: { Show: message => notices.push(message) },
      Server: { RequestAsync: async (method, path, body, opts) => {
        calls.push([method, path, opts.server])
        if (method === "POST") {
          await pending
          if (!succeeds) return { ok: false, status: 409, json: { message: "Rejected" } }
          row.status = "paused"
        }
        return { ok: true, json: [row] }
      } },
    }, {})
    try {
      await app.load()
      const action = app.toggleStatus(app.rows[0])
      assert.equal(app.rows[0].status, "paused")
      await app.load()
      assert.equal(app.rows[0].status, "paused", "an older list response must not override the click")
      assert.deepEqual(calls.filter(([method]) => method === "POST"),
        [["POST", "/api/experimental/automation/aut_test/pause", "local"]])
      release()
      await action
      await new Promise(resolve => setImmediate(resolve))
      assert.equal(app.rows[0].status, succeeds ? "paused" : "active")
      assert.equal(notices.length, succeeds ? 0 : 1)
    } finally {
      release()
      app.dispose()
    }
  })
}

test("a connected server loads rows, details and the create form", async () => {
  const row = { id: "aut_test", name: "Water plants", status: "active", runCount: 2,
    lastRunAt: 1797000000000, lastOutput: "Dry beds: 3", lastOutcome: "success",
    sessionID: "ses_sample", trigger: { type: "every", every: "1 hour" },
    action: { type: "prompt", prompt: "Check soil", to: { session: "ses_sample" } } }
  const host = createHost({
    root: fileURLToPath(new URL("../gui", import.meta.url)), library: "es2019",
    options: { directory: "/work/automations" },
    services: {
      Servers: { List: () => [{ key: "local", state: "ready" }] },
      Sessions: { Routed: () => ({ id: "ses_sample", server: "local", directory: "/work/sample" }), Get: () => null },
      Layout: { OpenPanel() {} },
      Server: { IsLocal: () => true, RequestAsync: async (method, path) =>
        ({ ok: true, json: path === "/api/experimental/automation" ? [row] : [] }) },
    },
  })
  try {
    await host.startWindow()
    await new Promise(resolve => setImmediate(resolve))
    const draw = () => host.render(host.find("AddPanel", "main"),
      { sessionId: "ses_sample", directory: "/work/sample", active: true, width: 360, height: 720 })
    const list = draw()
    assert.match(textOf(list), /Water plants/)
    fire(findByKey(list, "row:local:aut_test"))
    const detail = draw()
    assert.equal(findByKey(detail, "prompt-markdown").props.source, "Check soil")
    fire(findByKey(detail, "prompt-toggle"))
    assert.equal(findByKey(draw(), "prompt-code").props.content, "Check soil")
    fire(findByKey(detail, "detail-tabs-strip"), "onChange", { value: "runs" })
    const runs = draw()
    // Run rows are frames (list-row pattern since the 2026-12-21 visual pass): the chosen run is `selected`.
    assert.equal(findByKey(runs, "run:2").props.selected, true)
    assert.deepEqual(findByKey(runs, "run:2").props.keys, ["Enter"])
    assert.equal(findByKey(runs, "run-output-code").props.content, "Dry beds: 3")
    host.find("AddCommand", "create").spec.run("Check flowers")
    assert.match(textOf(draw()), /New automation/)
  } finally {
    host.dispose()
  }
})

test("the schedule's state, its next run and the last result are told apart", async () => {
  const cases = [
    [{ status: "active", nextDueAt: Date.now() + 7200000, lastOutcome: "failed" }, "Active", /\d/, true],
    [{ status: "active" }, "Active", /^Not reported$/, false],
    [{ status: "paused" }, "Paused", /^None while paused$/, false],
    [{ status: "paused", lastOutcome: "failed" }, "Paused after failure", /^None while paused$/, false],
    [{ status: "done", lastOutcome: "fired" }, "Done", /^None, it has finished$/, false],
    [{ status: "done", lastOutcome: "expired" }, "Expired", /^None, it has expired$/, false],
  ]
  for (const [over, schedule, next, failedLine] of cases) {
    const row = { id: "aut_state", name: "Water plants", runCount: 1, lastRunAt: 1797000060000, sessionID: "ses_sample", directory: "/work/sample",
      trigger: { type: "every", every: "1 hour" }, action: { type: "prompt", prompt: "Check soil", to: { session: "ses_sample" } }, ...over }
    const writes = []
    const host = createHost({
      root: fileURLToPath(new URL("../gui", import.meta.url)), library: "es2019", options: { directory: "/work/automations" },
      services: {
        Servers: { List: () => [{ key: "local", state: "ready" }] },
        Sessions: { Routed: () => ({ id: "ses_sample", server: "local", directory: "/work/sample" }), Get: () => null },
        Layout: { OpenPanel() {} },
        Server: { IsLocal: () => true, RequestAsync: async (method, path) => {
          if (method !== "GET") writes.push([method, path])
          return { ok: true, json: path === "/api/experimental/automation" ? [row] : [] }
        } },
      },
    })
    try {
      await host.startWindow()
      await new Promise(resolve => setImmediate(resolve))
      const draw = () => host.render(host.find("AddPanel", "main"), { sessionId: "ses_sample", directory: "/work/sample", active: true, width: 360, height: 720 })
      const list = draw()
      assert.equal(!!findByKey(list, "last-failed"), failedLine, `${schedule}: list line`)
      fire(findByKey(list, "row:local:aut_state"))
      const detail = draw()
      assert.equal(textOf(findByKey(detail, "detail-schedule:v")).trim(), schedule)
      assert.match(textOf(findByKey(detail, "detail-next-run:v")).trim(), next)
      assert.deepEqual(writes, [], "looking at it runs nothing")
      // A box that only scrolls down squeezes its content in Desktop 2.6.6; a column scrolls.
      assert.equal(findByKey(detail, "prompt-content").type, "col")
    } finally { host.dispose() }
  }
})

test("a run's conversation draws within the 2.6 prop contract (user bubble width is a number)", async () => {
  // Regression (2026-12-21): the user bubble used maxW "85%", which Desktop 2.6.6 refuses ("maxW must be a
  // number, got string"), so the panel stopped drawing as soon as a fired run had a conversation.
  const row = { id: "aut_chat", name: "Water plants", status: "active", runCount: 2,
    lastRunAt: 1797000060000, lastOutcome: "fired", sessionID: "ses_sample", trigger: { type: "every", every: "1 hour" },
    action: { type: "prompt", prompt: "Check soil", to: { session: "ses_sample" } } }
  const messages = [
    { type: "user", text: "Check soil", time: { created: 1797000060000 } },
    { type: "assistant", content: [{ type: "text", text: "Beds 2 and 5 are dry." }], time: { created: 1797000061000 } },
  ]
  const host = createHost({
    root: fileURLToPath(new URL("../gui", import.meta.url)), library: "es2019",
    options: { directory: "/work/automations" },
    services: {
      Servers: { List: () => [{ key: "local", state: "ready" }] },
      Sessions: { Routed: () => ({ id: "ses_sample", server: "local", directory: "/work/sample" }), Get: () => null },
      Layout: { OpenPanel() {} },
      Server: { IsLocal: () => true, RequestAsync: async (method, path) =>
        ({ ok: true, json: path === "/api/experimental/automation" ? [row]
          : path.startsWith("/api/session/ses_sample/message") ? { data: messages } : [] }) },
    },
  })
  try {
    await host.startWindow()
    await new Promise(resolve => setImmediate(resolve))
    const draw = () => host.render(host.find("AddPanel", "main"),
      { sessionId: "ses_sample", directory: "/work/sample", active: true, width: 360, height: 720 })
    fire(findByKey(draw(), "row:local:aut_chat"))
    fire(findByKey(draw(), "detail-tabs-strip"), "onChange", { value: "runs" })
    draw()
    for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve))
    const runs = draw()
    const bubble = findByKey(runs, "msg:0:bubble")
    assert.ok(bubble, "the user's prompt is drawn as a bubble")
    assert.equal(typeof bubble.props.maxW, "number")
    assert.equal(findByKey(runs, "msg:1:md").props.source, "Beds 2 and 5 are dry.")
  } finally {
    host.dispose()
  }
})

for (const scenario of ["ready", "occupied", "other server", "other tab", "disposed"]) {
  test(`failure repair creates only a draft in the pinned project: ${scenario}`, async () => {
    const writes = [], requests = [], queue = []
    const row = { key: "lab:aut_a", id: "aut_a", name: "Garden", server: "lab", directory: "/garden",
      status: "paused", lastOutcome: "failed", lastOutput: "omitted" + "x".repeat(2000) + "dry soil" }
    let active = { id: "first", active: true }
    const app = createScheduled({
      Servers: { List: () => [{ key: "lab", state: "ready" }] },
      Server: { RequestAsync: async (method, path, body, options) => {
        requests.push([method, path, body.location.directory, options.server])
        return { ok: true, json: { data: { id: "ses_fix" } } }
      } },
      Tabs: { List: () => [active], Open: spec => {
        active = { id: "new", server: spec.server, sessionId: spec.sessionId, active: true }
        return active.id
      } },
      Sessions: { Routed: () => ({ id: "ses_fix", serverId: scenario === "other server" ? "local" : "lab", directory: "/garden" }) },
      Composer: { Text: () => scenario === "occupied" ? "unsent" : "", SetText: text => writes.push(text),
        Directory: () => "/garden", Delivery: () => true, Composing: () => false },
      Toast: { Show() {} },
    }, {}, { delay: (_, run) => queue.push(run) })
    try {
      await app.repairDraft(row)
      if (scenario === "other tab") active.id = "elsewhere"
      if (scenario === "disposed") app.dispose()
      for (const run of queue) run()
      assert.deepEqual(requests, [["POST", "/api/session", "/garden", "lab"]])
      assert.equal(writes.length, scenario === "ready" ? 1 : 0)
      if (writes.length) {
        assert.match(writes[0], /Garden.*aut_a/)
        assert.match(writes[0], /dry soil/)
        assert.doesNotMatch(writes[0], /omitted/)
      }
    } finally { app.dispose() }
  })
}

test("manual runs use the owning engine once, never a direct chat prompt", async () => {
  const posts = []
  const app = createScheduled({
    Servers: { List: () => [{ key: "lab", state: "ready" }] },
    Server: { RequestAsync: async (method, path, body, options) => {
      if (method === "POST") posts.push([options.server, path, body])
      return { ok: true, json: [] }
    } },
  }, {})
  try {
    for (const action of [{ type: "prompt", prompt: "Check soil", to: { session: "ses_a" } },
      { type: "prompt", to: { subagent: "general" } }, { type: "code" }, { type: "shell" }]) {
      const id = `aut_${posts.length}`
      const row = { id, key: `lab:${id}`, server: "lab", status: "active", trigger: { type: "cron" }, action }
      for (const overrides of [{ status: "paused" }, { status: "done" }, { running: true },
        { trigger: { type: "event" } }, { stale: true }]) {
        app.startRun({ ...row, ...overrides })
      }
      assert.equal(posts.length, Number(id.slice(4)))
      const request = app.startRun(row)
      app.startRun(row)
      await request
      assert.deepEqual(posts.at(-1), ["lab", `/api/experimental/automation/${id}/run`, undefined])
      assert.equal(posts.length, Number(id.slice(4)) + 1)
    }
  } finally { app.dispose() }
})

test("search includes ID, trigger, code and command without ignoring the status filter", () => {
  let term
  const app = createScheduled({}, { search: { Text: () => term } })
  try {
    const row = { name: "Example", status: "active", trigger: { type: "event", server: "nursery", event: "dry" } }
    app.rows = [
      { ...row, id: "aut_a", action: { type: "code", code: "return 42" } },
      { ...row, id: "aut_b", action: { type: "shell", command: "echo sample" } },
    ]
    for (const [query, ids] of [["AUT_A", ["aut_a"]], ["nursery", ["aut_a", "aut_b"]], ["return 42", ["aut_a"]], ["echo sample", ["aut_b"]]]) {
      term = query
      assert.deepEqual(app.filteredRows({ filter: "all" }).map(row => row.id), ids, query)
      assert.equal(app.filteredRows({ filter: "paused" }).length, 0)
    }
  } finally { app.dispose() }
})

for (const [action, label, source] of [
  [{ type: "code", code: "return 42", args: { count: 3 } }, "Code", "return 42"],
  [{ type: "shell", command: "echo sample" }, "Shell command", "echo sample"],
]) test(`${label} is identified in the list and displayed as inert text in details`, async () => {
  const row = { id: "aut_kind", name: "Example", status: "active", runCount: 0, running: true, expires: 1893456000000,
    sessionID: "ses_sample", trigger: { type: "every", every: "1 hour" }, action }
  const requests = []
  let menu
  const host = createHost({
    root: fileURLToPath(new URL("../gui", import.meta.url)), library: "es2019",
    options: { directory: "/work/automations" },
    services: {
      Servers: { List: () => [{ key: "local", state: "ready" }] },
      Sessions: { Routed: () => ({ id: "ses_sample", server: "local", directory: "/work/sample" }), Get: () => null },
      Menu: { OpenAsync: async options => { menu = options } },
      Server: { IsLocal: () => true, RequestAsync: async (method, path) => {
        requests.push(method)
        return { ok: true, json: path === "/api/experimental/automation" ? [row] : [] }
      } },
    },
  })
  try {
    await host.startWindow()
    await new Promise(resolve => setImmediate(resolve))
    const draw = () => host.render(host.find("AddPanel", "main"),
      { sessionId: "ses_sample", directory: "/work/sample", active: true, width: 320, height: 720 })
    const list = draw()
    assert.ok(textOf(list).includes(label), textOf(list))
    assert.match(textOf(list), /Running/)
    fire(findByKey(list, "row:local:aut_kind"))
    const detail = draw()
    assert.equal(findByKey(detail, "action-source").props.content, source)
    assert.equal(findByKey(detail, "action-source").props.language, action.type === "shell" ? "bash" : "javascript")
    if (action.args) assert.deepEqual(JSON.parse(findByKey(detail, "action-args").props.content), action.args)
    assert.ok(findByKey(detail, "detail-expiry"))
    assert.ok(!findByKey(detail, "detail-model"))
    fire(findByKey(detail, "detail-menu:local:aut_kind"))
    assert.ok(menu.items.every(item => !["edit", "duplicate"].includes(item.id)))
    assert.ok(requests.every(method => method === "GET"))
  } finally { host.dispose() }
})

test("Automations registers a panel, fallback dialog and named icon-only header", async () => {
  const host = createHost({
    root: fileURLToPath(new URL("../gui", import.meta.url)),
    library: "es2019",
    options: { directory: "/work/automations" },
    services: {
      Servers: { List: () => [] },
      Sessions: { Routed: () => null, Get: () => null },
      Server: { IsLocal: () => true },
    },
  })
  try {
    await host.startWindow()
    const props = { sessionId: "ses_sample", directory: "/work/sample", active: true, width: 360, height: 750 }
    const panel = host.render(host.find("AddPanel", "main"), props)
    assert.match(textOf(panel), /Automations|No connected/i)
    const dialog = host.render(host.find("AddDialog", "automations"), {})
    assert.match(textOf(dialog), /Automations|No connected/i)
    const header = host.render(host.find("AddSlot", "header"), props)
    textOf(header)
    assert.equal(header.props.text, "")
    assert.equal(header.props.help, "Automations")
    assert.equal(header.props.label, header.props.help)
  } finally {
    host.dispose()
  }
})
