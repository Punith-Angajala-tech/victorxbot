import { describe, expect, it } from "vitest";
import { importWithRecovery, isChunkLoadError } from "@/lib/chunk-reload";

describe("stale page-part recovery", () => {
  it("recognises the failed dynamic import errors browsers report after an update", () => {
    expect(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: /entry.tsx"))).toBe(true);
    expect(isChunkLoadError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError(new Error("Account ID or password is incorrect"))).toBe(false);
  });

  it("retries a failed page-part load once before giving up", async () => {
    let calls = 0;
    const value = await importWithRecovery(async () => {
      calls += 1;
      if (calls === 1) throw new TypeError("Failed to fetch dynamically imported module: x");
      return "ok";
    });
    expect(value).toBe("ok");
    expect(calls).toBe(2);
  });

  it("does not swallow ordinary errors", async () => {
    await expect(importWithRecovery(async () => { throw new Error("boom"); })).rejects.toThrow("boom");
  });
});
