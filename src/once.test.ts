import { afterEach, describe, expect, test } from "bun:test"
import { buildTrigger, seedOnce, wallTimeIn } from "./gui-helpers"

// Audit card my3zl0d0-58-vr1j59. Desktop's script engine has no time zone data, so the form must not fall back to
// the window's clock: it shows the instant in UTC with an explicit "Z", which the host reads as UTC.
const realIntl = globalThis.Intl
afterEach(() => {
  globalThis.Intl = realIntl
})
const draft = (onceAt: string, tz: string, onceSeed?: ReturnType<typeof seedOnce>) =>
  buildTrigger({ mode: "once", onceAt, everyN: "1", everyUnit: "hours", cron: "", tz, onceSeed })

describe("one-time triggers in the edit form", () => {
  test("with time zone data the instant is shown in the task's zone across both offset changes", () => {
    expect(wallTimeIn(Date.parse("2027-10-30T08:00:00Z"), "Europe/London")).toBe("2027-10-30T09:00")
    expect(wallTimeIn(Date.parse("2027-11-01T09:00:00Z"), "Europe/London")).toBe("2027-11-01T09:00")
    expect(wallTimeIn(Date.parse("2027-10-27T13:00:00Z"), "America/New_York")).toBe("2027-10-27T09:00")
    expect(wallTimeIn(Date.parse("2027-11-08T14:00:00Z"), "America/New_York")).toBe("2027-11-08T09:00")
  })

  test("without time zone data the instant is shown in UTC with a Z, and a Z time saves as that instant", () => {
    ;(globalThis as { Intl?: unknown }).Intl = undefined
    const seed = seedOnce("2027-10-27T13:00:00Z", "America/New_York", undefined, 0)
    expect(seed.shown).toBe("2027-10-27T13:00Z")
    expect(draft(seed.shown, "America/New_York", seed)).toEqual({ ok: true, trigger: { type: "at", at: "2027-10-27T13:00:00Z", tz: "America/New_York" } })
    const moved = draft("2027-10-27T14:30Z", "America/New_York", seed)
    expect(moved.ok && Date.parse(moved.trigger.at!)).toBe(Date.parse("2027-10-27T14:30:00Z"))
  })

  test("an invalid zone also falls back to UTC instead of the window's clock", () => {
    expect(wallTimeIn(0, "Not/AZone")).toBeUndefined()
    expect(seedOnce("2027-10-27T13:00:00Z", "Not/AZone", undefined, 0).shown).toBe("2027-10-27T13:00Z")
  })

  test("a changed zone sends the shown wall time in the new zone, not the stored instant", () => {
    const seed = seedOnce("2027-10-27T13:00:00Z", "America/New_York", undefined, 0)
    expect(draft(seed.shown, "Europe/London", seed)).toEqual({ ok: true, trigger: { type: "at", at: "2027-10-27T09:00", tz: "Europe/London" } })
  })

  test("a relative time without a known due time is refused until a time is chosen", () => {
    const seed = seedOnce("in 6 hours", "America/New_York", undefined, Date.parse("2026-12-26T12:00:00Z"))
    expect(seed.unsupported).toBe("in 6 hours")
    const refused = draft(seed.shown, "America/New_York", seed)
    expect(refused.ok).toBe(false)
    expect(draft("2027-01-02T09:00", "America/New_York", seed)).toEqual({ ok: true, trigger: { type: "at", at: "2027-01-02T09:00", tz: "America/New_York" } })
  })
})
