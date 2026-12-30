import test from "node:test"
import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import { createHost, textOf, findByKey, fire } from "./psychoscript-host.cjs"
import { createScheduled } from "../gui/lib/state.js"

for (const failure of ["task", "chat", "shared"]) {
  test(`delete automation: ${failure}`, async () => {
    const row = { id:"aut_old", key:"local\0aut_old", server:"local", name:"Demo",
      sessionID:"ses_demo", action:{type:"prompt",to:{session:"ses_demo"}} }
    const deletes = [], messages = [], reads = [], questions = []
    let data = { owned:JSON.stringify({[row.key]:row.sessionID}) }
    const app = createScheduled({
      Servers:{List:()=>[{key:"local",isLocal:true}]},
      Store:{Value:()=>({Get:()=>data,Set:v=>{data=v}})},
      Toast:{Show:m=>messages.push(m)}, Dialog:{ConfirmAsync:async q=>{questions.push(q);return true}},
      Server:{RequestAsync:async(method,path)=>{
        if (method === "GET") reads.push(path)
        if (method === "DELETE") {
          const kind = path.includes("ses_demo") ? "chat" : "task"
          deletes.push(kind)
          if (kind === failure) return {ok:false,status:503}
        }
        return {ok:true,status:200,json:[]}
      }},
    }, {})
    app.rows = [row]
    if (failure === "shared") app.rows.push({...row,id:"aut_other",key:"local\0aut_other"})
    await app.deleteRow(row)
    assert.equal(reads.includes("/api/experimental/automation"), failure !== "task")
    assert.match(questions[0].body, failure === "shared" ? /another automation/ : /chat and messages/)
    if (failure === "shared") assert.equal(messages[0].description, "The shared chat was kept.")
    assert.deepEqual(deletes, failure === "chat" ? ["task","chat"] : ["task"])
    assert.equal(app.rows.includes(row), failure === "task")
    assert.match(messages[0].title, failure === "task" ? /Could not delete/ : /Automation deleted/)
    if (failure === "chat") assert.match(messages[0].description, /ses_demo.*manually/)
  })
}

// Owner report 2026-12-29: `Remote plugin cannot target server "local"` was the whole panel in a chat on another
// machine, so its automations could not be seen or deleted. Desktop 2.6 answers so for every server but the copy's own.
function remoteCopy(own, options = {}) {
  const calls = [], messages = []
  let rows = [{ id: "aut_far", name: "Nightly", status: "active", trigger: { type: "every", every: "1h" }, runCount: 0,
    directory: "/work/app", sessionID: "ses_far", action: { type: "prompt", to: { session: "ses_far" } } }]
  const app = createScheduled({
    Servers: { List: () => [{ key: "local", name: "Desk", isLocal: true, state: "ready" },
      { key: "https://far.example", name: "Laptop", isLocal: false, state: "ready", current: true }] },
    Toast: { Show: m => messages.push(m) }, Dialog: { ConfirmAsync: async () => true },
    Server: { RequestAsync: async (method, path, body, opts) => {
      if (opts.server !== own) return { ok: false, status: 0, error: `Remote plugin cannot target server "${opts.server}"` }
      calls.push({ method, path, server: opts.server })
      if (options.fails) return { ok: false, status: 503 }
      if (method === "DELETE" && path.includes("aut_far")) rows = []
      return { ok: true, status: 200, json: path === "/api/experimental/automation" ? { data: rows } : { data: {} } }
    } },
  }, {})
  return { app, calls, messages }
}

test("in a chat on another machine the panel lists and deletes that machine's automations", async () => {
  const { app, calls, messages } = remoteCopy("https://far.example")
  await app.load()
  assert.equal(app.error, undefined, "servers this copy may not reach are not an error")
  assert.deepEqual(app.rows.map(r => [r.id, r.server, r.multiServer]), [["aut_far", "https://far.example", false]])
  assert.equal(app.scheduledServer().id, "https://far.example", "new automations go to the reachable machine")
  assert.equal(app.canReach("local"), false)
  await app.deleteRow(app.rows[0])
  assert.deepEqual(calls.filter(c => c.method === "DELETE"),
    [{ method: "DELETE", path: "/api/experimental/automation/aut_far", server: "https://far.example" }])
  assert.deepEqual(app.rows, [])
  assert.equal(app.error, undefined)
  assert.equal(messages[0].title, "Automation deleted")
})

test("that machine's own failure is what shows, not the refusal of another server", async () => {
  const { app } = remoteCopy("https://far.example", { fails: true })
  await app.load()
  assert.match(app.error, /503/)
})

test("a refusal that ends brings the server back at the next load", async () => {
  let own = "https://far.example"
  const app = createScheduled({
    Servers: { List: () => [{ key: "local", isLocal: true, state: "ready" }, { key: "https://far.example", state: "ready" }] },
    Server: { RequestAsync: async (method, path, body, { server }) => {
      if (own && server !== own) throw Error(`Remote plugin cannot target server "${server}"`)
      return { ok: true, json: [{ ...sample, id: "aut_" + (server === "local" ? "desk" : "far") }] }
    } },
  }, {})
  await app.load()
  assert.deepEqual(app.rows.map(r => r.id), ["aut_far"], "a rejected call is the same refusal")
  assert.equal(app.canReach("unknown"), false)
  own = undefined
  await app.load()
  assert.deepEqual(app.rows.map(r => r.id).sort(), ["aut_desk", "aut_far"])
  assert.equal(app.scheduledServer().id, "local")
})

for (const action of ["import", "create"]) {
  test(`${action} before the first load goes to the machine the chat is on`, async () => {
    const writes = [], questions = []
    const editors = {}
    for (const field of ["name", "prompt", "tz", "onceAt", "everyN", "cron", "expires", "search"]) {
      let text = ""
      editors[field] = { Text: () => text, SetText: value => { text = value } }
    }
    const app = createScheduled({
      Servers: { List: () => [{ key: "local", name: "Desk", isLocal: true, state: "ready" }, { key: "far", name: "Laptop", state: "ready" }] },
      Workspace: { PickFileAsync: async () => ["sample.json"], ReadFileAsync: async () => ({
        text: JSON.stringify({ format: "veyra-automations", version: 1, automations: [sample] }) }) },
      Dialog: { ConfirmAsync: async q => { questions.push(q.body); return true } }, Toast: { Show() {} },
      Server: { IsLocal: () => false, RequestAsync: async (method, path, body, { server }) => {
        if (method !== "GET") writes.push([server, method, path])
        if (server !== "far") return { ok: false, status: 0, error: `Remote plugin cannot target server "${server}"` }
        if (method === "GET") return path.includes("/session/") ? { ok: false, status: 404 } : { ok: true, json: [] }
        return { ok: true, json: { id: path === "/api/session" ? "ses_new" : "aut_new" } }
      } },
    }, editors)
    try {
      app.configureDirectory("/work/sample")
      if (action === "import") {
        await app.importNow(app.panel)
        assert.match(questions[0], /^Into Laptop \(the machine this chat is on\)\./)
      } else {
        app.startCreate(app.panel, undefined, undefined, { prompt: "Check soil" })
        app.chooseTargetMode(app.panel, "new")
        editors.name.SetText("Garden")
        app.panel.form.scheduleMode = "cron"
        editors.cron.SetText("0 9 * * *")
        await app.submitForm(app.panel)
      }
      assert.deepEqual(writes.slice(0, 2), [["far", "POST", "/api/session"], ["far", "POST", "/api/experimental/automation"]], app.panel.form?.error)
      assert.ok(writes.every(w => w[0] === "far"))
    } finally { app.dispose() }
  })
}

test("a copy refused everywhere says so in plain words", async () => {
  const { app } = remoteCopy("https://gone.example")
  await app.load()
  assert.equal(app.error, "This machine's automations could not be reached.")
})

function remoteForm(catalog, editing, rejectPause = false, copy) {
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
  app.startCreate(app.panel, editing, copy, { sessionId: chat.id, preferCurrent: true, prompt: "Check soil" })
  app.chooseTargetMode(app.panel, "child")
  editors.name.SetText("Garden")
  app.panel.form.scheduleMode = "cron"
  editors.cron.SetText("0 9 * * *")
  return { app, calls, chat }
}

for (const subagent of ["Reviewer", "general"]) for (const copy of [false,true]) {
  test(`saved child ${subagent} survives ${copy ? "duplicate" : "edit"}`, async () => {
    const to = {subagent,model:"demo/rose#fast"}
    const row = {...sample, id:"aut_old", key:"lab\0aut_old", server:"lab", sessionID:"ses_remote", directory:"/work/rose garden",
      action:{type:"prompt", prompt:"Check soil", to}}
    const {app,calls} = remoteForm(()=>({ok:true,json:{data:[]}}),copy ? undefined : row,false,copy ? row : undefined)
    try {
      await app.submitForm(app.panel)
      assert.deepEqual(calls.find(c=>c.method==="POST")?.body.action.to,to)
      assert.equal(calls.some(c=>c.method==="DELETE"),!copy)
    } finally { app.dispose() }
  })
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

for (const mode of ["empty", "runs", "shared", "user"]) {
  test(`child parent after import and reopen: ${mode}`, async () => {
    const task = {...sample, action:{...sample.action,to:{subagent:"Reviewer"}}}
    const parent = "ses_parent"
    const runs = mode === "empty" ? [] : ["ses_aut_test_1","ses_aut_test_2"]
    let data = {}, saved
    const messages = [], questions = [], deleted = []
    const services = {
      Servers:{List:()=>[{key:"local",isLocal:true}]},
      Store:{Value:()=>({Get:()=>data,Set:v=>{data=v}})},
      Workspace:{PickFileAsync:async()=>["demo.json"],ReadFileAsync:async()=>({
        text:JSON.stringify({format:"veyra-automations",version:1,automations:[task]})})},
      Dialog:{ConfirmAsync:async q=>{questions.push(q.body);return true}},
      Toast:{Show:m=>messages.push(m)},
      Server:{RequestAsync:async(method,path,body)=>{
        if (method === "DELETE") {
          deleted.push(path)
          if (path.endsWith("/aut_test")) saved = undefined
        }
        if (method === "POST" && path === "/api/session") return {ok:true,json:{id:parent}}
        if (method === "POST" && path.endsWith("automation")) saved = body
        if (method === "GET" && path.includes("/automation") && saved)
          return {ok:true,json:[{...saved,id:"aut_test",sessionID:parent,status:"paused",directory:"/work/sample"}]}
        if (method === "GET") return {ok:true,json:path.startsWith("/api/session?")
          ? runs.map(id=>({id})) : []}
        return {ok:true,json:{id:"aut_test"}}
      }},
    }
    const first = createScheduled(services,{})
    first.configureDirectory("/work/sample")
    await first.importNow(first.panel)
    assert.equal(saved.action.to.subagent,"Reviewer")
    const row = {...task,id:"aut_test",key:"local\0aut_test",server:"local",sessionID:parent,
      runCount:runs.length,lastOutput:runs.at(-1)}
    if (mode === "user") data = {}
    const app = createScheduled(services,{})
    app.rows = [row]
    if (mode === "shared") app.rows.push({...row,id:"aut_two",key:"local\0aut_two",lastOutput:undefined})
    assert.equal(app.ownsChat(row),mode !== "user")
    await app.deleteRow(row)
    assert.match(questions.at(-1),/parent chat/i)
    if (mode === "shared") assert.match(questions.at(-1),/shared parent chat/i)
    else if (mode !== "user") assert.match(questions.at(-1),/created on import/)
    assert.match(messages.at(-1).description,/parent chat/i)
    assert.deepEqual(deleted,["/api/experimental/automation/aut_test",...runs.map(id=>`/api/session/${id}`)])
  })
}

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

// Audit card my3zkk2k-56-iiwc7p: a seconds interval survives an edit and a duplicate; an interval the form cannot
// show is refused before any write instead of being replaced by the form's placeholder.
function intervalForm(row, copy) {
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
      return { ok: true, json: method === "POST" ? { id: "aut_new" } : [] }
    } },
  }, editors)
  app.setPanelProps(chat.id, chat.directory, true)
  app.startCreate(app.panel, row, copy, { sessionId: chat.id })
  return { app, calls, editors }
}
const timed = (every) => ({ ...sample, id: "aut_old", key: "lab\0aut_old", server: "lab", sessionID: "ses_remote", status: "paused",
  directory: "/work/rose garden", trigger: { type: "every", every }, action: { type: "prompt", prompt: "Check soil" } })

test("editing only the title of a 90-second task keeps 90 seconds", async () => {
  const { app, calls, editors } = intervalForm(timed("90 seconds"))
  try {
    assert.equal(app.panel.form.everyUnit, "seconds")
    assert.equal(editors.everyN.Text(), "90")
    editors.name.SetText("Water plants, renamed")
    await app.submitForm(app.panel)
    const writes = calls.filter(c => c.method !== "GET")
    assert.equal(writes[0]?.body.trigger.every, "90 seconds", app.panel.form?.error)
    assert.equal(writes[0].body.name, "Water plants, renamed")
  } finally { app.dispose() }
})

test("duplicating a 90-second task keeps 90 seconds", async () => {
  const { app, calls } = intervalForm(undefined, timed("90 seconds"))
  try {
    await app.submitForm(app.panel)
    const writes = calls.filter(c => c.method !== "GET")
    assert.equal(writes[0]?.body.trigger.every, "90 seconds", app.panel.form?.error)
    assert.match(writes[0].body.name, /copy$/)
  } finally { app.dispose() }
})

for (const every of ["1.5 hours", "2 weeks", "0 minutes"]) {
  test(`an interval the form cannot show (${every}) is refused before any write, then saved once chosen again`, async () => {
    const { app, calls, editors } = intervalForm(timed(every))
    try {
      editors.name.SetText("Renamed")
      await app.submitForm(app.panel)
      assert.equal(calls.filter(c => c.method !== "GET").length, 0)
      assert.match(app.panel.form.error, new RegExp(`This automation repeats every "${every.replace(".", "\\.")}", which this form cannot show`))
      app.setEveryUnit(app.panel, "minutes")
      editors.everyN.SetText("30")
      await app.submitForm(app.panel)
      const writes = calls.filter(c => c.method !== "GET")
      assert.equal(writes[0]?.body.trigger.every, "30 minutes", app.panel.form?.error)
    } finally { app.dispose() }
  })
}

for (const [stored, sent] of [["1 second", "1 seconds"], ["90 Seconds", "90 seconds"], ["090 seconds", "90 seconds"]]) {
  test(`a title-only edit of "${stored}" keeps it in seconds`, async () => {
    const { app, calls, editors } = intervalForm(timed(stored))
    try {
      assert.equal(app.panel.form.everyUnit, "seconds")
      editors.name.SetText("Renamed")
      await app.submitForm(app.panel)
      assert.equal(calls.filter(c => c.method !== "GET")[0]?.body.trigger.every, sent, app.panel.form?.error)
    } finally { app.dispose() }
  })
}

for (const every of ["1.5 hours", ""]) {
  test(`retyping 1 hour after an unsupported interval (${every || "empty"}) saves 1 hour`, async () => {
    const { app, calls, editors } = intervalForm(timed(every))
    try {
      assert.equal(app.panel.form.everyUnsupported, every || "no interval")
      // Desktop reports the form's own fill-in after seeding: the placeholder text, which is not an edit.
      app.onEditorChanged("everyN")
      assert.equal(app.panel.form.everyUnsupported, every || "no interval")
      editors.everyN.SetText("")
      app.onEditorChanged("everyN")
      editors.everyN.SetText("1")
      app.onEditorChanged("everyN")
      assert.equal(app.panel.form.everyUnsupported, undefined)
      await app.submitForm(app.panel)
      assert.equal(calls.filter(c => c.method !== "GET")[0]?.body.trigger.every, "1 hours", app.panel.form?.error)
    } finally { app.dispose() }
  })
}

test("an unsupported interval does not block switching the schedule to cron", async () => {
  const { app, calls, editors } = intervalForm(timed("2 weeks"))
  try {
    app.setScheduleMode(app.panel, "cron")
    editors.cron.SetText("0 9 * * 1")
    await app.submitForm(app.panel)
    const trigger = calls.filter(c => c.method !== "GET")[0]?.body.trigger
    assert.equal(trigger?.type, "cron", app.panel.form?.error)
    assert.equal(trigger.cron, "0 9 * * 1")
  } finally { app.dispose() }
})

test("the drawn edit form offers Seconds, shows 90 seconds, and hints at an interval it cannot show", async () => {
  for (const [every, unit, hint] of [["90 seconds", "seconds", false], ["2 weeks", "hours", true]]) {
    const row = { id: "aut_int", name: "Water plants", status: "active", runCount: 0, sessionID: "ses_sample",
      trigger: { type: "every", every }, action: { type: "prompt", prompt: "Check soil", to: { session: "ses_sample" } } }
    const host = createHost({
      root: fileURLToPath(new URL("../gui", import.meta.url)), library: "es2019",
      options: { directory: "/work/automations" },
      services: {
        Servers: { List: () => [{ key: "local", state: "ready" }] },
        Sessions: { Routed: () => ({ id: "ses_sample", server: "local", directory: "/work/sample" }), Get: () => null },
        Layout: { OpenPanel() {} },
        Menu: { OpenAsync: async () => "edit" },
        Server: { IsLocal: () => true, RequestAsync: async (method, path) =>
          ({ ok: true, json: path === "/api/experimental/automation" ? [row] : [] }) },
      },
    })
    try {
      await host.startWindow()
      await new Promise(resolve => setImmediate(resolve))
      const draw = () => host.render(host.find("AddPanel", "main"),
        { sessionId: "ses_sample", directory: "/work/sample", active: true, width: 360, height: 720 })
      fire(findByKey(draw(), "row-menu:local:aut_int"))
      await new Promise(resolve => setImmediate(resolve))
      const form = draw()
      assert.match(textOf(form), /Edit automation/)
      const select = findByKey(form, "every-unit")
      assert.deepEqual(select.props.options.map(o => o.value), ["seconds", "minutes", "hours", "days"])
      assert.equal(select.props.value, unit)
      const note = findByKey(form, "every-n-field:hint")
      if (hint) assert.match(textOf(note), /Stored as "2 weeks", which this form cannot show/)
      else assert.equal(note, undefined)
    } finally {
      host.dispose()
    }
  }
})

// Audit card my3zl0d0-58-vr1j59: a one-time automation keeps its instant when only the name changes, whatever the
// window's zone, and a relative time is never replaced by a new default. The window runs in Honolulu (UTC-10, no DST)
// so it differs from every task zone below.
async function inWindowZone(zone, work) {
  const before = process.env.TZ
  process.env.TZ = zone
  try { return await work() } finally { if (before === undefined) delete process.env.TZ; else process.env.TZ = before }
}
const onceRow = (at, tz, extra = {}) => ({ ...sample, id: "aut_once", key: "lab\\0aut_once", server: "lab", sessionID: "ses_remote",
  status: "paused", directory: "/work/rose garden", trigger: { type: "at", at, ...(tz ? { tz } : {}) },
  action: { type: "prompt", prompt: "Check soil" }, ...extra })

for (const [tz, at, shown] of [
  ["Europe/London", "2027-10-30T08:00:00Z", "2027-10-30T09:00"],
  ["Europe/London", "2027-11-01T09:00:00Z", "2027-11-01T09:00"],
  ["America/New_York", "2027-10-27T13:00:00Z", "2027-10-27T09:00"],
  ["America/New_York", "2027-11-08T14:00:00Z", "2027-11-08T09:00"],
]) {
  test(`a title-only edit of a one-time automation at ${at} in ${tz} keeps the instant`, () => inWindowZone("Pacific/Honolulu", async () => {
    const { app, calls, editors } = intervalForm(onceRow(at, tz))
    try {
      assert.equal(app.panel.form.scheduleMode, "once")
      assert.equal(editors.onceAt.Text(), shown)
      editors.name.SetText("Renamed")
      await app.submitForm(app.panel)
      const trigger = calls.filter(c => c.method !== "GET")[0]?.body.trigger
      assert.deepEqual(trigger, { type: "at", at, tz }, app.panel.form?.error)
    } finally { app.dispose() }
  }))
}

test("duplicating a one-time automation keeps its instant; a changed time is read in the task's zone", () => inWindowZone("Pacific/Honolulu", async () => {
  const copied = intervalForm(undefined, onceRow("2027-10-27T13:00:00Z", "America/New_York"))
  try {
    await copied.app.submitForm(copied.app.panel)
    assert.equal(copied.calls.filter(c => c.method !== "GET")[0]?.body.trigger.at, "2027-10-27T13:00:00Z", copied.app.panel.form?.error)
  } finally { copied.app.dispose() }
  const edited = intervalForm(onceRow("2027-10-27T13:00:00Z", "America/New_York"))
  try {
    edited.editors.onceAt.SetText("2027-10-27T10:30")
    await edited.app.submitForm(edited.app.panel)
    assert.deepEqual(edited.calls.filter(c => c.method !== "GET")[0]?.body.trigger,
      { type: "at", at: "2027-10-27T10:30", tz: "America/New_York" }, edited.app.panel.form?.error)
  } finally { edited.app.dispose() }
}))

test("a stored wall-clock time without an offset is shown and kept as it is", () => inWindowZone("Pacific/Honolulu", async () => {
  const { app, calls, editors } = intervalForm(onceRow("2027-10-27T09:00", "America/New_York"))
  try {
    assert.equal(editors.onceAt.Text(), "2027-10-27T09:00")
    editors.name.SetText("Renamed")
    await app.submitForm(app.panel)
    assert.equal(calls.filter(c => c.method !== "GET")[0]?.body.trigger.at, "2027-10-27T09:00", app.panel.form?.error)
  } finally { app.dispose() }
}))

test("a relative one-time automation uses its known due time for edit and duplicate", () => inWindowZone("Pacific/Honolulu", async () => {
  const due = Date.UTC(2027, 9, 27, 13, 0)
  for (const [row, copy] of [[onceRow("in 6 hours", "America/New_York", { nextDueAt: due })], [undefined, onceRow("in 6 hours", "America/New_York", { nextDueAt: due })]]) {
    const { app, calls, editors } = intervalForm(row, copy)
    try {
      assert.equal(editors.onceAt.Text(), "2027-10-27T09:00")
      await app.submitForm(app.panel)
      assert.equal(calls.filter(c => c.method !== "GET")[0]?.body.trigger.at, "2027-10-27T13:00:00.000Z", app.panel.form?.error)
    } finally { app.dispose() }
  }
}))

test("a relative one-time automation without a known due time is refused before any write, for edit and duplicate", async () => {
  for (const [row, copy] of [[onceRow("in 6 hours", "America/New_York")], [undefined, onceRow("in 6 hours", "America/New_York")]]) {
    const { app, calls, editors } = intervalForm(row, copy)
    try {
      editors.name.SetText("Renamed")
      await app.submitForm(app.panel)
      assert.equal(calls.filter(c => c.method !== "GET").length, 0)
      assert.match(app.panel.form.error, /This automation runs "in 6 hours" from when it was saved, and its due time is not known/)
      editors.onceAt.SetText("2027-10-27T09:00")
      await app.submitForm(app.panel)
      assert.equal(calls.filter(c => c.method !== "GET")[0]?.body.trigger.at, "2027-10-27T09:00", app.panel.form?.error)
    } finally { app.dispose() }
  }
})

// Audit card my3zlcjn-5a-5ynj7v: an event automation is never turned into a timer by Duplicate.
for (const choice of ["edit","duplicate"]) test(`child agent label on ${choice}`, async () => {
  const row = {id:"aut_child",name:"Garden",status:"active",runCount:0,sessionID:"ses_sample",
    trigger:{type:"every",every:"1 hour"},
    action:{type:"prompt",prompt:"Check soil",to:{subagent:"Reviewer",model:"demo/rose#fast"}}}
  const host = createHost({
    root:fileURLToPath(new URL("../gui",import.meta.url)), library:"es2019",
    options:{directory:"/work/automations"},
    services:{
      Servers:{List:()=>[{key:"local",state:"ready"}]},
      Sessions:{Routed:()=>({id:"ses_sample",server:"local",directory:"/work/sample"}),Get:()=>null},
      Menu:{OpenAsync:async()=>choice},
      Server:{IsLocal:()=>true,RequestAsync:async(method,path)=>({
        ok:true,json:path==="/api/experimental/automation"?[row]:[]
      })}
    }
  })
  try {
    await host.startWindow()
    await new Promise(resolve=>setImmediate(resolve))
    const draw=()=>host.render(host.find("AddPanel","main"),
      {sessionId:"ses_sample",directory:"/work/sample",active:true,width:320,height:720})
    fire(findByKey(draw(),"row-menu:local:aut_child"))
    await new Promise(resolve=>setImmediate(resolve))
    const form=draw()
    assert.equal(textOf(findByKey(form,"child-agent-value")).trim(),"Reviewer",textOf(form))
  } finally { host.dispose() }
})

test("an event automation offers neither Edit nor Duplicate, and the form refuses to open for one", async () => {
  const row = { id: "aut_event", name: "On change", status: "active", runCount: 0, sessionID: "ses_sample",
    trigger: { type: "event", server: "demo", event: "changed", args: { path: "/garden" } },
    action: { type: "prompt", prompt: "Summarise the change", to: { session: "ses_sample" } } }
  let menu
  const requests = []
  const host = createHost({
    root: fileURLToPath(new URL("../gui", import.meta.url)), library: "es2019",
    options: { directory: "/work/automations" },
    services: {
      Servers: { List: () => [{ key: "local", state: "ready" }] },
      Sessions: { Routed: () => ({ id: "ses_sample", server: "local", directory: "/work/sample" }), Get: () => null },
      Menu: { OpenAsync: async options => { menu = options; return "duplicate" } },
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
      { sessionId: "ses_sample", directory: "/work/sample", active: true, width: 360, height: 720 })
    fire(findByKey(draw(), "row-menu:local:aut_event"))
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(menu.items.map(item => item.id).filter(id => id === "edit" || id === "duplicate"), [])
    assert.doesNotMatch(textOf(draw()), /Duplicate automation|Edit automation/)
    assert.ok(requests.every(method => method === "GET"))
  } finally { host.dispose() }
  const { app, calls } = intervalForm(undefined, { ...row, key: "lab\0aut_event", server: "lab" })
  try {
    assert.equal(app.panel.form, undefined)
    assert.equal(app.panel.mode === "create", false)
    await app.submitForm(app.panel)
    assert.equal(calls.filter(c => c.method !== "GET").length, 0)
  } finally { app.dispose() }
})

test("an interval duplicate still opens the form and keeps its schedule", async () => {
  const { app, calls } = intervalForm(undefined, timed("2 hours"))
  try {
    assert.match(app.panel.form.cloneKey, /aut_old/)
    await app.submitForm(app.panel)
    assert.equal(calls.filter(c => c.method !== "GET")[0]?.body.trigger.every, "2 hours", app.panel.form?.error)
  } finally { app.dispose() }
})

test("the drawn Run at field names the task's zone, and hints when a relative time is unknown", async () => {
  for (const [trigger, hint] of [
    [{ type: "at", at: "2027-10-27T13:00:00Z", tz: "America/New_York" }, /Date and time in the time zone above/],
    [{ type: "at", at: "in 6 hours", tz: "America/New_York" }, /Stored as "in 6 hours" from when it was saved, so its due time is not known/],
  ]) {
    const row = { id: "aut_at", name: "Reminder", status: "active", runCount: 0, sessionID: "ses_sample", trigger,
      action: { type: "prompt", prompt: "Water the beds", to: { session: "ses_sample" } } }
    const host = createHost({
      root: fileURLToPath(new URL("../gui", import.meta.url)), library: "es2019",
      options: { directory: "/work/automations" },
      services: {
        Servers: { List: () => [{ key: "local", state: "ready" }] },
        Sessions: { Routed: () => ({ id: "ses_sample", server: "local", directory: "/work/sample" }), Get: () => null },
        Menu: { OpenAsync: async () => "edit" },
        Server: { IsLocal: () => true, RequestAsync: async (method, path) =>
          ({ ok: true, json: path === "/api/experimental/automation" ? [row] : [] }) },
      },
    })
    try {
      await host.startWindow()
      await new Promise(resolve => setImmediate(resolve))
      const draw = () => host.render(host.find("AddPanel", "main"),
        { sessionId: "ses_sample", directory: "/work/sample", active: true, width: 360, height: 720 })
      fire(findByKey(draw(), "row-menu:local:aut_at"))
      await new Promise(resolve => setImmediate(resolve))
      assert.match(textOf(findByKey(draw(), "run-at-field:hint")), hint)
    } finally { host.dispose() }
  }
})
