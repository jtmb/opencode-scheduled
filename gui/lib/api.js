// The built-in OpenCode automation, session, model and project HTTP endpoints, called by the Automations window half
// through Server.RequestAsync on any connected server. Host-free: tests pass a fake Server service.
//
// The legacy 2.5 GUI used `ctx.servers.get(id).client.experimental.automation.*` and `client.session.*` in the
// renderer. OpenCode 2.6's window has no SDK clients; Server.RequestAsync is its supported per-server HTTP route and
// reaches the same endpoints the SDK called.
"use strict"

const { failure, refused } = require("./rpc")

const enc = (value) => encodeURIComponent(String(value))

function unwrapData(json) {
  return json && typeof json === "object" && json.data !== undefined ? json.data : json
}

function query(params) {
  const parts = []
  for (const key of Object.keys(params || {})) {
    const value = params[key]
    if (value === undefined || value === null || value === "") continue
    parts.push(enc(key) + "=" + enc(value))
  }
  return parts.length ? "?" + parts.join("&") : ""
}

function createApi(Server, options) {
  const settings = options || {}
  const timeout = typeof settings.timeout === "number" ? settings.timeout : 30

  async function request(method, path, body, server, directory) {
    if (!Server || typeof Server.RequestAsync !== "function") throw new Error("The server is unavailable in this window.")
    const opts = { timeout: timeout }
    if (server) opts.server = server
    if (directory) opts.directory = directory
    let response
    try {
      response = await Server.RequestAsync(method, path, body, opts)
    } catch (error) {
      if (error && typeof error.message === "string" && error.status === undefined) error.status = 0
      if (error && !error.status && refused(String(error.message))) error.outOfReach = true
      throw error
    }
    if (!response || !response.ok) throw failure(response)
    return response
  }

  function base(server) {
    return server || undefined
  }

  return {
    async automationList(server) {
      const response = await request("GET", "/api/experimental/automation", undefined, base(server))
      const json = response.json
      if (Array.isArray(json)) return json
      return Array.isArray(json && json.data) ? json.data : []
    },
    async automationCreate(server, payload) {
      const response = await request("POST", "/api/experimental/automation", payload, base(server))
      return unwrapData(response.json)
    },
    async automationDelete(server, automationID) {
      await request("DELETE", "/api/experimental/automation/" + enc(automationID), undefined, base(server))
    },
    async automationPause(server, automationID) {
      const response = await request("POST", "/api/experimental/automation/" + enc(automationID) + "/pause", undefined, base(server))
      return unwrapData(response.json)
    },
    async automationResume(server, automationID) {
      const response = await request("POST", "/api/experimental/automation/" + enc(automationID) + "/resume", undefined, base(server))
      return unwrapData(response.json)
    },
    async automationRun(server, automationID) {
      const response = await request("POST", "/api/experimental/automation/" + enc(automationID) + "/run", undefined, base(server))
      return unwrapData(response.json)
    },
    async sessionActive(server) {
      const response = await request("GET", "/api/session/active", undefined, base(server))
      const json = response.json
      if (json && typeof json === "object" && json.data && typeof json.data === "object") return json.data
      return json && typeof json === "object" ? json : {}
    },
    async sessionList(server, input) {
      const params = input || {}
      const response = await request(
        "GET",
        "/api/session" + query({ limit: params.limit, cursor: params.cursor, directory: params.directory }),
        undefined,
        base(server),
      )
      const json = response.json || {}
      return {
        data: Array.isArray(json.data) ? json.data : Array.isArray(json) ? json : [],
        cursor: json.cursor || {},
      }
    },
    async sessionGet(server, sessionID) {
      const response = await request("GET", "/api/session/" + enc(sessionID), undefined, base(server))
      return unwrapData(response.json)
    },
    async sessionCreate(server, input) {
      const response = await request("POST", "/api/session", input, base(server))
      return unwrapData(response.json)
    },
    async sessionRemove(server, sessionID) {
      await request("DELETE", "/api/session/" + enc(sessionID), undefined, base(server))
    },
    async sessionMessages(server, sessionID, input) {
      const params = input || {}
      const response = await request(
        "GET",
        "/api/session/" + enc(sessionID) + "/message" + query({ limit: params.limit, order: params.order, cursor: params.cursor }),
        undefined,
        base(server),
      )
      const json = response.json || {}
      return {
        data: Array.isArray(json.data) ? json.data : Array.isArray(json) ? json : [],
        cursor: json.cursor || {},
      }
    },
    async modelList(server, input) {
      const directory = input && input.directory
      const params = { types: "chat" }
      if (directory) params["location[directory]"] = directory
      const response = await request("GET", "/api/model" + query(params), undefined, base(server), directory)
      return response.json || { data: [] }
    },
    async projectList(server) {
      const response = await request("GET", "/api/project", undefined, base(server))
      const json = response.json
      return Array.isArray(json) ? json : Array.isArray(json && json.data) ? json.data : []
    },
    async projectUpdate(server, projectID, patch) {
      const response = await request("PATCH", "/api/project/" + enc(projectID), patch, base(server))
      return response.json
    },
  }
}

module.exports = { createApi, query }
