// Swarm's optional `opencode-swarm.nodes` contract, version 2, read by the Automations form. Automations never
// depends on Swarm: with Swarm absent, off or on another version every reader returns "nothing", and the form keeps
// its normal new-chat behaviour. Host-free: the window passes its Contracts and Server services.
//
// Version 2 is plain data. Delivery follows what the provider advertises:
// - `signal: "live"`: follow Contracts.Use(id); `signal: "event"`: re-read nodesSnapshot on the local server whenever
//   `rpc.opencode-swarm.jobs.nodes` fires (always { server: "local" }).
// - `ops: "functions"`: refreshProjects, track and match are functions in the value; `ops: "rpc"`: they are
//   `opencode-swarm.jobs` methods with JSON text in `{ json }`.
"use strict"

const CONTRACT_ID = "opencode-swarm.nodes"
const JOBS_RPC = "opencode-swarm.jobs"
const LOCAL = { server: "local" }
const TRACK_LIMIT = 20
const RETRY_MS = 60000

const isV2 = (value) => !!value && typeof value === "object" && value.version === 2 && Array.isArray(value.nodes)

/** Only what the form draws: node names, health and capabilities, and each node's projects. */
function fingerprint(value) {
  if (!isV2(value)) return ""
  return JSON.stringify([
    value.nodes.map((n) => [n.id, n.name, n.local, n.health, n.healthy, n.capabilities && n.capabilities.automations, n.defaultProject]),
    (value.projects || []).map((p) => [p.node, p.id, p.name, p.worktree]),
  ])
}

function jsonOutput(response) {
  if (!response || !response.ok) throw new Error((response && (response.error || (response.json && response.json.message))) || "Swarm did not answer")
  const body = response.json && typeof response.json === "object" ? response.json : {}
  const out = body.output && typeof body.output === "object" ? body.output : body
  return typeof out.json === "string" && out.json ? JSON.parse(out.json) : undefined
}

/** Why a node cannot take a new automation, or undefined when it can. */
function nodeBlockedReason(node) {
  if (!node) return undefined
  if (node.capabilities && node.capabilities.automations === false) return "Enable experimental.automations on " + node.name + "."
  const reachable = node.healthy !== false && node.health !== "offline" && node.health !== "incompatible" && node.health !== "unknown"
  if (!reachable) return node.name + " is not reachable right now."
  return undefined
}

function createSwarm(options) {
  const Contracts = options.Contracts
  const Server = options.Server
  const changed = options.changed || (() => {})
  let live = null
  let snapshot
  let version = 0
  let fetching = false
  let again = false
  let disposed = false
  const tracked = new Map()
  let seen = ""
  const bump = () => {
    version++
    changed()
  }
  const check = () => {
    const next = fingerprint(value())
    if (next === seen) return
    seen = next
    bump()
  }

  try {
    live = Contracts && typeof Contracts.Use === "function" ? Contracts.Use(CONTRACT_ID) : null
  } catch (error) {
    live = null
  }
  const liveValue = () => {
    try {
      if (!live || (typeof live.State === "function" && live.State() !== "active")) return undefined
      const value = live.Get()
      return isV2(value) ? value : undefined
    } catch (error) {
      return undefined
    }
  }

  function value() {
    const fromLive = liveValue()
    if (fromLive && fromLive.signal === "live") return fromLive
    if (isV2(snapshot)) return snapshot
    return fromLive
  }

  async function fetchSnapshot() {
    if (disposed || !Server || typeof Server.RpcAsync !== "function") return
    if (fetching) {
      again = true
      return
    }
    fetching = true
    try {
      const next = jsonOutput(await Server.RpcAsync(JOBS_RPC, "nodesSnapshot", {}, LOCAL))
      if (!disposed) {
        snapshot = isV2(next) ? next : undefined
        check()
      }
    } catch (error) {
      // Swarm absent or its server half not loaded: the form stays as it is without Swarm.
    } finally {
      fetching = false
      if (again && !disposed) {
        again = false
        void fetchSnapshot()
      }
    }
  }

  const connections = []
  if (live && live.Changed && typeof live.Changed.Connect === "function") {
    connections.push(live.Changed.Connect(() => {
      const fromLive = liveValue()
      if (fromLive && fromLive.signal === "event") return
      check()
    }))
  }
  seen = fingerprint(value())
  if (Server && typeof Server.OnEvent === "function") {
    try {
      const events = Server.OnEvent(`rpc.${JOBS_RPC}.nodes`, LOCAL)
      if (events && typeof events.Connect === "function") connections.push(events.Connect(() => void fetchSnapshot()))
    } catch (error) {
      // No event stream: the first read and the live value still work.
    }
  }
  void fetchSnapshot()

  async function op(fn, method, args, input) {
    const current = value()
    if (!current) throw new Error("Swarm is not available in this window.")
    if (current.ops === "functions" && typeof current[fn] === "function") return current[fn].apply(current, args)
    const output = jsonOutput(await Server.RpcAsync(JOBS_RPC, method, { json: JSON.stringify(input) }, LOCAL))
    if (output && output.ok === false) throw new Error(output.error || "Swarm refused the request")
    return output
  }

  return {
    active: () => !!value(),
    version: () => String(version),
    nodes: () => (value() ? value().nodes : []),
    projects: (node) => {
      const list = value() ? value().projects || [] : []
      return node === undefined ? list : list.filter((project) => project.node === node)
    },
    track: (server, sessionID, label) => {
      const key = `${server}\n${sessionID}`
      const known = tracked.get(key)
      const now = Date.now()
      if ((known && !(known.retryAt && known.retryAt <= now)) || !value()) return
      if (!known && tracked.size >= TRACK_LIMIT) return
      tracked.set(key, { ok: true })
      Promise.resolve()
        .then(() => op("track", "nodesTrack", [server, sessionID, label], Object.assign({ server, sessionID }, label ? { label } : {})))
        .then((answer) => {
          if (answer === false) tracked.set(key, { retryAt: Date.now() + RETRY_MS })
        }, () => tracked.set(key, { retryAt: Date.now() + RETRY_MS }))
    },
    refreshProjects: async (node) => {
      await op("refreshProjects", "nodesRefreshProjects", node === undefined ? [] : [node], node === undefined ? {} : { node })
      await fetchSnapshot()
      check()
    },
    dispose: () => {
      disposed = true
      for (const c of connections) if (c && typeof c.Disconnect === "function") c.Disconnect()
    },
  }
}

module.exports = { CONTRACT_ID, JOBS_RPC, TRACK_LIMIT, createSwarm, fingerprint, jsonOutput, nodeBlockedReason }
