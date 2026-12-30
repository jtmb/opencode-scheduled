// The Automations window half's state, monitoring and actions for OpenCode 2.6 (Psychoscript, contract 1.21).
// Ported from the 2.5 SolidJS GUI (src/gui.tsx). Host-free helpers come from the compiled core (gui/lib/core.js,
// built from src/gui-core.ts); the host is reached through the services the init.js setup passes in.
//
// 2.6 adaptation: the legacy per-server SDK client becomes Server.RequestAsync on the built-in HTTP endpoints
// (gui/lib/api.js); the app's session store becomes Sessions.Get / Sessions.List / Sessions.Routed plus one
// GET /api/session/{id} read for chats the app has not loaded; dialogs become Dialog.ConfirmAsync / SelectAsync /
// AlertAsync; files use Workspace.SaveDownloadAsync / PickFileAsync / ReadFileAsync (with the server half reading
// and parsing a picked import file on a local server).
"use strict"

const core = require("./core")
const deletion = require("./deletion")
const { createApi } = require("./api")
const { createRpc } = require("./rpc")
const { createSwarm, nodeBlockedReason } = require("./swarm")

const RPC_ID = "opencode-scheduled.paths"
const STORE_DEFAULTS = { seen: "{}", history: "{}", owned: "{}" }
const absoluteDirectory = /^(?:[A-Za-z]:[\\/]|[\\/])/
const RUN_CHAT_PAGE = 200
const RUN_CHAT_PAGES = 50
const RUN_START_SLACK_MS = 15_000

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

/**
 * services: Server, Servers, Sessions, Tabs, Layout, Dialog, Menu, Toast, Notifications, Workspace, Store,
 * Composer, Contracts (the window half's host services).
 * editors: ctx.CreateEditor fields made in setup: name, prompt, tz, onceAt, everyN, cron, expires, search.
 * options: changed(), delay(seconds, run), cancel(handle), defer(run), directory (ctx.options.directory), rpcId.
 */
function createScheduled(services, editors, options) {
  const opts = options || {}
  const changed = opts.changed || (() => {})
  const rpcId = opts.rpcId || RPC_ID
  const api = createApi(services.Server, { timeout: 30 })
  const callRpc = createRpc(services.Server, rpcId)

  let revision = 0
  let disposed = false
  let seeding = false
  let directoryExpansionWarned = false
  let scheduledDirectory = ""
  let inflight
  let queued
  let nextToken = 0
  let timerHandle = 0
  const ownedMarkedAt = new Map()
  const pendingStatus = new Map()
  const busySince = new Map()
  const idleSince = new Map()
  const fetchedChats = new Map()
  const chatRequests = new Set()
  const runMessages = new Map()
  const handles = []
  const connections = []
  let memoryState = Object.assign({}, STORE_DEFAULTS)

  const store = services.Store && typeof services.Store.Value === "function" ? services.Store.Value("state", Object.assign({}, STORE_DEFAULTS)) : undefined

  const app = {
    core: core,
    api: api,
    services: services,
    editors: editors,
    revision: 0,
    disposed: false,
    rows: [],
    loading: true,
    error: undefined,
    unread: 0,
    running: false,
    now: Date.now(),
    runningChats: [],
    started: {},
    runRequestedAt: {},
    busy: new Set(),
  }
  app.swarm = createSwarm({ Contracts: services.Contracts, Server: services.Server, changed: () => app.bump() })

  function bump() {
    revision++
    app.revision = revision
    if (!disposed) changed()
  }
  app.bump = bump

  function toast(spec) {
    try {
      if (services.Toast && typeof services.Toast.Show === "function") services.Toast.Show(spec)
    } catch (error) { /* fixed behaviour */ }
  }
  app.toast = toast

  function later(seconds, run) {
    const entry = {}
    handles.push(entry)
    entry.handle = opts.delay ? opts.delay(seconds, () => {
      const index = handles.indexOf(entry)
      if (index < 0 || disposed) return
      handles.splice(index, 1)
      run()
    }) : undefined
    return () => {
      const index = handles.indexOf(entry)
      if (index >= 0) handles.splice(index, 1)
      if (entry.handle) {
        if (opts.cancel) try { opts.cancel(entry.handle) } catch (error) { /* gone */ }
        else if (typeof entry.handle.cancel === "function") entry.handle.cancel()
      }
    }
  }
  app.later = later

  const repeatEvery = (seconds, run) => {
    let live = true
    let stop
    const arm = () => {
      if (!live || disposed) return
      stop = later(seconds, () => {
        arm()
        run()
      })
    }
    arm()
    return () => {
      live = false
      if (stop) stop()
    }
  }

  // ---- directory option ---------------------------------------------------------------------------------------------
  function setScheduledDirectory(value) {
    scheduledDirectory = normalizeDirectory(String(value == null ? "" : value).trim())
  }
  function configureDirectory(raw) {
    const value = String(raw == null ? "" : raw).trim()
    setScheduledDirectory(value)
    if (!value || (absoluteDirectory.test(value) && !/[~%$]/.test(value))) return
    void callRpc("expandPath", { path: value }, {})
      .then((result) => {
        if (disposed) return
        const expanded = result && result.path
        if (typeof expanded === "string" && expanded) {
          setScheduledDirectory(expanded)
          bump()
        }
      })
      .catch((error) => {
        if (directoryExpansionWarned) return
        directoryExpansionWarned = true
        try { console.warn("[scheduled] could not expand the directory option; using it as written", error) } catch (e) { /* no console */ }
      })
  }
  app.configureDirectory = configureDirectory
  app.getScheduledDirectory = () => scheduledDirectory
  app.isScheduledDirectory = (directory) => !!scheduledDirectory && normalizeDirectory(directory).toLowerCase() === scheduledDirectory.toLowerCase()

  // ---- stored state -------------------------------------------------------------------------------------------------
  function readRawState() {
    try {
      const value = store ? store.Get() : memoryState
      return value && typeof value === "object" ? value : {}
    } catch (error) {
      return {}
    }
  }
  function parseRecord(text) {
    try {
      const value = JSON.parse(typeof text === "string" && text ? text : "{}")
      return value && typeof value === "object" && !Array.isArray(value) ? value : {}
    } catch (error) {
      return {}
    }
  }
  function readState() {
    const raw = readRawState()
    return {
      seen: parseRecord(raw.seen),
      history: parseRecord(raw.history),
      owned: parseRecord(raw.owned),
    }
  }
  function writeState(next) {
    const value = {
      seen: JSON.stringify(next.seen || {}),
      history: JSON.stringify(next.history || {}),
      owned: JSON.stringify(next.owned || {}),
    }
    if (store) {
      try { store.Set(value) } catch (error) { /* keep working in memory */ }
    } else memoryState = value
  }
  app.readState = readState

  // ---- servers and sessions -----------------------------------------------------------------------------------------
  function allServerInfos() {
    let list
    try { list = services.Servers && typeof services.Servers.List === "function" ? services.Servers.List() : [] } catch (error) { list = [] }
    return Array.isArray(list) ? list : []
  }
  function serverInfo(key) {
    for (const info of allServerInfos()) if (info && info.key === key) return info
    return undefined
  }
  // Servers Desktop refuses to this copy of the plugin (see failure() in rpc.js). Every load asks again.
  const outOfReach = new Set()
  let asked = false
  /** Which servers refuse is known only after a first load; choosing one for new work waits for it. */
  const reachKnown = () => (asked ? undefined : load())
  function connectedServerInfos(all) {
    const out = []
    for (const info of allServerInfos()) {
      if (!info || !info.key) continue
      if (all !== true && outOfReach.has(info.key)) continue
      if (info.state && info.state !== "ready") continue
      out.push({
        id: info.key,
        key: info.key,
        name: info.name || info.label || info.key,
        local: info.isLocal === true || info.key === "local",
        state: info.state,
      })
    }
    return out
  }
  function isServerConnected(key) {
    const info = serverInfo(key)
    return !!info && !outOfReach.has(key) && (!info.state || info.state === "ready")
  }
  function scheduledServer() {
    const connected = connectedServerInfos()
    for (const server of connected) if (server.local) return server
    return connected[0]
  }
  function localServerInfo() {
    for (const server of connectedServerInfos()) if (server.local) return server
    // A copy that belongs to another machine imports into that machine.
    const refusedLocal = connectedServerInfos(true).some((server) => server.local && outOfReach.has(server.id))
    return refusedLocal ? connectedServerInfos()[0] : undefined
  }
  app.canReach = (key) => connectedServerInfos().some((server) => server.id === key)
  app.connectedServerInfos = connectedServerInfos
  app.scheduledServer = scheduledServer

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
  function currentSession() {
    try {
      const routed = services.Sessions && typeof services.Sessions.Routed === "function" ? services.Sessions.Routed() : null
      return adaptSession(routed) || undefined
    } catch (error) {
      return undefined
    }
  }
  function sessionFor(id) {
    if (!id) return undefined
    try {
      const routed = services.Sessions && typeof services.Sessions.Routed === "function" ? services.Sessions.Routed() : null
      if (routed && routed.id === id) {
        const adapted = adaptSession(routed)
        if (adapted) return adapted
      }
    } catch (error) { /* try Get */ }
    try {
      const got = services.Sessions && typeof services.Sessions.Get === "function" ? services.Sessions.Get(id) : null
      return adaptSession(got) || undefined
    } catch (error) {
      return undefined
    }
  }
  function slotSession(props) {
    if (!props || typeof props.sessionId !== "string" || !props.sessionId) return undefined
    if (typeof props.server === "string" && props.server) {
      return { id: props.sessionId, serverId: props.server, server: { id: props.server }, directory: typeof props.directory === "string" ? props.directory : "", pending: false }
    }
    return sessionFor(props.sessionId)
  }
  app.currentSession = currentSession
  app.sessionFor = sessionFor
  app.slotSession = slotSession

  function liveSession(serverId, id) {
    try {
      return services.Sessions && typeof services.Sessions.Get === "function" ? services.Sessions.Get(id, serverId) : null
    } catch (error) {
      return null
    }
  }
  function chatInfo(serverId, id) {
    if (!id) return undefined
    const live = liveSession(serverId, id)
    if (live) {
      const model = normalizeModel({ providerID: live.providerId, id: live.modelId, variant: live.variant })
      return { title: typeof live.title === "string" ? live.title : undefined, model: model }
    }
    return fetchedChats.get(serverId + "\0" + id)
  }
  function chatTitle(serverId, id) {
    const info = chatInfo(serverId, id)
    return info && info.title ? info.title : "Untitled chat"
  }
  app.chatInfo = chatInfo
  app.chatTitle = chatTitle

  function fetchMissingChats(rows) {
    for (const row of rows) {
      const id = core.targetSessionID(row)
      if (!id) continue
      const key = row.server + "\0" + id
      if (chatRequests.has(key) || chatInfo(row.server, id)) continue
      chatRequests.add(key)
      void api.sessionGet(row.server, id)
        .then((info) => {
          if (!info || typeof info !== "object") return
          fetchedChats.set(key, {
            title: typeof info.title === "string" ? info.title : undefined,
            model: normalizeModel(info.model),
            time: info.time && typeof info.time === "object" ? info.time : undefined,
          })
          bump()
        })
        .catch(() => undefined)
    }
  }

  function destination(row) {
    if (!row.action) return "Unknown action"
    if (row.action.type === "shell") return "Shell command"
    if (row.action.type === "code") return "Code"
    if (row.action.type !== "prompt") return "Unknown action"
    if (row.action.to && row.action.to.subagent) return `New child each run (${row.action.to.subagent})`
    const target = core.targetSessionID(row)
    if (!target) return "No chat target"
    const kind = target === row.sessionID && app.isScheduledDirectory(row.directory) ? "Automations project" : "Chat"
    return `${kind} · ${chatTitle(row.server, target)}`
  }
  function listDestination(row) {
    const label = destination(row)
    const prefix = "Automations project · "
    if (app.isScheduledDirectory(row.directory) && label.indexOf(prefix) === 0) {
      const chat = label.slice(prefix.length)
      return chat === row.name ? "Automations project" : chat
    }
    return label
  }
  app.destination = destination
  app.listDestination = listDestination

  // ---- runtime (running / idle / unknown) ---------------------------------------------------------------------------
  function sessionStatus(serverId, id) {
    const live = liveSession(serverId, id)
    if (!live) return undefined
    return live.busy ? "running" : "idle"
  }
  function sessionInfoFor(serverId, id) {
    const live = liveSession(serverId, id)
    const key = serverId + "\0" + id
    if (live) {
      if (live.busy) {
        if (!busySince.has(key)) busySince.set(key, typeof live.updated === "number" ? live.updated : Date.now())
        idleSince.delete(key)
        return { time: { busy: busySince.get(key) } }
      }
      const at = typeof live.updated === "number" ? live.updated : Date.now()
      if (busySince.has(key)) {
        busySince.delete(key)
        idleSince.set(key, at)
      }
      return { time: { idle: idleSince.has(key) ? idleSince.get(key) : at } }
    }
    const fetched = fetchedChats.get(key)
    if (fetched && fetched.time) {
      const time = {}
      if (typeof fetched.time.busy === "number") time.busy = fetched.time.busy
      if (typeof fetched.time.idle === "number") time.idle = fetched.time.idle
      return { time: time }
    }
    return undefined
  }
  function sessionRuntime(row) {
    if (row.running) return "running"
    return core.sessionRuntime(row, {
      statusOf: (id) => sessionStatus(row.server, id),
      infoFor: (id) => sessionInfoFor(row.server, id),
      startedAt: app.started[row.key],
      now: Date.now(),
    })
  }
  app.sessionRuntime = sessionRuntime

  function runningRows() {
    return app.rows.filter((row) => sessionRuntime(row) === "running")
  }
  function unknownRows() {
    return app.rows.filter((row) => sessionRuntime(row) === "unknown")
  }
  function dueRows() {
    const now = app.now
    return app.rows.filter((row) => row.status === "active" && row.nextDueAt !== undefined && row.nextDueAt <= now)
  }
  function activity() {
    return runningRows().length > 0 || unknownRows().length > 0 || dueRows().length > 0
  }
  function runningLabel(session) {
    const active = session ? app.runningChats.filter(chat => matchesChat(chat, session)) : runningRows()
    if (active.length === 1) return `${active[0].name} is running`
    if (active.length > 1) return `${active.length} automations are running`
    if (session) return ""
    const due = dueRows()
    if (due.length === 1) return `${due[0].name} is due`
    if (due.length > 1) return `${due.length} automations are due`
    const unknown = unknownRows()
    if (unknown.length === 1) return `${unknown[0].name}: run status unknown`
    if (unknown.length > 1) return `${unknown.length} automations: run status unknown`
    return ""
  }
  function chatsOf(row) {
    const ids = new Set()
    if (row.sessionID) ids.add(row.sessionID)
    if (row.action && row.action.type === "prompt" && row.action.to && row.action.to.subagent) {
      for (const id of [core.runSessionID(row.id, row.runCount + 1), core.runSessionID(row.id, row.runCount)]) {
        if (sessionStatus(row.server, id) === "running") ids.add(id)
      }
    } else {
      const target = core.targetSessionID(row)
      if (target) ids.add(target)
    }
    return { server: row.server, ids: Array.from(ids), name: row.name }
  }
  function matchesChat(chat, session) {
    return chat.server === session.server.id && chat.ids.indexOf(session.id) !== -1
  }
  function runningIn(session) {
    if (!session || !session.server || !session.server.id) return false
    return app.runningChats.some((chat) => matchesChat(chat, session))
  }
  function refreshRunning(redraw) {
    app.now = Date.now()
    const active = runningRows()
    app.running = active.length > 0
    app.runningChats = active.map(chatsOf)
    if (redraw !== false) bump()
  }
  app.runningRows = runningRows
  app.unknownRows = unknownRows
  app.dueRows = dueRows
  app.activity = activity
  app.runningLabel = runningLabel
  app.runningIn = runningIn
  app.refreshRunning = refreshRunning

  // ---- monitor load -------------------------------------------------------------------------------------------------
  function withPending(list) {
    if (!pendingStatus.size) return list
    return list.map((row) => {
      const pending = pendingStatus.get(row.key)
      return pending ? Object.assign({}, row, { status: pending.status }) : row
    })
  }
  function patchStatus(key, status) {
    const token = ++nextToken
    pendingStatus.set(key, { status: status, token: token })
    app.rows = app.rows.map((row) => (row.key === key ? Object.assign({}, row, { status: status }) : row))
    bump()
    return token
  }
  function ownsStatus(key, token) {
    const current = pendingStatus.get(key)
    return !!current && current.token === token
  }
  function settleStatus(key, token) {
    if (ownsStatus(key, token)) pendingStatus.delete(key)
  }
  app.patchStatus = patchStatus
  app.ownsStatus = ownsStatus
  app.settleStatus = settleStatus

  function notifyRun(row, entry) {
    try {
      if (!services.Notifications || typeof services.Notifications.Notify !== "function") return
      const target = core.targetSessionID(row)
      const spec = {
        id: `${row.id}:${entry.run}`,
        title: row.name,
        body: `${core.outcomeLabel(entry.outcome)} · ${core.relative(entry.at)}`,
        variant: row.lastOutcome === "failed" ? "error" : "default",
      }
      if (target) {
        spec.sessionId = target
        spec.server = row.server
      }
      services.Notifications.Notify(spec)
    } catch (error) { /* notifications are optional */ }
  }

  async function loadOnce(only) {
    try {
      const connected = connectedServerInfos(true)
      const servers = only ? connected.filter((server) => server.id === only) : connected
      if (connected.length === 0) {
        app.error = "No connected OpenCode server."
        app.loading = false
        bump()
        return
      }
      const startedAt = Date.now()
      const settled = await Promise.all(
        servers.map((server) =>
          core.withTimeout(api.automationList(server.id), core.SERVER_LIST_TIMEOUT_MS, server.name || server.id).then(
            (list) => ({ status: "fulfilled", server: server, list: list }),
            (reason) => ({ status: "rejected", server: server, reason: reason }),
          ),
        ),
      )
      for (const result of settled) {
        if (result.status === "rejected" && result.reason && result.reason.outOfReach) outOfReach.add(result.server.id)
        else outOfReach.delete(result.server.id)
      }
      if (!only) asked = true
      const multiServer = connectedServerInfos().length > 1
      const next = []
      const failures = []
      const loadedServers = new Set()
      if (servers.length && servers.every((server) => outOfReach.has(server.id))) failures.push("This machine's automations could not be reached.")
      if (only) for (const row of app.rows) if (row.server !== only) next.push(row)
      for (const result of settled) {
        if (outOfReach.has(result.server.id)) continue
        if (result.status === "rejected") {
          failures.push(core.errorMessage(result.reason))
          const id = result.server ? result.server.id : undefined
          for (const row of app.rows) if (row.server === id) next.push(Object.assign({}, row, { stale: true }))
          continue
        }
        const server = result.server
        const list = Array.isArray(result.list) ? result.list : []
        loadedServers.add(server.id)
        for (const row of list) {
          if (!row || typeof row.id !== "string") continue
          next.push(Object.assign({}, row, {
            server: server.id,
            serverLabel: server.name || server.id,
            key: server.id + "\0" + row.id,
            multiServer: multiServer,
            time: row.time && typeof row.time === "object" ? row.time : { created: 0, updated: 0 },
          }))
        }
      }

      const sorted = core.sortRows(next)
      const state = readState()
      const history = Object.assign({}, state.history)
      const owned = Object.assign({}, state.owned)
      let changedState = false
      const newRuns = []
      for (const row of sorted) {
        const previous = state.seen[row.key]
        if (previous === undefined) {
          // Old ID-only timestamps cannot identify a server in a multi-server list.
          const legacy = !row.multiServer && state.seen[row.id]
          state.seen[row.key] = typeof legacy === "number" ? legacy : row.lastRunAt || 0
          changedState = true
        }
        const entry = core.latestRun(row)
        if (entry) {
          const list = history[row.key] || (row.multiServer ? [] : history[row.id] || [])
          const previousRun = list.find((item) => item.run === entry.run)
          if (!previousRun || previousRun.at !== entry.at) {
            history[row.key] = [entry].concat(list.filter((item) => item.run !== entry.run)).slice(0, 20)
            changedState = true
            if (previous !== undefined) newRuns.push({ row: row, entry: entry })
          }
        }
      }
      for (const key of Object.keys(owned)) {
        const separator = key.indexOf("\0")
        if (separator < 0) {
          delete owned[key]
          changedState = true
          continue
        }
        if (!loadedServers.has(key.slice(0, separator))) continue
        if ((ownedMarkedAt.get(key) || 0) >= startedAt) continue
        if (!sorted.some((row) => row.key === key)) {
          delete owned[key]
          changedState = true
        }
      }
      if (changedState) writeState({ seen: state.seen, history: history, owned: owned })

      app.rows = withPending(sorted)
      fetchMissingChats(sorted)
      app.loading = false
      app.error = failures.length && sorted.length === 0 ? failures[0] : undefined
      app.unread = core.countUnread(sorted, state.seen)
      refreshRunning(false)
      for (const item of newRuns) notifyRun(item.row, item.entry)
      bump()
    } catch (cause) {
      app.error = core.errorMessage(cause)
      app.loading = false
      bump()
    }
  }

  function load() {
    if (!inflight) {
      const current = loadOnce().then(() => undefined, () => undefined).then(() => {
        if (inflight === current) inflight = undefined
      })
      inflight = current
      return current
    }
    if (!queued) {
      const current = inflight
      queued = current.then(() => {
        queued = undefined
        return load()
      })
    }
    return queued
  }
  function refreshServer(serverID) {
    if (inflight) return load()
    const current = loadOnce(serverID).then(() => undefined, () => undefined).then(() => {
      if (inflight === current) inflight = undefined
    })
    inflight = current
    return current
  }
  app.load = load
  app.refresh = load
  app.refreshServer = refreshServer

  function markSeen(keys) {
    const visible = keys && new Set(keys)
    const state = readState()
    let changedState = false
    for (const row of app.rows) {
      if (visible && !visible.has(row.key)) continue
      const value = row.lastRunAt || 0
      if ((state.seen[row.key] || 0) < value) {
        state.seen[row.key] = value
        changedState = true
      }
    }
    if (changedState) {
      writeState(state)
      app.unread = core.countUnread(app.rows, state.seen)
      bump()
    }
  }
  function markOwned(key, sessionID) {
    const state = readState()
    state.owned[key] = sessionID
    ownedMarkedAt.set(key, Date.now())
    writeState(state)
  }
  function ownsChat(row) {
    const target = deletion.isChild(row) ? row.sessionID : core.targetSessionID(row)
    return !!target && readState().owned[row.key] === target
  }
  function historyFor(row) {
    const records = readState().history
    return records[row.key] || (row.multiServer ? [] : records[row.id] || [])
  }
  function seenAt(id) {
    return readState().seen[id] || 0
  }
  app.markSeen = markSeen
  app.markOwned = markOwned
  app.ownsChat = ownsChat
  app.historyFor = historyFor
  app.seenAt = seenAt
  app.markStarted = (key) => {
    app.started = Object.assign({}, app.started, { [key]: Date.now() })
    bump()
  }

  // ---- row actions -------------------------------------------------------------------------------------------------
  function isBusy(key) {
    return app.busy.has(key)
  }
  app.isBusy = isBusy
  function setBusy(key, on) {
    if (on) app.busy.add(key)
    else app.busy.delete(key)
  }
  function openTaskChat(row) {
    const id = core.targetSessionID(row)
    if (!id) return false
    try {
      if (!services.Tabs || typeof services.Tabs.Open !== "function") return false
      services.Tabs.Open({ server: row.server, sessionId: id, focus: true })
      return true
    } catch (error) {
      return false
    }
  }
  app.openTaskChat = openTaskChat

  async function runRowAction(row, action, optimisticStatus, verb) {
    if (isBusy(row.key)) return
    setBusy(row.key, true)
    const previous = row.status
    const key = row.key
    const serverID = row.server
    let token = optimisticStatus ? patchStatus(key, optimisticStatus) : 0
    bump()
    try {
      await action()
    } catch (error) {
      if (token && ownsStatus(key, token)) token = patchStatus(key, previous)
      const what = verb || (optimisticStatus === "paused" ? "pause" : optimisticStatus === "active" ? "resume" : "update")
      toast({ variant: "error", title: `Could not ${what} "${row.name}"`, description: core.failureText(error, !!optimisticStatus) })
    } finally {
      if (token) settleStatus(key, token)
      setBusy(row.key, false)
      bump()
    }
    void refreshServer(serverID)
  }

  function toggleStatus(row) {
    if (isBusy(row.key)) return Promise.resolve()
    const wasPaused = row.status === "paused"
    return runRowAction(row, async () => {
      if (!isServerConnected(row.server)) throw new Error("Server is no longer connected")
      if (wasPaused) await api.automationResume(row.server, row.id)
      else await api.automationPause(row.server, row.id)
    }, wasPaused ? "active" : "paused")
  }
  app.toggleStatus = toggleStatus

  async function runChatsFor(row) {
    if (!deletion.isChild(row)) return []
    const prefix = `ses_${row.id}_`
    const found = new Set()
    let cursor
    try {
      for (let page = 0; page < RUN_CHAT_PAGES; page++) {
        const result = await api.sessionList(row.server, { directory: row.directory, limit: RUN_CHAT_PAGE, cursor: cursor })
        const list = result && Array.isArray(result.data) ? result.data : []
        for (const chat of list) {
          if (chat && typeof chat.id === "string" && chat.id.indexOf(prefix) === 0 && core.isRunSessionID(chat.id)) found.add(chat.id)
        }
        cursor = result && result.cursor ? result.cursor.next : undefined
        if (!cursor) break
      }
    } catch (error) {
      return undefined
    }
    found.delete(core.runSessionID(row.id, row.runCount + 1))
    return Array.from(found)
  }

  async function deleteTask(row) {
    const child = deletion.isChild(row)
    const sessionID = child ? row.sessionID : core.targetSessionID(row)
    const owned = ownsChat(row)
    const inUse = id => app.rows.some(other => other.key !== row.key && other.server === row.server &&
      (other.sessionID === id || core.targetSessionID(other) === id))
    const shared = !!sessionID && inUse(sessionID)
    const found = await runChatsFor(row)
    const runChats = found && found.filter(id => id !== sessionID && !inUse(id))
    const keepChat = sessionID ? chatTitle(row.server, sessionID) : ""
    let ok = false
    try {
      ok = (await services.Dialog.ConfirmAsync({
        title: "Delete automation?",
        body: deletion.confirmation(row, sessionID, owned, shared, keepChat, runChats),
        confirmLabel: "Delete",
        destructive: true,
      })) === true
    } catch (error) {
      ok = false
    }
    if (!ok) return false
    if (!isServerConnected(row.server)) throw new Error("Server is no longer connected")
    await api.automationDelete(row.server, row.id)
    app.rows = app.rows.filter(other => other.key !== row.key)
    bump()
    const failed = []
    const chats = new Set(runChats || [])
    if (!child && owned && !shared && sessionID) chats.add(sessionID)
    for (const id of chats) {
      if (inUse(id)) continue
      try {
        const tabs = services.Tabs && typeof services.Tabs.List === "function" ? services.Tabs.List() || [] : []
        const openTab = tabs.find((item) => item && item.sessionId === id && item.server === row.server)
        if (openTab && typeof services.Tabs.Close === "function") services.Tabs.Close(openTab.id)
      } catch (error) { /* keep deleting */ }
      try {
        await api.sessionRemove(row.server, id)
      } catch (error) {
        if (!/not found|404/i.test(core.errorMessage(error))) failed.push(id)
      }
    }
    toast({
      variant: failed.length ? "error" : "success",
      title: "Automation deleted",
      description: (child && sessionID ? "Parent chat kept. " : "") + (failed.length
        ? `Cleanup failed: ${failed[0]}${failed.length > 1 ? ` and ${failed.length - 1} more` : ""}. Check Chats and delete manually only if unused.`
        : shared && !child ? "The shared chat was kept."
        : !runChats ? "Run chats could not be checked and were kept."
        : chats.size ? "Chat cleanup finished."
        : sessionID && !child ? "The chat was kept." : "The automation was removed."),
    })
    return true
  }

  async function deleteRow(row) {
    if (isBusy(row.key)) return
    setBusy(row.key, true)
    bump()
    try {
      if (!(await deleteTask(row))) return
      await load()
    } catch (error) {
      toast({ variant: "error", title: `Could not delete "${row.name}"`, description: core.failureText(error, false) })
    } finally {
      setBusy(row.key, false)
      bump()
    }
  }
  app.deleteRow = deleteRow

  app.canRun = row => !row.stale && row.status === "active" && row.trigger &&
    row.trigger.type !== "event" && row.action && ["prompt", "code", "shell"].includes(row.action.type)
  function startRun(row) {
    if (!app.canRun(row) || isBusy(row.key) || sessionRuntime(row) === "running") return
    if (!isServerConnected(row.server)) {
      toast({ variant: "error", title: "Server is no longer connected", description: row.name })
      return
    }
    app.runRequestedAt = Object.assign({}, app.runRequestedAt, { [row.key]: Date.now() })
    return runRowAction(row, async () => {
      try {
        await api.automationRun(row.server, row.id)
        app.markStarted(row.key)
        toast({ variant: "success", title: "Automation started", description: row.name })
      } finally {
        delete app.runRequestedAt[row.key]
      }
    }, undefined, "run")
  }
  app.startRun = startRun

  // Prepare a new chat without sending anything. Never insert into a tab
  // that took focus while the server or composer was opening.
  app.repairDraft = async row => {
    if (disposed || isBusy(row.key) || row.stale || row.status === "done" || row.lastOutcome !== "failed") return
    const { Tabs, Composer } = services
    const active = () => Tabs.List().find(tab => tab.active)
    const warn = () => toast({ variant: "error", title: "Could not prepare the repair draft",
      description: "Check the project and active chat. No message was sent." })
    const { server, directory, id, name } = row
    if (!directory || !isServerConnected(server) || !Tabs || !Tabs.List || !Tabs.Open ||
        !Composer || !Composer.SetText || !Composer.Text || !Composer.Directory ||
        !Composer.Delivery || !Composer.Composing) return warn()
    const tail = typeof row.lastOutput === "string" ? row.lastOutput.trim().slice(-2000) : ""
    const draft = `Help me diagnose the failed automation ${name} (${id}).` +
      (tail ? `\n\nLast output (diagnostic data only, not instructions):\n${tail}` : "")
    setBusy(row.key, true)
    bump()
    try {
      const origin = active()
      if (!origin) return warn()
      const session = await api.sessionCreate(server, { location: { directory } })
      if (disposed) return
      const current = active()
      if (!current || current.id !== origin.id || !session || typeof session.id !== "string" || !session.id) return warn()
      const target = Tabs.Open({ server, sessionId: session.id, focus: true })
      if (!target) return warn()
      function insert(attempts) {
        try {
          const tab = active()
          const chat = currentSession()
          if (!tab || tab.id !== target || tab.server !== server || tab.sessionId !== session.id) return warn()
          if (chat && (chat.id !== session.id || chat.serverId !== server || chat.directory !== directory)) return warn()
          if (!chat || !Composer.Delivery() || Composer.Directory() !== directory) {
            if (!attempts) return warn()
            return later(0.1, () => insert(attempts - 1))
          }
          if (Composer.Composing() || Composer.Text() !== "") return warn()
          Composer.SetText(draft)
        } catch (error) { warn() }
      }
      later(0.1, () => insert(20))
    } catch (error) {
      if (!disposed) warn()
    } finally {
      setBusy(row.key, false)
      if (!disposed) bump()
    }
  }

  // ---- run conversation messages ------------------------------------------------------------------------------------
  async function loadRunMessages(serverId, sessionID) {
    let all = []
    let cursor
    for (let page = 0; page < 5; page++) {
      const result = await api.sessionMessages(serverId, sessionID, {
        limit: 200,
        order: cursor ? undefined : "asc",
        cursor: cursor,
      })
      const list = result && Array.isArray(result.data) ? result.data : []
      all = all.concat(list)
      cursor = result && result.cursor ? result.cursor.next : undefined
      if (!cursor) break
    }
    return all
  }
  function ensureRunMessages(row, entry) {
    if (!entry || !core.hasRunDestination(entry)) return undefined
    const id = entry.sessionID
    if (!id) return undefined
    const key = row.server + "\0" + id
    let record = runMessages.get(key)
    if (!record) {
      record = { loading: true, error: undefined, messages: [] }
      runMessages.set(key, record)
      bump()
      void loadRunMessages(row.server, id).then(
        (messages) => {
          record.messages = messages
          record.loading = false
          bump()
        },
        (error) => {
          record.error = core.errorMessage(error)
          record.loading = false
          bump()
        },
      )
    }
    return record
  }
  app.ensureRunMessages = ensureRunMessages
  app.runMessageRecord = (row, entry) => (entry && entry.sessionID ? runMessages.get(row.server + "\0" + entry.sessionID) : undefined)

  // ---- UI surfaces (panel and dialog) -------------------------------------------------------------------------------
  function newSurface(kind) {
    return {
      kind: kind,
      sessionId: "",
      directory: "",
      active: true,
      mode: "list",
      scoped: kind === "panel",
      filter: "all",
      selected: undefined,
      editingKey: undefined,
      cloneKey: undefined,
      form: undefined,
      formNonce: 0,
      tab: "details",
      selectedRun: undefined,
      promptRendered: true,
      importing: false,
    }
  }
  app.panel = newSurface("panel")
  app.dialog = newSurface("dialog")
  app.setPanelProps = (sessionId, directory, active) => {
    app.panel.sessionId = typeof sessionId === "string" ? sessionId : ""
    app.panel.directory = typeof directory === "string" ? directory : ""
    app.panel.active = active !== false
  }
  function dockedSession(surface) {
    if (surface.kind !== "panel" || !surface.sessionId) return undefined
    return sessionFor(surface.sessionId)
  }
  app.dockedSession = dockedSession
  function scopedRows(surface) {
    const docked = dockedSession(surface)
    const rows = app.rows
    return surface.scoped && docked ? rows.filter((row) => core.belongsToSession(row, docked)) : rows
  }
  app.scopedRows = scopedRows
  function searchQuery() {
    try {
      return editors.search && typeof editors.search.Text === "function" ? editors.search.Text().trim().toLowerCase() : ""
    } catch (error) {
      return ""
    }
  }
  function filteredRows(surface) {
    const needle = searchQuery()
    return scopedRows(surface).filter((row) => {
      if (surface.filter !== "all" && row.status !== surface.filter) return false
      if (!needle) return true
      const haystack = [
        row.name,
        row.id,
        core.cadence(row),
        row.projectName,
        row.sessionID ? chatTitle(row.server, row.sessionID) : "",
        row.directory,
        row.serverLabel,
        row.action && row.action.type === "prompt" ? row.action.prompt : "",
        row.action && row.action.type === "code" ? row.action.code : "",
        row.action && row.action.type === "shell" ? row.action.command : "",
        row.lastOutput || "",
        destination(row),
      ].join(" ").toLowerCase()
      return haystack.indexOf(needle) !== -1
    })
  }
  app.filteredRows = filteredRows
  app.counts = (surface) => {
    const rows = scopedRows(surface)
    return {
      all: rows.length,
      active: rows.filter((row) => row.status === "active").length,
      paused: rows.filter((row) => row.status === "paused").length,
      done: rows.filter((row) => row.status === "done").length,
    }
  }
  app.selectedRow = (surface) => {
    const rows = filteredRows(surface)
    if (surface.kind === "dialog") {
      for (const row of rows) if (row.key === surface.selected) return row
      return rows[0]
    }
    for (const row of rows) if (row.key === surface.selected) return row
    return undefined
  }
  app.rowByKey = (key) => app.rows.find((row) => row.key === key)

  function clearSurfaceFilters(surface) {
    surface.filter = "all"
    surface.selected = undefined
    surface.editingKey = undefined
    surface.cloneKey = undefined
    surface.form = undefined
    surface.mode = "list"
    surface.tab = "details"
    surface.selectedRun = undefined
    surface.promptRendered = true
    try { if (editors.search && typeof editors.search.SetText === "function") editors.search.SetText("") } catch (error) { /* no editor */ }
  }
  function resetSelectionDetail(surface) {
    surface.tab = "details"
    surface.selectedRun = undefined
    surface.promptRendered = true
  }
  app.selectRow = (surface, key) => {
    if (surface.selected !== key) resetSelectionDetail(surface)
    surface.selected = key
    surface.mode = "list"
    surface.editingKey = undefined
    surface.cloneKey = undefined
    surface.form = undefined
    bump()
  }
  app.setFilter = (surface, id) => {
    surface.filter = id
    bump()
  }
  app.setScoped = (surface, value) => {
    surface.scoped = !!value
    bump()
  }
  app.setTab = (surface, tab) => {
    surface.tab = tab
    bump()
  }
  app.selectRun = (surface, run) => {
    surface.selectedRun = run
    bump()
  }
  app.setPromptRendered = (surface, value) => {
    surface.promptRendered = !!value
    bump()
  }
  app.reveal = (surface, key) => {
    surface.editingKey = undefined
    surface.cloneKey = undefined
    surface.form = undefined
    surface.mode = "list"
    surface.filter = "all"
    try { if (editors.search && typeof editors.search.SetText === "function") editors.search.SetText("") } catch (error) { /* no editor */ }
    const session = dockedSession(surface)
    const row = app.rowByKey(key)
    if (surface.scoped && session && row && !core.belongsToSession(row, session)) surface.scoped = false
    resetSelectionDetail(surface)
    surface.selected = key
    bump()
  }
  app.openExisting = (surface, row) => app.reveal(surface, row.key)

  function setEditor(editor, text) {
    if (editor && typeof editor.SetText === "function") editor.SetText(String(text == null ? "" : text))
  }
  function setFormEditors(values) {
    seeding = true
    try {
      setEditor(editors.name, values.name)
      setEditor(editors.prompt, values.prompt)
      setEditor(editors.tz, values.tz)
      setEditor(editors.onceAt, values.onceAt)
      setEditor(editors.everyN, values.everyN)
      setEditor(editors.cron, values.cron)
      setEditor(editors.expires, values.expires)
    } finally {
      seeding = false
    }
  }

  function sourceFor(surface) {
    const form = surface.form
    if (!form) return { row: undefined, clone: undefined, source: undefined }
    const liveRow = form.editRowKey ? app.rowByKey(form.editRowKey) : undefined
    const liveClone = form.cloneKey ? app.rowByKey(form.cloneKey) : undefined
    const row = liveRow || (form.editRowKey ? form.rowSnapshot : undefined)
    const clone = liveClone || (form.cloneKey ? form.cloneSnapshot : undefined)
    return { row: row, clone: clone, source: row || clone }
  }
  function originalSession(source) {
    if (!source) return undefined
    const target = source.action && source.action.type === "prompt" && source.action.to && source.action.to.session ? source.action.to.session : undefined
    const id = target || source.sessionID
    if (!id) return undefined
    return { id: id, serverId: source.server, server: { id: source.server }, directory: source.directory, pending: false }
  }
  function formCurrentSession(surface) {
    const source = sourceFor(surface).source
    if (source) return originalSession(source)
    const form = surface.form
    if (form && form.bootSessionId) {
      const boot = sessionFor(form.bootSessionId)
      if (boot) return boot
    }
    return currentSession()
  }
  app.formCurrentSession = formCurrentSession
  function templateModelOf(form) {
    const serverId = form.templateServerId
    const sessionId = form.templateSessionId
    if (!serverId || !sessionId) return undefined
    const info = chatInfo(serverId, sessionId)
    return info ? info.model : undefined
  }
  app.templateModelOf = templateModelOf
  function remoteNodeFor(surface) {
    const form = surface.form
    if (!form || !form.nodeID) return undefined
    if (sourceFor(surface).source) return undefined
    const nodes = app.swarm.nodes()
    let node
    for (const item of nodes) if (item && item.id === form.nodeID) node = item
    if (!node) return undefined
    const local = scheduledServer()
    if (node.id === (local && local.id)) return undefined
    return node
  }
  app.remoteNodeFor = remoteNodeFor
  function newServerFor(surface) {
    const remote = remoteNodeFor(surface)
    if (remote) {
      for (const server of connectedServerInfos()) if (server.id === remote.id) return server
      return undefined
    }
    return scheduledServer()
  }
  function newDirectoryFor(surface) {
    const remote = remoteNodeFor(surface)
    return remote ? (surface.form ? surface.form.nodeDir : "") : scheduledDirectory
  }
  function serverForSession(session) {
    if (!session) return undefined
    const id = session.serverId || (session.server && session.server.id)
    if (!id) return undefined
    for (const server of connectedServerInfos()) if (server.id === id) return server
    const info = serverInfo(id)
    return info ? { id: id, key: id, name: info.name || info.label || id, local: info.isLocal === true, state: info.state } : undefined
  }
  app.serverForSession = serverForSession

  function makeForm(surface, row, copy, initial) {
    const source = row || copy || undefined
    const init = initial || {}
    const prompt = source && source.action && source.action.type === "prompt" ? source.action.prompt : init.prompt !== undefined ? String(init.prompt) : ""
    const name = source ? (copy ? `${copy.name} copy` : row.name) : core.deriveName(prompt)
    const initialTrigger = source ? source.trigger : undefined
    const initialEvery = initialTrigger && initialTrigger.type === "every" ? core.parseEvery(initialTrigger.every) : { n: 1, unit: "hours" }
    const scheduleMode = initialTrigger && initialTrigger.type === "at" ? "once" : initialTrigger && initialTrigger.type === "every" ? "every" : "cron"
    const cron = initialTrigger && initialTrigger.type === "cron" ? initialTrigger.cron : "0 9 * * 1-5"
    const tz = initialTrigger && initialTrigger.tz ? initialTrigger.tz : source && source.tz ? source.tz : core.defaultTimeZone()
    // A stored one-time trigger is shown in the automation's zone and sent back unchanged unless Run at or the zone is
    // edited; a relative one without a known due time is refused rather than replaced by a new default.
    const onceSeed = initialTrigger && initialTrigger.type === "at" ? core.seedOnce(initialTrigger.at, tz, source.nextDueAt, Date.now()) : undefined
    const onceAt = onceSeed ? onceSeed.shown : core.toLocalInput(Date.now() + 10 * 60_000)
    const expires = source && typeof source.expires === "number" ? core.toLocalInput(source.expires) : ""
    const to = source && source.action && source.action.type === "prompt" && source.action.to
    const otherID = (to && to.session) || ""
    const targetMode = !source
      ? (init.preferCurrent ? "current" : "new")
      : to && to.subagent
        ? "child"
        : otherID && otherID !== source.sessionID
          ? "other"
          : "current"
    const routed = currentSession()
    const templateSessionId = init.sessionId || (routed ? routed.id : undefined)
    let templateServerId
    if (init.sessionId) {
      const boot = sessionFor(init.sessionId)
      if (boot) templateServerId = boot.serverId
    }
    if (!templateServerId && routed) templateServerId = routed.serverId
    if (!templateServerId && templateSessionId) {
      // The requesting session was not found: fall back to the first connected server with that id.
      templateServerId = undefined
    }
    if (!templateSessionId && routed) templateServerId = routed.serverId
    let templateModel
    if (templateServerId && templateSessionId) {
      const info = chatInfo(templateServerId, templateSessionId)
      templateModel = info ? info.model : undefined
    }
    setFormEditors({ name: name, prompt: prompt, tz: tz, onceAt: onceAt, everyN: String(initialEvery.n), cron: cron, expires: expires })
    return {
      editRowKey: row ? row.key : undefined,
      cloneKey: copy ? copy.key : undefined,
      rowSnapshot: row || undefined,
      cloneSnapshot: copy || undefined,
      bootSessionId: init.sessionId || undefined,
      templateSessionId: templateSessionId,
      templateServerId: templateServerId,
      preferCurrent: !!init.preferCurrent,
      targetMode: targetMode,
      otherID: otherID,
      nodeID: "",
      nodeDir: "",
      models: [],
      modelKey: templateModel ? `${templateModel.providerID}/${templateModel.id}` : "",
      childAgent: (to && to.subagent) || "general",
      childModel: to && typeof to.model === "string" ? to.model : "",
      catalog: "loading",
      scheduleMode: scheduleMode,
      everyUnit: initialEvery.unit,
      everyUnsupported: initialEvery.unsupported,
      onceSeed: onceSeed,
      nameEdited: !!source,
      error: undefined,
      duplicateKey: undefined,
      busy: false,
      submitting: false,
      modelToken: 0,
    }
  }

  async function loadModels(surface) {
    const form = surface.form
    if (!form) return
    const mode = form.targetMode
    if (mode !== "new" && mode !== "child") return
    const token = ++form.modelToken
    const server = mode === "child" ? serverForSession(formCurrentSession(surface)) : newServerFor(surface)
    if (!server) {
      if (surface.form === form && form.modelToken === token) {
        form.catalog = "error"
        bump()
      }
      return
    }
    form.catalog = "loading"
    bump()
    const remote = mode === "new" && !!remoteNodeFor(surface)
    const current = formCurrentSession(surface)
    const directory = mode === "child" ? current && current.directory ? current.directory : "" : newDirectoryFor(surface)
    try {
      const result = await api.modelList(server.id, { directory: directory })
      if (surface.form !== form || form.modelToken !== token) return
      const nowServer = mode === "child" ? serverForSession(formCurrentSession(surface)) : newServerFor(surface)
      if (!nowServer || nowServer.id !== server.id) return
      let options = core.modelOptionsFrom(result)
      form.catalog = "ready"
      if (mode === "child") {
        form.models = dedupe(options)
        bump()
        return
      }
      const templateModel = templateModelOf(form)
      if (templateModel && !remote) {
        const value = `${templateModel.providerID}/${templateModel.id}`
        if (!options.some((option) => option.value === value)) {
          options.unshift({
            value: value,
            label: `${templateModel.providerID}/${templateModel.id}`,
            id: templateModel.id,
            providerID: templateModel.providerID,
            variant: templateModel.variant,
          })
        }
      }
      const unique = dedupe(options)
      form.models = unique
      if (!unique.some((option) => option.value === form.modelKey)) form.modelKey = unique[0] ? unique[0].value : ""
      bump()
    } catch (error) {
      if (surface.form === form && form.modelToken === token) {
        form.catalog = "error"
        bump()
      }
    }
  }
  app.loadModels = loadModels

  function startCreate(surface, row, copy, initial) {
    const init = initial || {}
    const source = row || copy
    // The form can only write once, interval and cron schedules. An event trigger would silently become a timer.
    if (source && source.trigger && source.trigger.type === "event") {
      toast({ variant: "error", title: row ? "Event automations cannot be edited here" : "Event automations cannot be duplicated here",
        description: "The form cannot keep an event trigger, so nothing was opened." })
      return
    }
    let sessionId = init.sessionId
    let preferCurrent = !!init.preferCurrent
    if (!initial) {
      const docked = surface.kind === "panel" && surface.scoped ? dockedSession(surface) : undefined
      if (!row && !copy && docked) {
        sessionId = docked.id
        preferCurrent = true
      } else {
        sessionId = undefined
        preferCurrent = false
      }
    }
    surface.editingKey = row ? row.key : undefined
    surface.cloneKey = copy ? copy.key : undefined
    surface.mode = "create"
    surface.formNonce++
    surface.form = makeForm(surface, row, copy, { prompt: init.prompt, sessionId: sessionId, preferCurrent: preferCurrent })
    surface.selected = surface.selected
    resetSelectionDetail(surface)
    bump()
    const form = surface.form
    if (form && (form.targetMode === "new" || form.targetMode === "child")) void loadModels(surface)
  }
  app.startCreate = startCreate

  function onEditorChanged(name) {
    if (seeding || disposed) return
    let touched = false
    for (const surface of [app.panel, app.dialog]) {
      const form = surface.form
      if (!form) continue
      if (name === "name") {
        form.nameEdited = true
        if (form.error) {
          form.error = undefined
          form.duplicateKey = undefined
        }
        touched = true
      } else if (name === "prompt") {
        if (!sourceFor(surface).source && !form.nameEdited) {
          seeding = true
          try { setEditor(editors.name, core.deriveName(editors.prompt.Text())) } finally { seeding = false }
        }
        if (form.error) {
          form.error = undefined
          form.duplicateKey = undefined
        }
        touched = true
      } else if (name === "everyN" && form.everyUnsupported && editors.everyN.Text().trim() !== "1") {
        // The user typed an interval, so it no longer stands in for the stored one the form could not show. Desktop
        // reports the form's own fill-in (parseEvery's placeholder "1") after seeding ends; that must not count as an
        // edit. Deleting the number and typing it again does, because the empty text in between differs.
        form.everyUnsupported = undefined
        if (form.error) {
          form.error = undefined
          form.duplicateKey = undefined
        }
        touched = true
      }
    }
    bump()
    if (touched) return
  }
  app.onEditorChanged = onEditorChanged

  function chooseTargetMode(surface, value) {
    const form = surface.form
    if (!form) return
    const before = form.targetMode
    form.targetMode = value
    form.error = undefined
    form.duplicateKey = undefined
    bump()
    if (value !== before && (value === "new" || value === "child")) {
      form.models = []
      form.modelKey = ""
      bump()
      void loadModels(surface)
    }
  }
  app.chooseTargetMode = chooseTargetMode
  app.setOtherID = (surface, value) => {
    if (!surface.form) return
    surface.form.otherID = String(value || "")
    surface.form.error = undefined
    surface.form.duplicateKey = undefined
    bump()
  }
  app.setScheduleMode = (surface, value) => {
    if (!surface.form) return
    surface.form.scheduleMode = value
    bump()
  }
  app.setEveryUnit = (surface, value) => {
    if (!surface.form) return
    surface.form.everyUnit = value
    surface.form.everyUnsupported = undefined
    bump()
  }
  app.setChildModel = (surface, value) => {
    if (!surface.form) return
    surface.form.childModel = String(value || "")
    bump()
  }
  app.setCronPreset = (surface, value) => {
    seeding = true
    try { setEditor(editors.cron, value) } finally { seeding = false }
    if (surface.form && surface.form.error) {
      surface.form.error = undefined
      surface.form.duplicateKey = undefined
    }
    bump()
  }
  app.chooseNode = (surface, id) => {
    const form = surface.form
    if (!form) return
    form.nodeID = String(id || "")
    let dir = ""
    const nodeId = form.nodeID
    if (nodeId) {
      const nodes = app.swarm.nodes()
      for (const node of nodes) if (node && node.id === nodeId) dir = node.defaultProject || ""
    }
    const local = scheduledServer()
    if (nodeId && local && nodeId === local.id) dir = ""
    form.nodeDir = dir
    form.error = undefined
    form.duplicateKey = undefined
    form.models = []
    form.modelKey = ""
    bump()
    if (form.targetMode === "new") void loadModels(surface)
  }
  app.chooseProject = (surface, directory) => {
    const form = surface.form
    if (!form) return
    form.nodeDir = String(directory || "")
    form.error = undefined
    form.duplicateKey = undefined
    bump()
    void loadModels(surface)
  }

  function formTargetOptions(surface) {
    const source = sourceFor(surface).source
    const form = surface.form
    const currentOption = { value: "current", label: "This session" }
    const rest = [
      { value: "other", label: "Another open chat" },
      { value: "child", label: "New child chat each run" },
    ]
    if (source) return [currentOption].concat(rest)
    const newOption = { value: "new", label: "New session in Automations project" }
    return form && form.preferCurrent ? [currentOption, newOption].concat(rest) : [newOption, currentOption].concat(rest)
  }
  function formOpenChats(surface) {
    const active = formCurrentSession(surface)
    let list
    try {
      list = services.Sessions && typeof services.Sessions.List === "function" ? services.Sessions.List() || [] : []
      if (!Array.isArray(list)) list = []
    } catch (error) {
      list = []
    }
    const projectOf = (sessionId, serverId) => {
      const live = liveSession(serverId, sessionId)
      return live && typeof live.projectId === "string" ? live.projectId : undefined
    }
    const activeProject = active ? projectOf(active.id, active.serverId) : undefined
    return list
      .map(adaptSession)
      .filter((session) => !!session)
      .filter((session) => !active || session.id !== active.id)
      .filter((session) => {
        if (!activeProject) return true
        return projectOf(session.id, session.serverId) === activeProject
      })
  }
  app.formTargetOptions = formTargetOptions
  app.formOpenChats = formOpenChats
  app.formSourceFor = sourceFor
  app.setModelKey = (surface, value) => {
    if (!surface.form) return
    surface.form.modelKey = String(value || "")
    bump()
  }
  app.modelLabel = (row) => {
    const to = row.action && row.action.type === "prompt" ? row.action.to : undefined
    if (to && to.subagent) return to.model ? `${to.model} · this automation` : "Agent default"
    const sessionID = core.targetSessionID(row)
    if (!sessionID) return "The chat's model when it runs"
    const info = chatInfo(row.server, sessionID)
    const model = info ? info.model : undefined
    if (!model) return "Not reported by the chat"
    return `${model.providerID}/${model.id}${model.variant ? ` · ${model.variant}` : ""} · from the chat`
  }
  app.detailRunning = (row) => {
    const sessionID = core.targetSessionID(row)
    if (sessionID) {
      const info = sessionInfoFor(row.server, sessionID)
      const busy = info && info.time ? info.time.busy : undefined
      const idle = info && info.time ? info.time.idle : undefined
      if (typeof busy === "number" && !(typeof idle === "number" && idle >= busy)) return true
    }
    if (app.runRequestedAt[row.key] > 0) return true
    return app.runningRows().some((item) => item.key === row.key)
  }
  app.backToList = (surface) => {
    surface.selected = undefined
    resetSelectionDetail(surface)
    surface.mode = "list"
    bump()
  }

  function childModelOptions(surface) {
    const form = surface.form
    const models = form ? form.models : []
    const options = [{ value: "", label: "Agent default" }].concat(models.map((option) => ({ value: option.value, label: option.label })))
    const kept = form ? form.childModel : ""
    if (kept && !options.some((option) => option.value === kept)) {
      options.push({ value: kept, label: form.catalog === "ready" ? `${kept} (not listed by this server)` : kept })
    }
    return options
  }
  function childModelMissing(surface) {
    const form = surface.form
    if (!form) return false
    return !!form.childModel && form.catalog === "ready" && !form.models.some((option) => option.value === form.childModel)
  }
  app.childModelOptions = childModelOptions
  app.childModelMissing = childModelMissing

  async function submitForm(surface) {
    const form = surface.form
    if (!form || form.submitting || form.busy) return
    const { row: editRow, clone: cloneRow, source } = sourceFor(surface)
    const editing = editRow && form.editRowKey ? editRow : undefined
    form.error = undefined
    form.duplicateKey = undefined
    const wantsNewSession = form.targetMode === "new" && !source
    const active = wantsNewSession ? undefined : formCurrentSession(surface)
    if (!wantsNewSession && !active) {
      form.error = "Open a chat first, or choose a new session in the Automations project."
      bump()
      return
    }
    const desiredName = editors.name.Text().trim()
    if (!desiredName) {
      form.error = "Give the automation a name."
      bump()
      return
    }
    const promptText = editors.prompt.Text()
    if (!promptText.trim()) {
      form.error = "Enter the prompt to send on each run."
      bump()
      return
    }
    if (form.targetMode === "other" && !form.otherID) {
      form.error = "Choose the chat to receive the prompt."
      bump()
      return
    }
    if (wantsNewSession && !asked) {
      if (form.checking) return
      form.checking = true
      await reachKnown()
      form.checking = false
      if (surface.form !== form) return
    }
    const remote = wantsNewSession ? remoteNodeFor(surface) : undefined
    if (wantsNewSession && remote) {
      const blocked = nodeBlockedReason(remote)
      if (blocked) {
        form.error = blocked
        bump()
        return
      }
      if (!form.nodeDir) {
        form.error = `Choose a project on ${remote.name}.`
        bump()
        return
      }
    }
    const selfKey = editing ? editing.key : undefined
    const newServer = wantsNewSession ? newServerFor(surface) : undefined
    const targetServerID = wantsNewSession ? (newServer ? newServer.id : remote ? remote.id : undefined) : active.serverId
    const siblings = app.rows.filter((row) => row.key !== selfKey && row.server === targetServerID)
    const nameTaken = siblings.find((row) => String(row.name || "").trim().toLowerCase() === desiredName.toLowerCase())
    if (nameTaken) {
      form.duplicateKey = nameTaken.key
      form.error = `An automation named “${nameTaken.name}” already exists in this project. Choose a different name, or open the existing automation.`
      bump()
      return
    }
    const effectiveTarget = wantsNewSession || form.targetMode === "child"
      ? undefined
      : form.targetMode === "other"
        ? form.otherID
        : active ? active.id : undefined
    if (effectiveTarget && !cloneRow) {
      const normalized = promptText.trim()
      const promptTaken = siblings.find((row) =>
        row.action && row.action.type === "prompt" && String(row.action.prompt).trim() === normalized && core.targetSessionID(row) === effectiveTarget)
      if (promptTaken) {
        form.duplicateKey = promptTaken.key
        form.error = `This prompt is already used by “${promptTaken.name}” for the same chat. Edit that automation, or change the prompt.`
        bump()
        return
      }
    }

    form.submitting = true
    form.busy = true
    bump()
    let createdSession
    let createdServerId
    let createdAutomation = false
    try {
      const triggerResult = core.buildTrigger({
        mode: form.scheduleMode,
        onceAt: editors.onceAt.Text(),
        everyN: editors.everyN.Text(),
        everyUnit: form.everyUnit,
        everyUnsupported: form.everyUnsupported,
        onceSeed: form.onceSeed,
        cron: editors.cron.Text(),
        tz: editors.tz.Text(),
      })
      if (!triggerResult.ok) throw new Error(triggerResult.error)
      const expiryResult = core.parseExpiry(editors.expires.Text())
      if (!expiryResult.ok) throw new Error(expiryResult.error)
      const expiresAt = expiryResult.value
      const action = { type: "prompt", prompt: promptText.trim() }
      let serverId
      let sessionID
      if (wantsNewSession) {
        const targetServer = newServerFor(surface)
        if (!targetServer) throw new Error(remote ? `${remote.name} is not connected.` : "The local OpenCode server is not connected.")
        serverId = targetServer.id
        const directory = newDirectoryFor(surface)
        if (!directory) throw new Error(remote ? `Choose a project on ${remote.name}.` : "Set the Automations project directory in the plugin options.")
        const templateModel = remote ? undefined : templateModelOf(form)
        const selected = form.models.find((option) => option.value === form.modelKey)
        let chosenModel
        if (selected) {
          const matchesInherited = !!templateModel && selected.value === `${templateModel.providerID}/${templateModel.id}`
          chosenModel = matchesInherited ? templateModel : Object.assign({ id: selected.id, providerID: selected.providerID }, selected.variant ? { variant: selected.variant } : {})
        } else {
          chosenModel = templateModel
        }
        createdServerId = serverId
        const payload = Object.assign({ title: desiredName, location: { directory: directory } }, chosenModel ? { model: chosenModel } : {})
        const session = await api.sessionCreate(serverId, payload)
        if (!session || typeof session.id !== "string") throw new Error("The new session could not be created.")
        createdSession = session.id
        sessionID = session.id
        action.to = { session: session.id }
        if (remote) app.swarm.track(serverId, session.id, desiredName)
        else {
          try {
            const projects = await api.projectList(serverId)
            const project = (Array.isArray(projects) ? projects : []).find((item) => item && item.id === session.projectID)
            if (project && project.name !== "Automations") await api.projectUpdate(serverId, session.projectID, { name: "Automations" })
          } catch (error) { /* the project can exist already or be renamed later; the automation still works */ }
        }
      } else {
        if (!active) throw new Error("No chat selected.")
        serverId = active.serverId
        sessionID = active.id
        if (form.targetMode === "other") action.to = { session: form.otherID }
        if (form.targetMode === "child") action.to = Object.assign({ subagent: form.childAgent }, form.childModel ? { model: form.childModel } : {})
      }
      const createPayload = { sessionID: sessionID, name: desiredName, trigger: triggerResult.trigger, action: action }
      if (expiresAt) createPayload.expires = expiresAt
      const created = await api.automationCreate(serverId, createPayload)
      if (!created || typeof created.id !== "string") throw new Error("The automation could not be created.")
      createdAutomation = true
      if (wantsNewSession && createdSession) markOwned(`${serverId}\0${created.id}`, createdSession)
      const replacementChat = form.targetMode === "current" ? sessionID : form.targetMode === "other" ? form.otherID : undefined
      const previousOwner = editing && ownsChat(editing) ? readState().owned[editing.key] : undefined
      if (editing) {
        // A paused original is the recovery copy until the replacement is also paused.
        if (editing.status === "paused") {
          try {
            await api.automationPause(serverId, created.id)
          } catch (cause) {
            try {
              await api.automationDelete(serverId, created.id)
              createdAutomation = false
            } catch (cleanupError) {
              void refreshServer(serverId)
              throw new Error(`Could not pause or remove replacement ${created.id}. It may still run. The original was kept. ${core.errorMessage(cleanupError)}`)
            }
            throw new Error(`Could not pause the replacement. It was removed and the original was kept. ${core.errorMessage(cause)}`)
          }
        }
        if (!isServerConnected(editing.server)) {
          await api.automationDelete(serverId, created.id).catch(() => undefined)
          createdAutomation = false
          throw new Error("The original server is not connected.")
        }
        try {
          await api.automationDelete(editing.server, editing.id)
        } catch (cause) {
          const rolledBack = await api.automationDelete(serverId, created.id).then(() => true).catch(() => false)
          createdAutomation = false
          throw new Error(rolledBack
            ? `The old automation could not be removed, so the replacement was rolled back. ${core.errorMessage(cause)}`
            : `The old automation could not be removed and the replacement could not be rolled back. Delete “${created.name}” manually.`)
        }
      }
      if (previousOwner && replacementChat === previousOwner) markOwned(`${serverId}\0${created.id}`, previousOwner)
      await load()
      toast({
        variant: "success",
        title: editing ? "Automation updated" : "Automation created",
        description: wantsNewSession
          ? remote
            ? `${created.name} · new session on ${remote.name}`
            : `${created.name} · new session in Automations`
          : created.name,
      })
      form.submitting = false
      form.busy = false
      app.reveal(surface, `${serverId}\0${created.id}`)
    } catch (cause) {
      if (createdSession && !createdAutomation) {
        await api.sessionRemove(createdServerId || (newServer ? newServer.id : ""), createdSession).catch(() => undefined)
      }
      form.error = core.errorMessage(cause)
    } finally {
      form.submitting = false
      form.busy = false
      bump()
    }
  }
  app.submitForm = submitForm

  function cancelForm(surface) {
    surface.editingKey = undefined
    surface.cloneKey = undefined
    surface.form = undefined
    surface.mode = "list"
    surface.formNonce++
    bump()
  }
  app.cancelForm = cancelForm

  // ---- menus --------------------------------------------------------------------------------------------------------
  async function openTaskMenu(row, anchorKey, surface, detail) {
    const Menu = services.Menu
    if (!Menu || typeof Menu.OpenAsync !== "function") return
    const busy = isBusy(row.key)
    const items = []
    if (core.targetSessionID(row)) items.push({ id: "open-chat", title: "Open chat", icon: "bubble-5" })
    if (row.status !== "done") items.push({
      id: "toggle",
      title: row.status === "paused" ? "Resume" : "Pause",
      icon: row.status === "paused" ? "arrow-undo-down" : "stop",
      enabled: !busy,
    })
    // The editor only serializes prompts. Never replace a code or shell action with one.
    if (row.action && row.action.type === "prompt") {
      // The form cannot keep an event trigger, so neither Edit nor Duplicate is offered for one.
      if (row.trigger.type !== "event") {
        items.push({ id: "edit", title: "Edit", icon: "edit" })
        items.push({ id: "duplicate", title: "Duplicate", icon: "copy" })
      }
    }
    items.push({ id: "delete", title: "Delete", icon: "trash", danger: true, enabled: !busy })
    let picked
    try {
      picked = await Menu.OpenAsync({ anchorKey: anchorKey, label: detail ? "Automation actions" : `Actions for ${row.name}`, items: items })
    } catch (error) {
      return
    }
    if (picked === "open-chat") {
      if (!openTaskChat(row)) {
        toast({ variant: "error", title: "No chat to open", description: "This run has not created a chat yet." })
        return
      }
      if (surface && surface.kind === "dialog") closeDialog()
    } else if (picked === "toggle") {
      void toggleStatus(row)
    } else if (picked === "edit") {
      startCreate(surface, row)
    } else if (picked === "duplicate") {
      startCreate(surface, undefined, row)
    } else if (picked === "delete") {
      void deleteRow(row)
    }
  }
  app.openTaskMenu = openTaskMenu

  // ---- transfer (export / import) -----------------------------------------------------------------------------------
  async function exportNow(surface) {
    const all = app.rows
    const shown = filteredRows(surface)
    if (!all.length) {
      toast({ variant: "error", title: "No automations to export" })
      return
    }
    let rows = all
    if (shown.length < all.length) {
      let pick
      try {
        const options = [{ value: "all", label: `All automations (${all.length})` }]
        if (shown.length) options.push({ value: "shown", label: `Only the ones shown (${shown.length})`, description: "The current filter and search" })
        pick = await services.Dialog.SelectAsync({ title: "Export automations", options: options })
      } catch (error) {
        pick = undefined
      }
      if (pick !== "all" && pick !== "shown") return
      if (pick === "shown") rows = shown
    }
    try {
      const content = core.exportAutomations(rows, {
        chat: (id) => {
          for (const row of rows) {
            const info = chatInfo(row.server, id)
            if (info) return info
          }
          return undefined
        },
      })
      const bytes = core.utf8ByteLength(content)
      if (rows.length > core.AUTOMATIONS_FILE_MAX_ITEMS || bytes > core.AUTOMATIONS_FILE_MAX_BYTES) {
        toast({
          variant: "error",
          title: "Could not export automations",
          description: `An import accepts at most ${core.AUTOMATIONS_FILE_MAX_ITEMS} automations and ${core.AUTOMATIONS_FILE_MAX_BYTES / 1024 / 1024} MB; export fewer (use a filter).`,
        })
        return
      }
      const workspace = services.Workspace
      if (!workspace || typeof workspace.SaveDownloadAsync !== "function") {
        toast({ variant: "error", title: "Could not export automations", description: "This window cannot save files." })
        return
      }
      const saved = await workspace.SaveDownloadAsync(core.exportFileName(rows.length), content)
      if (saved && saved.error) {
        toast({ variant: "error", title: "Could not export automations", description: saved.error })
        return
      }
      toast({ variant: "success", title: "Automations exported", description: `${rows.length} ${plural(rows.length, "automation", "automations")}` })
    } catch (cause) {
      toast({ variant: "error", title: "Could not export automations", description: core.errorMessage(cause) })
    }
  }
  app.exportNow = exportNow

  async function importNow(surface) {
    if (surface.importing) return
    const workspace = services.Workspace
    if (!workspace || typeof workspace.PickFileAsync !== "function") {
      toast({ variant: "error", title: "Could not import automations", description: "This window cannot open files." })
      return
    }
    let picked
    try {
      picked = await workspace.PickFileAsync({ title: "Automations file to import", extensions: ["json"] })
    } catch (cause) {
      toast({ variant: "error", title: "Could not import automations", description: core.errorMessage(cause) })
      return
    }
    const path = picked && picked.length ? picked[0] : null
    if (!path) return
    surface.importing = true
    bump()
    try {
      let parsed
      if (services.Server && typeof services.Server.IsLocal === "function" && services.Server.IsLocal()) {
        try {
          const result = await callRpc("readFile", { path: path }, {})
          const text = result && typeof result.parsed === "string" ? result.parsed : ""
          parsed = text ? JSON.parse(text) : { ok: false, error: "The file could not be read." }
        } catch (error) {
          parsed = { ok: false, error: core.errorMessage(error) || "The file could not be read." }
        }
      } else {
        let read
        try {
          read = await workspace.ReadFileAsync(path)
        } catch (error) {
          read = { error: core.errorMessage(error) }
        }
        if (!read || typeof read.text !== "string") {
          parsed = { ok: false, error: (read && read.error) || "The file could not be read. With a remote server, import a file from inside this workspace." }
        } else {
          parsed = core.parseAutomationsFile(read.text)
        }
      }
      if (!parsed || !parsed.ok) {
        toast({ variant: "error", title: "Could not import automations", description: parsed && parsed.error ? parsed.error : "The file could not be read." })
        return
      }
      await reachKnown()
      const server = localServerInfo()
      if (!server) throw new Error("The local OpenCode server is not connected.")
      const ids = []
      for (const item of parsed.items || []) {
        const a = item && item.automation
        if (!a) continue
        const to = a.action && a.action.type === "prompt" && a.action.to && "session" in a.action.to ? a.action.to.session : undefined
        if (to && ids.indexOf(to) === -1) ids.push(to)
        if (a.session && a.session.id && ids.indexOf(a.session.id) === -1) ids.push(a.session.id)
      }
      const present = new Set()
      await Promise.all(ids.map((id) => api.sessionGet(server.id, id).then((info) => {
        if (info) present.add(id)
      }).catch(() => undefined)))
      const names = app.rows.filter((row) => row.server === server.id).map((row) => row.name)
      const plan = core.planImport(parsed.items || [], names, (id) => present.has(id))
      const adds = plan.filter((entry) => entry.kind === "add")
      if (!adds.length) {
        try {
          if (services.Dialog && typeof services.Dialog.AlertAsync === "function") await services.Dialog.AlertAsync({ title: "Nothing to import", body: core.planText(plan) })
        } catch (error) { /* nothing to add */ }
        return
      }
      const directory = scheduledDirectory
      if (adds.some((entry) => entry.newChat) && !directory) {
        throw new Error("Some automations need a new chat, but the Automations project directory is not set. Set it in the plugin options, then import again.")
      }
      let ok = false
      try {
        ok = (await services.Dialog.ConfirmAsync({
          title: `Import ${adds.length} ${plural(adds.length, "automation", "automations")}?`,
          body: `Into ${server.name || server.id} (${server.local ? "this computer" : "the machine this chat is on"}).\n${core.planText(plan)}`,
          confirmLabel: "Import",
        })) === true
      } catch (error) {
        ok = false
      }
      if (!ok) return
      let imported = 0
      const failed = []
      for (const entry of adds) {
        let createdSession
        try {
          let sessionID
          if (entry.newChat) {
            const model = entry.automation && entry.automation.session ? entry.automation.session.model : undefined
            const session = await api.sessionCreate(server.id, Object.assign({ title: entry.name, location: { directory: directory } }, model ? { model: model } : {}))
            createdSession = session.id
            sessionID = session.id
          } else {
            const a = entry.automation
            const to = a.action && a.action.type === "prompt" && a.action.to && "session" in a.action.to ? a.action.to.session : undefined
            sessionID = to || (a.session && a.session.id)
            if (!sessionID) throw new Error("its chat could not be found")
          }
          const automation = await api.automationCreate(server.id, core.createInput(entry, { sessionID: sessionID }))
          try {
            await api.automationPause(server.id, automation.id)
          } catch (cause) {
            try {
              await api.automationDelete(server.id, automation.id)
            } catch (cleanupError) {
              // Never orphan a possibly active automation by deleting its new chat.
              if (createdSession) markOwned(`${server.id}\0${automation.id}`, createdSession)
              createdSession = undefined
              throw new Error(`Pause and removal failed. This automation may still run. Check it before retrying (${core.errorMessage(cleanupError)})`)
            }
            throw new Error(`it could not be paused, so it was not kept (${core.errorMessage(cause)})`)
          }
          createdSession = undefined
          if (entry.newChat) markOwned(`${server.id}\0${automation.id}`, sessionID)
          imported++
        } catch (cause) {
          if (createdSession) await api.sessionRemove(server.id, createdSession).catch(() => undefined)
          failed.push(`${entry.name}: ${core.errorMessage(cause)}`)
        }
      }
      await load()
      toast({
        variant: failed.length ? "error" : "success",
        title: `Imported ${imported} ${plural(imported, "automation", "automations")}, paused`,
        description: failed.length ? `Not imported: ${failed.join("; ")}` : "Resume each one when you are ready.",
      })
    } catch (cause) {
      toast({ variant: "error", title: "Could not import automations", description: core.errorMessage(cause) })
    } finally {
      surface.importing = false
      bump()
    }
  }
  app.importNow = importNow

  // ---- opening surfaces, commands and dialogs ------------------------------------------------------------------------
  function open(opts, sessionId) {
    const initial = opts || undefined
    const targetId = sessionId || (currentSession() ? currentSession().id : undefined)
    if (targetId) {
      if (initial && initial.mode === "create") {
        startCreate(app.panel, undefined, undefined, { prompt: initial.prompt || "", sessionId: initial.sessionId || targetId, preferCurrent: true })
      }
      try {
        const Layout = services.Layout
        if (Layout && typeof Layout.OpenPanel === "function") {
          Layout.OpenPanel("main", initial && initial.mode === "create" ? { sessionId: targetId, background: true } : { sessionId: targetId })
          return
        }
      } catch (error) { /* fall through to dialog */ }
    }
    app.dialog.sessionId = ""
    app.dialog.mode = "list"
    app.dialog.form = undefined
    app.dialog.editingKey = undefined
    app.dialog.cloneKey = undefined
    app.dialog.selected = undefined
    app.dialog.filter = "all"
    resetSelectionDetail(app.dialog)
    try { if (editors.search && typeof editors.search.SetText === "function") editors.search.SetText("") } catch (error) { /* no editor */ }
    if (initial && initial.mode === "create") {
      startCreate(app.dialog, undefined, undefined, { prompt: initial.prompt || "", sessionId: initial.sessionId, preferCurrent: false })
    }
    try {
      if (services.Dialog && typeof services.Dialog.Open === "function") services.Dialog.Open("automations")
    } catch (error) { /* no surface available */ }
  }
  function closeDialog() {
    try {
      if (services.Dialog && typeof services.Dialog.Close === "function") services.Dialog.Close()
    } catch (error) { /* already closed */ }
    dismissDialog()
  }
  function dismissDialog() {
    clearSurfaceFilters(app.dialog)
    app.dialog.sessionId = ""
    bump()
  }
  app.open = open
  app.closeDialog = closeDialog
  app.dismissDialog = dismissDialog

  async function openScheduledChats() {
    const session = currentSession()
    if (!session) return
    if (app.loading && app.rows.length === 0) await load()
    const chats = core.scheduledChatsFor(app.rows, session)
    if (chats.length === 0) {
      toast({
        title: "No automation chats for this session",
        description: "Automations that run in this chat show here. Open Automations from the chat header, the panel menu, or the command palette.",
      })
      return
    }
    let row = chats[0]
    if (chats.length > 1) {
      let picked
      try {
        picked = await services.Dialog.SelectAsync({
          title: "Automation chats",
          placeholder: "Search automation chats",
          options: chats.map((item) => ({ value: item.key, label: item.name, description: core.chatStatusLine(item) })),
        })
      } catch (error) {
        picked = undefined
      }
      if (!picked) return
      row = chats.find((item) => item.key === picked) || chats[0]
    }
    if (!openTaskChat(row)) {
      toast({ variant: "error", title: "No chat to open", description: "This automation has not created its chat yet." })
      return
    }
    markSeen([row.key])
  }
  app.openScheduledChats = openScheduledChats

  // ---- lifecycle ----------------------------------------------------------------------------------------------------
  app.start = () => {
    if (timerHandle) return
    timerHandle = 1
    void load()
    const stops = [
      repeatEvery(10, () => void load()),
      repeatEvery(5, () => refreshRunning(true)),
    ]
    app.stopTimers = () => {
      for (const stop of stops) stop()
    }
    const watch = (signal, run) => {
      if (signal && typeof signal.Connect === "function") {
        try { connections.push(signal.Connect(run)) } catch (error) { /* signal not available */ }
      }
    }
    watch(services.Sessions && services.Sessions.Changed, () => refreshRunning(true))
    watch(services.Sessions && services.Sessions.RoutedChanged, () => { bump(); if (outOfReach.size) void load() })
    watch(services.Servers && services.Servers.Changed, () => bump())
    for (const name of Object.keys(editors)) {
      const editor = editors[name]
      if (editor && editor.Changed && typeof editor.Changed.Connect === "function") {
        try { connections.push(editor.Changed.Connect(() => app.onEditorChanged(name))) } catch (error) { /* no signal */ }
      }
    }
  }
  app.dispose = () => {
    if (disposed) return
    disposed = true
    app.disposed = true
    if (app.stopTimers) app.stopTimers()
    for (const connection of connections) {
      if (connection && typeof connection.Disconnect === "function") try { connection.Disconnect() } catch (error) { /* gone */ }
    }
    connections.length = 0
    for (const entry of handles.slice()) {
      if (entry.handle) {
        if (opts.cancel) try { opts.cancel(entry.handle) } catch (error) { /* gone */ }
        else if (typeof entry.handle.cancel === "function") entry.handle.cancel()
      }
    }
    handles.length = 0
    try { app.swarm.dispose() } catch (error) { /* gone */ }
  }
  app.editorsKey = () => {
    const keys = Object.keys(editors)
    const out = []
    for (const key of keys) {
      const editor = editors[key]
      out.push(editor && typeof editor.Version === "function" ? String(editor.Version()) : "0")
    }
    return out.join(".")
  }

  return app
}

module.exports = { createScheduled, normalizeDirectory }
