import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryLinkRepository } from "../src/adapters/repositories/inMemoryLinkRepository";
import { EXPIRATION_SWEEP_INTERVAL_MS, startExpirationSweep } from "../src/services/expirationSweep";

describe("Sweep Expiration", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("[FR-10] sweeps expired records once per 60 seconds and preserves active records", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T06:54:30.151Z"));
    const repository = new InMemoryLinkRepository();
    await repository.insert(linkRecord("EXPIRED", "2026-12-14T06:54:30.150Z"));
    await repository.insert(linkRecord("ACTIVE", "2026-12-15T06:54:30.151Z"));
    const stop = startExpirationSweep(repository);
    try {
      await vi.advanceTimersByTimeAsync(EXPIRATION_SWEEP_INTERVAL_MS - 1);
      expect(await repository.getByCode("EXPIRED")).not.toBeNull();

      await vi.advanceTimersByTimeAsync(1);
      expect(await repository.getByCode("EXPIRED")).toBeNull();
      expect(await repository.getByCode("ACTIVE")).not.toBeNull();
    } finally {
      stop();
    }
  });
});

function linkRecord(code: string, expiresAt: string) {
  return {
    code,
    longUrl: "https://example.com",
    createdAt: "2026-12-13T06:54:30.151Z",
    expiresAt,
    clickCount: 0,
    lastAccessedAt: null,
  };
}
