import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/adapters/http/app";
import { InMemoryLinkRepository } from "../src/adapters/repositories/inMemoryLinkRepository";
import { StorageUnavailableError } from "../src/domain/errors";
import { LinkRecord } from "../src/domain/link";
import { LinkRepository } from "../src/domain/repository";

describe("Link Statistics", () => {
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
      long_url: "https://example.com/docs/spec",
      created_at: "2026-12-14T05:54:30.151Z",
      expires_at: "2026-12-15T06:54:30.151Z",
      click_count: 0,
      last_accessed_at: null,
    });
  });

  it("[FR-5][NFR-2] normalizes stats lookup codes", async () => {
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

    const response = await request(app).get("/stats/k7-m9-p2x");

    expect(response.status).toBe(200);
    expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
    expect(response.body.long_url).toBe("https://example.com/docs/spec");
    expect(response.body).not.toHaveProperty("code");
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

  it("[FR-9][NFR-2] maps repository storage failure to 503", async () => {
    const repository = unavailableStatsRepository();
    const app = createApp(repository);

    const response = await request(app).get("/stats/K7M9P2X");

    expect(response.status).toBe(503);
    expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
    expect(response.body.error.code).toBe("STORAGE_UNAVAILABLE");
  });
});

function unavailableStatsRepository(): LinkRepository {
  return {
    async insert(_record: LinkRecord): Promise<void> {},
    async getByCode(_code: string): Promise<LinkRecord | null> {
      throw new StorageUnavailableError();
    },
    async recordClick(_code: string, _increment: number, _accessedAt: string): Promise<boolean> {
      return false;
    },
    async deleteExpired(_beforeIso: string): Promise<number> {
      return 0;
    },
    async deleteByCode(_code: string): Promise<boolean> {
      return false;
    },
  };
}
