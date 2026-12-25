import test from "node:test"
import assert from "node:assert/strict"
import { createScheduled } from "../gui/lib/state.js"
import { createHost, fire, findByKey, textOf } from "./psychoscript-host.cjs"
import { fileURLToPath } from "node:url"

test("the header opens immediately; only visible rows clear unread runs, and the spinner stops", async () => {
  const jobs = new Map(), opens = []
  let resolveFirst
  const first = new Promise(resolve => { resolveFirst = resolve })
  let time = 100, running = false
  const host = createHost({
    root: fileURLToPath(new URL("../gui", import.meta.url)), library: "es2019",
    task: { delay(seconds, callback) { jobs.set(seconds, callback); return callback }, cancel() {} },
    services: {
      Layout: { OpenPanel: (...args) => opens.push(args) },
      Servers: { List: () => [{ key: "local", state: "ready" }] },
      Sessions: { Routed: () => ({ id: "ses_a", server: "local" }), Get: () => null },
      Server: { IsLocal: () => true, RequestAsync: async (_, path) => {
        if (path !== "/api/experimental/automation") return { ok: true, json: [] }
        await first
        return { ok: true, json: ["a", "b"].map(letter => ({
          name: `Garden ${letter}`, id: `aut_${letter}`, sessionID: `ses_${letter}`, status: "active",
          trigger: { type: "every", every: "1 hour" }, lastRunAt: time, runCount: time / 100,
          action: { type: "prompt", prompt: "Check soil", to: { session: `ses_${letter}` } },
          running: running && letter === "a",
        })) }
      } },
    },
  })
  const props = { sessionId: "ses_a", server: "local", directory: "/garden", active: true, width: 350, height: 700 }
  const header = () => host.render(host.find("AddSlot", "header"), props)
  const panel = () => host.render(host.find("AddPanel", "main"), props)
  const tick = () => new Promise(resolve => setImmediate(resolve))
  try {
    await host.startWindow()
    fire(header())
    assert.deepEqual(opens, [["main", { sessionId: "ses_a" }]])
    resolveFirst()
    await tick()
    assert.equal(header().props.text, "")
    time = 200
    running = true
    jobs.get(10)()
    await tick()
    assert.equal(header().props.text, "2")
    assert.match(header().props.help, /2 unread/)
    const scoped = panel()
    assert.ok(findByKey(scoped, "activity-spinner"))
    assert.match(textOf(scoped), /Garden a/)
    assert.doesNotMatch(textOf(scoped), /Garden b/)
    assert.equal(header().props.text, "1")
    fire(findByKey(scoped, "scope-switch"), "onChange", { checked: false })
    assert.match(textOf(panel()), /Garden b/)
    assert.equal(header().props.text, "")
    running = false
    jobs.get(10)()
    await tick()
    assert.ok(!findByKey(panel(), "activity-spinner"))
    assert.equal(header().props.help, "Automations")
  } finally { resolveFirst(); host.dispose() }
})

test("header names only this chat's running child, not other chats, servers or old runs", async () => {
  const rows = ["rose", "mint"].map(name => ({
    name, id: `aut_${name}`, sessionID: `ses_${name}`, runCount: 1, status: "active",
    action: { type: "prompt", prompt: "Check soil", to: { subagent: "general" } },
  }))
  const host = createHost({
    root: fileURLToPath(new URL("../gui", import.meta.url)), library: "es2019",
    services: {
      Servers: { List: () => [{ key: "lab" }] },
      Sessions: { Routed: () => ({ id: "ses_rose", server: "lab" }),
        Get: (id, server) => ({ id, server: server || "lab", busy: id.endsWith("_2") }) },
      Server: { IsLocal: () => false, RequestAsync: async (method, path) =>
        ({ ok: true, json: path === "/api/experimental/automation" ? rows : [] }) },
    },
  })
  try {
    await host.startWindow()
    await new Promise(resolve => setImmediate(resolve))
    const header = (sessionId, server = "lab") => host.render(host.find("AddSlot", "header"), { sessionId, server }).props
    assert.equal(header("ses_rose").help, "Automations · rose is running")
    assert.equal(header("ses_mint").label, "Automations · mint is running")
    assert.equal(header("ses_aut_rose_2").help, "Automations · rose is running")
    for (const props of [header("ses_aut_rose_1"), header("ses_other"), header("ses_rose", "local")]) {
      assert.equal(props.help, "Automations")
      assert.equal(props.icon, "clock")
    }
  } finally { host.dispose() }
})

function fixture(request) {
  return createScheduled({
    Servers: { List: () => [{ key: "local" }, { key: "lab" }] },
    Server: { RequestAsync: (method, path, body, { server }) => request(server, method, path) },
  }, {})
}

const list = name => ({ ok: true, json: [{ id: "aut_same", name, status: "active", action: { type: "shell" } }] })

test("reading one run does not acknowledge the same ID on another server", async () => {
  let time = 100
  const app = fixture(server => {
    const reply = list(server)
    reply.json[0].lastRunAt = time
    return reply
  })
  try {
    await app.load()
    time = 200
    await app.load()
    assert.equal(app.unread, 2)
    const lab = app.rows.find(row => row.server === "lab")
    app.markSeen([lab.key])
    assert.equal(app.unread, 1)
    await app.load()
    assert.equal(app.unread, 1)
    assert.equal(app.seenAt(lab.key), 200)
    assert.equal(app.seenAt(app.rows.find(row => row.server === "local").key), 100)
  } finally { app.dispose() }
})

test("a failed server keeps stale rows while another refreshes, then recovers", async () => {
  let generation = 0
  const app = fixture(server => {
    if (server === "lab" && generation === 1) throw Error("Disconnected")
    return list(`${server}-${generation}`)
  })
  try {
    await app.load()
    generation++
    await app.load()
    assert.equal(app.rows.length, 2)
    assert.equal(app.rows.find(row => row.server === "lab").stale, true)
    assert.deepEqual(app.rows.map(row => row.name).sort(), ["lab-0", "local-1"])
    generation++
    await app.load()
    assert.deepEqual(app.rows.map(row => row.name).sort(), ["lab-2", "local-2"])
    assert.equal(app.rows.some(row => row.stale), false)
  } finally { app.dispose() }
})

test("refresh requests during a pending server read coalesce into one follow-up", async () => {
  let release
  const pending = new Promise(resolve => { release = resolve })
  const counts = { local: 0, lab: 0 }
  const app = fixture(async server => {
    const n = ++counts[server]
    if (server === "lab" && n === 1) await pending
    return list(`${server}-${n}`)
  })
  try {
    const reads = [app.load(), app.load(), app.load()]
    assert.deepEqual(counts, { local: 1, lab: 1 })
    release()
    await Promise.all(reads)
    assert.deepEqual(counts, { local: 2, lab: 2 })
    assert.deepEqual(app.rows.map(row => row.name).sort(), ["lab-2", "local-2"])
  } finally { release(); app.dispose() }
})
