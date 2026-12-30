// Windows Desktop 2.6.6 only. Refuse unreviewed binaries before starting a process.
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const exe = process.env.AUTOMATIONS_OFFSCREEN_EXE
const hash = file => createHash("sha256").update(readFileSync(file)).digest("hex")
const builds = {
  "03133456be9031ada603d87f7870cfbf937683bb932ed18cd2a9184672f1469c": "f03a099f7c0edc8242440ab5b764c938c85ce4c3fea2c651c099d6eb81fd13d9",
  // The 2.6.6 rebuild with the Voice buttons.
  "60ef79749463a6bb61c1deefbd6e1e5544b7af9191ae92f162cf9231b76180b7": "41c1d75a16f2c2c80c319d478ac10bde4502b7ff1fd9852f75d5d7fab21c1bda",
}
if (process.platform !== "win32" || !exe || !builds[hash(exe)] || builds[hash(exe)] !== hash(exe.replace(/\.exe$/i, ".dll"))) {
  throw Error("Set AUTOMATIONS_OFFSCREEN_EXE to the reviewed Desktop 2.6.6 off-screen build")
}
const output = resolve(process.argv[2])
mkdirSync(output, { recursive: true })
// Logical coordinates in the fixed 1160x900 synthetic scene, never the system pointer.
const hovers = {
  hover: ["Export automations", 947, 121],
  importHover: ["Import automations", 979, 121],
  rowHover: ["Actions for Water plants", 1124, 247],
  backHover: ["Back", 495, 115, "row:local:aut_0"],
  menuHover: ["Automation actions", 1132, 115, "row:local:aut_0"],
  promptHover: ["Show prompt source", 1128, 211, "row:local:aut_0"],
  renderedHover: ["Render prompt as Markdown", 1128, 211, "row:local:aut_0"],
  formHover: ["Back", 495, 115, "new-task"],
}
const cases = { ...Object.fromEntries(Object.entries(hovers).map(([name, spec]) => [name, spec[0]])),
  failed: "Draft a fix in a new chat", running: "Water plants is running", code: "Arguments", shell: "echo sample", longprompt: "Step 60: check bed 60.", populated: "Last run failed", remote: "Water plants", refused: "could not be reached", remoteempty: "No automations for this session", remoteerror: "Laptop is restarting", narrow: "Water plants", empty: "No automations for this session",
  loading: "Loading automations", error: "Sample server offline", detail: "Check soil", runs: "Run 2 conversation", create: "New automation",
  editChild: "Reviewer", duplicateChild: "Reviewer",
  deleteConfirm: "Delete automation?", deleteCleanup: "Automation deleted",
  deleteParent: "parent chat created on import", deleteParentResult: "Parent chat kept.",
  editSeconds: "Seconds", editUnsupported: "which this form cannot show",
  editOnce: "Shown in UTC", editRelative: "its due time is not known" }
for (const arg of process.argv.slice(3)) {
  const [state, theme = "dark"] = arg.split(":")
  if (!Object.hasOwn(cases, state) || !["light", "dark"].includes(theme)) throw Error("Unknown capture case")
  const root = mkdtempSync(join(tmpdir(), "automations-preview-"))
  try {
    const plugins = join(root, "plugins")
    const dir = join(plugins, "opencode-scheduled")
    cpSync(new URL("../gui/", import.meta.url), dir, { recursive: true })
    const driver = join(plugins, "zz-capture")
    mkdirSync(driver)
    writeFileSync(join(driver, "plugin.toml"), 'id = "zz-capture"\nname = "Capture"\nversion = "0.1.0"\ncontract = "1.22"\n')
    writeFileSync(join(driver, "init.js"), `module.exports = require("@opencode/plugin").defineWindow(ctx => {
      ctx.GetService("Commands").Run("opencode-scheduled.open")
    })`)
    const init = join(dir, "init.js")
    const src = readFileSync(init, "utf8")
    const anchor = "  const editors = {}"
    if (!src.includes(anchor)) throw Error("Update preview service injection")
    const rows = ["Water plants", "Prepare weekly inventory", "Review delivery dates"].map((name, i) => ({
      id: `aut_${i}`, name, status: ["active", "paused", "done"][i], runCount: 0,
      action: { type: "prompt", prompt: "Check soil moisture and report dry beds." },
      trigger: { type: "cron", cron: "0 9 * * *" }, time: { created: 1797000000000, updated: 1797000000000 },
    }))
    if (state === "code") {
      rows[0].action = { type: "code", code: "return 42", args: { count: 3 } }
      rows[0].expires = 1893456000000
    }
    if (state === "running") rows[0].running = true
    if (state === "failed") Object.assign(rows[0], { directory: "/garden", lastOutcome: "failed", lastOutput: "Soil sensor offline", runCount: 1, lastRunAt: 1797000060000 })
    if (state === "populated" || state === "narrow") Object.assign(rows[0], { lastOutcome: "failed", nextDueAt: Date.now() + 7300000 })
    if (state === "longprompt") rows[0].action.prompt = Array.from({ length: 60 }, (_, i) => `Step ${i + 1}: check bed ${i + 1}.`).join("\n\n")
    // The Edit form through the row menu: a 90-second interval, and one the form cannot show after a refused save.
    const child = state === "editChild" || state === "duplicateChild"
    const edit = child || ["editSeconds", "editUnsupported", "editOnce", "editRelative"].includes(state)
    if (edit) rows[0].trigger = state === "editOnce" ? { type: "at", at: "2027-10-27T13:00:00Z", tz: "America/New_York" }
      : state === "editRelative" ? { type: "at", at: "in 6 hours", tz: "America/New_York" }
      : { type: "every", every: state === "editSeconds" ? "90 seconds" : "2 weeks" }
    if (edit) rows[0].action = { type: "prompt", prompt: "Water the raised beds." }
    if (child || state.startsWith("deleteParent")) {
      rows[0].trigger = { type: "every", every: "1 hour" }
      rows[0].action.to = { subagent: "Reviewer", model: "demo/rose#fast" }
    }
    if (state === "shell") rows[0].action = { type: "shell", command: "echo sample" }
    if (state === "runs") Object.assign(rows[0], { lastRunAt: 1797000060000, lastOutcome: "fired", runCount: 2 })
    if (state === "runs") {
      // Open the detail on its Runs tab (the copy only; the source is unchanged).
      const stateFile = join(dir, "lib", "state.js")
      writeFileSync(stateFile, readFileSync(stateFile, "utf8").replaceAll('surface.tab = "details"', 'surface.tab = "runs"'))
    }
    const deleting = state.startsWith("delete")
    if (deleting) rows.length = 1
    const response = state === "loading" ? "return new Promise(() => {})" :
      state === "remoteerror" ? "return {ok:false, status:503, json:{message:'Laptop is restarting'}}" :
      state === "error" ? "throw Error('Sample server offline')" :
      `return {ok:true, json:${JSON.stringify(state === "empty" || state === "remoteempty" ? [] : rows)}.map(row => Object.assign(row, {sessionID:chat.id}))}`
    writeFileSync(init, src.replace(anchor, `
  const chat = services.Sessions.Routed()
  ${deleting ? `
  let removed = false
  let data = {owned: JSON.stringify({["local\\0aut_0"]:chat.id})}
  services.Store = {Value:()=>({Get:()=>data,Set:v=>{data=v}})}
  services.Menu = {OpenAsync:async()=>"delete"}
  ${["deleteCleanup","deleteParentResult"].includes(state) ? "services.Dialog = {ConfirmAsync:async()=>true}" : ""}` : ""}
  // remote: a chat on another machine, where Desktop refuses this copy every server but its own.
  const own = ${JSON.stringify({ remote: "lab", remoteempty: "lab", remoteerror: "lab", refused: "gone" }[state] || "local")}
  services.Servers = {List: () => [{key:"local",name:"Desk",isLocal:true,state:"ready"}${["remote", "refused", "remoteempty", "remoteerror"].includes(state) ? ',{key:"lab",name:"Laptop",isLocal:false,state:"ready",current:true}' : ""}]}
  services.Server = { RequestAsync: async (method,path,body,opts) => {
    if (own !== "local" && opts.server !== own) return {ok:false, status:0, error:'Remote plugin cannot target server "' + opts.server + '"'}
    ${deleting ? `
    if (path.startsWith("/api/session?")) return {ok:true,json:[]}
    if (method === "DELETE" && path.includes("aut_0")) { removed=true; return {ok:true,json:{}} }
    if (method === "DELETE") return {ok:false,status:503}
    if (removed) return {ok:true,json:[]}` : ""}
    if (method === "GET" && path.startsWith("/api/session/") && path.includes("/message")) return {ok:true, json:{data:[
      {type:"user", text:"Check soil moisture and report dry beds.", time:{created:1797000060000}},
      {type:"assistant", content:[{type:"text", text:"Beds **2** and **5** are dry. The others are fine."}], time:{created:1797000061000}}]}}
    if (method !== "GET" || path !== "/api/experimental/automation") throw Error("Offline sample")
    ${response}
  }, RpcAsync: async () => ({ok:true,json:{output:{path:"demo"}}}) }
  services.Contracts = null
  ${edit ? `services.Menu = {OpenAsync: async () => "${state === "duplicateChild" ? "duplicate" : "edit"}"}` : ""}
  services.Sessions = {Routed: () => ({id:chat.id, server:own === "local" ? "local" : "lab"}), Get: () => null}
  ${anchor}`))
    const env = { OPENCODE_NO_LOCAL_SERVER: "1", OPENCODE_DISABLE_AUTOUPDATE: "1", RUNE_DIRS_ROOT: root }
    for (const k of ["SystemRoot", "WINDIR", "PATH", "COMSPEC"]) env[k] = process.env[k]
    for (const k of ["HOME", "USERPROFILE", "TEMP", "TMP", "APPDATA", "LOCALAPPDATA", "OPENCODE_CONFIG_DIR",
      "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME"]) env[k] = root
    const name = `${state}-${theme}`
    const tree = join(root, "tree.json")
    const args = ["--snap", join(output, `${name}.png`), "--theme", theme, "--size",
      state === "narrow" || child ? "820x850" : "1160x900", "--plugin-dir", plugins, "--scene", "streaming",
      "--at", "2", "--tree", tree]
    const hover = hovers[state]
    const detail = ["detail", "code", "shell", "failed", "runs", "longprompt"].includes(state)
    if (hover || detail || edit || deleting || state === "create") {
      const script = join(root, "click.json")
      const events = []
      const key = hover ? hover[3] : detail ? "row:local:aut_0" : edit || deleting ? "row-menu:local:aut_0" : "new-task"
      if (key) events.push({ t: 0.5, type: "click", key })
      if (state === "editUnsupported" || state === "editRelative") events.push({ t: 1, type: "click", key: "form-submit" })
      if (state === "renderedHover") events.push({ t: 0.8, type: "click", key: "prompt-toggle" })
      if (state === "longprompt") events.push({ t: 1, type: "scroll", x: 800, y: 400, dy: -5000 })
      if (hover) events.push({ t: 1, type: "move", x: hover[1], y: hover[2] })
      writeFileSync(script, JSON.stringify(events))
      args.push("--script", script)
    }
    const r = spawnSync(exe, args, { env, cwd: root, windowsHide: true, timeout: 30000, encoding: "utf8" })
    if (r.status !== 0) throw r.error || Error(r.stderr.slice(-800))
    const drawn = readFileSync(tree, "utf8")
    // A hover case passes only when the host draws the tooltip; the accessible label alone is always in the tree.
    if (hover && JSON.parse(drawn).tooltip?.text !== hover[0]) throw Error(`${name}: no "${hover[0]}" tooltip at ${hover[1]},${hover[2]}`)
    if (!drawn.includes(cases[state]) || drawn.includes("Stopped drawing")) {
      console.error(r.stderr.slice(-1000), drawn.match(/.{0,20}(?:error|Stopped drawing|utomations).{0,100}/gi)?.slice(-8))
      throw Error(`${name}: missing ${cases[state]} or draw failure`)
    }
    console.log(name, cases[state])
  } finally {
    rmSync(root, { force: true, recursive: true, maxRetries: 3 })
  }
}
