import { open, lstat } from "node:fs/promises"
import { isAbsolute } from "node:path"
import { AUTOMATIONS_FILE_MAX_BYTES, parseAutomationsFile, type ParsedFile } from "./transfer"

/** Return only parsed export fields, never the picked file or a parser's input excerpt. */
export async function readImportFile(path: string): Promise<ParsedFile> {
  const invalid = { ok: false, error: "Choose a regular Automations export (.json)." } as const
  if (!isAbsolute(path) || !/\.json$/i.test(path)) return invalid
  try {
    if (!(await lstat(path)).isFile()) return invalid
    const file = await open(path, "r")
    try {
      const stat = await file.stat()
      if (!stat.isFile()) return invalid
      const limit = AUTOMATIONS_FILE_MAX_BYTES
      const tooLarge = { ok: false, error: "The file is larger than 5 MB." } as const
      if (stat.size > limit) return tooLarge
      // Bound the read even if the export grows after stat.
      const data = Buffer.alloc(limit + 1)
      let used = 0
      while (used <= limit) {
        const { bytesRead } = await file.read(data, used, data.length - used, used)
        if (!bytesRead) break
        used += bytesRead
      }
      if (used > limit) return tooLarge
      const result = parseAutomationsFile(new TextDecoder("utf-8", { fatal: true }).decode(data.subarray(0, used)))
      if (!result.ok && result.error.startsWith("The file is not valid JSON")) {
        return { ok: false, error: "The file is not valid JSON." }
      }
      return result
    } finally {
      await file.close()
    }
  } catch {
    return { ok: false, error: "Could not read the selected UTF-8 export." }
  }
}
