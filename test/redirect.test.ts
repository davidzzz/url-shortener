import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/adapters/http/app";
import { InMemoryLinkRepository } from "../src/adapters/repositories/inMemoryLinkRepository";
import { normalizeShortCode } from "../src/domain/normalizeShortCode";
import { LinkRecord } from "../src/domain/link";

describe("Link Redirect", () => {
  it("[FR-7][NFR-2] redirects an active link and records exactly one click", async () => {
    const repository = new InMemoryLinkRepository();
    const now = new Date("2026-12-14T06:54:30.151Z");
    const record: LinkRecord = {
      code: "K7M9P2X",
      longUrl: "https://example.com/docs/spec",
      createdAt: "2026-12-14T05:54:30.151Z",
      expiresAt: "2026-12-15T06:54:30.151Z",
      clickCount: 0,
      lastAccessedAt: null,
    };
    await repository.insert(record);
    const app = createApp(repository, { now: () => now });

    const response = await request(app).get("/s/K7M9P2X");

    expect(response.status).toBe(302);
    expect(response.headers.location).toBe(record.longUrl);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);

    const stored = await repository.getByCode(record.code);
    expect(stored).toMatchObject({
      clickCount: 1,
      lastAccessedAt: now.toISOString(),
    });
  });

  it("[FR-5][NFR-1] trims, removes separators, and uppercases short codes", () => {
    expect(normalizeShortCode("  k7-m9 p2x  ")).toBe("K7M9P2X");
  });

  it("[FR-5][NFR-2] normalizes redirect lookup codes", async () => {
    const repository = new InMemoryLinkRepository();
    await repository.insert({
      code: "K7M9P2X",
      longUrl: "https://example.com/docs/spec",
      createdAt: "2026-12-14T05:54:30.151Z",
      expiresAt: "2026-12-15T06:54:30.151Z",
      clickCount: 0,
      lastAccessedAt: null,
    });
    const app = createApp(repository, {
      now: () => new Date("2026-12-14T06:54:30.151Z"),
    });

    const response = await request(app).get("/s/k7-m9-p2x");

    expect(response.status).toBe(302);
    expect(response.headers.location).toBe("https://example.com/docs/spec");
    expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
  });

  it("[FR-8][FR-10][NFR-2] lazily expires a link at now without redirect or click recording", async () => {
    const repository = new InMemoryLinkRepository();
    const now = new Date("2026-12-14T06:54:30.151Z");
    await repository.insert({
      code: "K7M9P2X",
      longUrl: "https://example.com/docs/spec",
      createdAt: "2026-12-13T06:54:30.151Z",
      expiresAt: now.toISOString(),
      clickCount: 0,
      lastAccessedAt: null,
    });
    const app = createApp(repository, { now: () => now });

    const response = await request(app).get("/s/K7M9P2X");

    expect(response.status).toBe(404);
    expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
    expect(await repository.getByCode("K7M9P2X")).toBeNull();
  });

  it("[FR-8][NFR-2] returns 404 for an unknown code without a click increment", async () => {
    const repository = new InMemoryLinkRepository();
    const now = new Date("2026-12-14T06:54:30.151Z");
    const app = createApp(repository, { now: () => now });

    const response = await request(app).get("/s/UNKNOWN");

    expect(response.status).toBe(404);
    expect(response.headers.location).toBeUndefined();
    expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
    expect(await repository.getByCode("UNKNOWN")).toBeNull();
  });
});
