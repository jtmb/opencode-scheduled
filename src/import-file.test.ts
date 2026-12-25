import { expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readImportFile } from "./import-file"
import { AUTOMATIONS_FILE_MAX_BYTES, exportAutomations } from "./transfer"

test("the local import reader returns parsed exports only and bounds file size", async () => {
  const dir = await mkdtemp(join(tmpdir(), "automation-import-"))
  try {
    const path = join(dir, "sample.json")
    expect((await readImportFile("sample.json")).ok).toBe(false)
    expect((await readImportFile(path)).ok).toBe(false)
    await writeFile(path, "synthetic-private-text")
    const bad = await readImportFile(path)
    expect(bad.ok).toBe(false)
    expect(JSON.stringify(bad)).not.toContain("synthetic-private-text")
    await writeFile(path, exportAutomations([]).padEnd(AUTOMATIONS_FILE_MAX_BYTES))
    expect(await readImportFile(path)).toMatchObject({ ok: true, items: [] })
    await writeFile(path, " ", { flag: "a" })
    expect(await readImportFile(path)).toMatchObject({ ok: false, error: "The file is larger than 5 MB." })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
