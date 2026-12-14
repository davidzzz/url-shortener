import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/adapters/http/app";
import { InMemoryLinkRepository } from "../src/adapters/repositories/inMemoryLinkRepository";

describe("FR-9 Link Statistics", () => {
  it("[FR-9][NFR-2] returns stats for an active link with null last access", async () => {
    const repository = new InMemoryLinkRepository();
    await repository.insert({
      code: "K7M9P2X",
      longUrl: "https://example.com/docs/spec",
      createdAt: "2026-12-14T05:54:30.151Z",
      expiresAt: "2026-12-15T06:54:30.151Z",
      clickCount: 0,
      lastAccessedAt: null,
    });
    const app = createApp(repository);

    const response = await request(app).get("/stats/K7M9P2X");

    expect(response.status).toBe(200);
    expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
    expect(response.body).toEqual({
      code: "K7M9P2X",
      long_url: "https://example.com/docs/spec",
      created_at: "2026-12-14T05:54:30.151Z",
      expires_at: "2026-12-15T06:54:30.151Z",
      click_count: 0,
      last_accessed_at: null,
    });
  });

  it("[FR-9][NFR-2] returns stats for an expired known link without changing it", async () => {
    const repository = new InMemoryLinkRepository();
    const record = {
      code: "K7M9P2X",
      longUrl: "https://example.com/docs/spec",
      createdAt: "2026-12-13T05:54:30.151Z",
      expiresAt: "2026-12-14T05:54:30.151Z",
      clickCount: 3,
      lastAccessedAt: "2026-12-14T05:50:30.151Z",
    };
    await repository.insert(record);
    const app = createApp(repository);

    const response = await request(app).get("/stats/K7M9P2X");

    expect(response.status).toBe(200);
    expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
    expect(response.body.click_count).toBe(3);
    expect(response.body.last_accessed_at).toBe(record.lastAccessedAt);
    expect(await repository.getByCode(record.code)).toEqual(record);
  });

  it("[FR-9][NFR-2] returns 404 for an unknown code", async () => {
    const repository = new InMemoryLinkRepository();
    const app = createApp(repository);

    const response = await request(app).get("/stats/UNKNOWN");

    expect(response.status).toBe(404);
    expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
    expect(response.body.error.code).toBe("NOT_FOUND");
  });
});
