// Calls this plugin's server RPCs through Server.RpcAsync. `POST /api/rpc/<id>/<method>` answers `{ output }`; a
// failure is an RpcError body `{ _tag, type, message, data }`. Host-free: the window half passes its Server service.
"use strict"

function failure(response) {
  const json = response && response.json
  const body = json && typeof json === "object" ? json : {}
  const status = response ? response.status : 0
  const message = (typeof body.message === "string" && body.message) ||
    (response && typeof response.error === "string" && response.error) ||
    (response && typeof response.text === "string" && response.text.trim()) ||
    (status ? "UnexpectedStatus: " + status : "The server did not answer.")
  const error = new Error(message)
  error.name = (typeof body.type === "string" && body.type) || (typeof body._tag === "string" && body._tag) || "Error"
  if (typeof body.type === "string") error.type = body.type
  else if (typeof body._tag === "string") error.type = body._tag
  error.status = status
  error.data = body.data
  if (!status && refused(message)) error.outOfReach = true
  return error
}

/** In a chat on another machine Desktop runs that machine's copy of this plugin and lets it reach only its own
 * server. The refusal comes before anything is sent: the server is out of this copy's reach, not broken. */
const refused = (message) => /^Remote plugin cannot target/.test(message)

/** `call(method, input, { server, directory })` resolves to the method's output; a failure throws. */
function createRpc(Server, rpcId) {
  return async function call(method, input, options) {
    if (!Server || typeof Server.RpcAsync !== "function") throw new Error("The server RPC is unavailable in this window.")
    const opts = {}
    if (options && options.directory) opts.directory = options.directory
    if (options && options.server) opts.server = options.server
    const response = await Server.RpcAsync(rpcId, method, input, opts)
    if (!response || !response.ok) throw failure(response)
    const json = response.json
    return json && typeof json === "object" && Object.prototype.hasOwnProperty.call(json, "output") ? json.output : json
  }
}

module.exports = { createRpc, failure, refused }
