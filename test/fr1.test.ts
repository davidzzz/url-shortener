import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/adapters/http/app";
import { InMemoryLinkRepository } from "../src/adapters/repositories/inMemoryLinkRepository";
import { StorageUnavailableError } from "../src/domain/errors";
import { LinkRecord } from "../src/domain/link";
import { LinkRepository } from "../src/domain/repository";

describe("FR-1 Create Short Link", () => {
  it("creates a link with the default 24-hour TTL and response shape", async () => {
    const repository = new InMemoryLinkRepository();
    const now = new Date("2026-12-14T06:54:30.151Z");
    const app = createApp(repository, {
      publicBaseUrl: "https://short.example.com",
      now: () => now,
    });

    const response = await request(app)
      .post("/links")
      .send({ long_url: "https://example.com/docs/spec" });

    expect(response.status).toBe(201);
    expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
    expect(response.body).toEqual({
      code: expect.stringMatching(/^.{7}$/),
      short_url: `https://short.example.com/s/${response.body.code}`,
      long_url: "https://example.com/docs/spec",
      created_at: now.toISOString(),
      expires_at: "2026-12-15T06:54:30.151Z",
    });

    const stored = await repository.getByCode(response.body.code);
    expect(stored).toMatchObject({
      code: response.body.code,
      longUrl: "https://example.com/docs/spec",
      createdAt: now.toISOString(),
      expiresAt: "2026-12-15T06:54:30.151Z",
      clickCount: 0,
      lastAccessedAt: null,
    });
  });

  it("rejects a non-http URL and does not persist", async () => {
    const repository = new InMemoryLinkRepository();
    const app = createApp(repository);

    const response = await request(app).post("/links").send({ long_url: "javascript:alert(1)" });

    expect(response.status).toBe(400);
    expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
    expect(response.body.error.code).toBe("INVALID_INPUT");
  });

  it("returns 503 when storage is unavailable", async () => {
    const repository = unavailableRepository();
    const app = createApp(repository);

    const response = await request(app).post("/links").send({ long_url: "http://example.com" });

    expect(response.status).toBe(503);
    expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
    expect(response.body.error.code).toBe("STORAGE_UNAVAILABLE");
  });
});

function unavailableRepository(): LinkRepository {
  return {
    async insert(_record: LinkRecord): Promise<void> {
      throw new StorageUnavailableError();
    },
    async getByCode(_code: string): Promise<LinkRecord | null> {
      return null;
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
