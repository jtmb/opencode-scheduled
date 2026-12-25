import { Plugin } from "@opencode/plugin"
import { withBuild } from "./build-id"
import { expandPath } from "./paths"
import { readImportFile } from "./import-file"
import { ScheduledRpc } from "./rpc"

function readPath(input: unknown): string {
  const value = (input as { path?: unknown } | undefined)?.path
  return typeof value === "string" ? value : ""
}

export default Plugin.define({
  id: "opencode-scheduled",
  setup: withBuild(async ctx => {
    let dispose: (() => void) | undefined
    try {
      const registration = await ctx.rpc.register(ScheduledRpc, {
        expandPath: async (input) => ({ path: expandPath(readPath(input)) }),
        readFile: async (input) => ({ parsed: JSON.stringify(await readImportFile(readPath(input))) }),
      })
      dispose = () => {
        void registration.dispose()
      }
    } catch (error) {
      console.warn("[scheduled] path expansion unavailable", error)
    }
    return () => {
      dispose?.()
    }
  }),
})
