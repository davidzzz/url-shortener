import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/adapters/http/app";
import { InMemoryLinkRepository } from "../src/adapters/repositories/inMemoryLinkRepository";
import { StorageUnavailableError } from "../src/domain/errors";

describe("Processing-Time Header", () => {
  it("[NFR-2] includes elapsed microseconds on success, redirect, and client errors", async () => {
    const repository = new InMemoryLinkRepository();
    await repository.insert({
      code: "K7M9P2X",
      longUrl: "https://example.com",
      createdAt: "2026-12-14T05:54:30.151Z",
      expiresAt: "2026-12-15T06:54:30.151Z",
      clickCount: 0,
      lastAccessedAt: null,
    });
    const app = createApp(repository, {
      now: () => new Date("2026-12-14T06:54:30.151Z"),
    });

    const created = await request(app).post("/links").send({ long_url: "https://example.org" });
    const redirected = await request(app).get("/s/K7M9P2X");
    const invalid = await request(app).post("/links").send({ long_url: "ftp://example.org" });
    const missing = await request(app).get("/stats/UNKNOWN");
    const unmatched = await request(app).get("/unmatched");

    expect(created.status).toBe(201);
    expect(redirected.status).toBe(302);
    expect(invalid.status).toBe(400);
    expect(missing.status).toBe(404);
    expect(unmatched.status).toBe(404);
    [created, redirected, invalid, missing, unmatched].forEach(expectProcessingTimeHeader);
  });

  it("[NFR-2] includes elapsed microseconds on malformed, storage, and unexpected server errors", async () => {
    const malformedApp = createApp(new InMemoryLinkRepository());
    const malformed = await request(malformedApp)
      .post("/links")
      .set("Content-Type", "application/json")
      .send('{"long_url":');

    const unavailableRepository = new InMemoryLinkRepository();
    vi.spyOn(unavailableRepository, "insert").mockRejectedValue(new StorageUnavailableError());
    const unavailable = await request(createApp(unavailableRepository))
      .post("/links")
      .send({ long_url: "https://example.org" });

    const failingRepository = new InMemoryLinkRepository();
    vi.spyOn(failingRepository, "insert").mockRejectedValue(new Error("private store detail"));
    const internalError = await request(createApp(failingRepository))
      .post("/links")
      .send({ long_url: "https://example.org" });

    expect(malformed.status).toBe(400);
    expect(unavailable.status).toBe(503);
    expect(internalError.status).toBe(500);
    expect(internalError.body.error.message).toBe("Internal server error");
    [malformed, unavailable, internalError].forEach(expectProcessingTimeHeader);
  });
});

function expectProcessingTimeHeader(response: { headers: Record<string, string | undefined> }): void {
  const header = response.headers["x-processing-time-micros"];
  expect(header).toMatch(/^[0-9]+$/);
  if (typeof header === "string") {
    expect(BigInt(header)).toBeGreaterThanOrEqual(0n);
  }
}
