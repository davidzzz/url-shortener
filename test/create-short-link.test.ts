import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/adapters/http/app";
import { InMemoryLinkRepository } from "../src/adapters/repositories/inMemoryLinkRepository";
import { DuplicateCodeError, StorageUnavailableError } from "../src/domain/errors";
import { LinkRecord } from "../src/domain/link";
import { LinkRepository } from "../src/domain/repository";
import { generateShortCode } from "../src/domain/shortCode";

vi.mock("../src/domain/shortCode", () => ({
  generateShortCode: vi.fn(),
}));

describe("Create Short Link", () => {
  beforeEach(() => {
    vi.mocked(generateShortCode).mockReset().mockReturnValue("K7M9P2X");
  });

  it("[FR-1][NFR-2] creates a link with the default 24-hour TTL and response shape", async () => {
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

  it("[FR-1][FR-3][NFR-2] rejects a non-http URL and does not persist", async () => {
    const repository = new InMemoryLinkRepository();
    const app = createApp(repository);

    const response = await request(app).post("/links").send({ long_url: "javascript:alert(1)" });

    expect(response.status).toBe(400);
    expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
    expect(response.body.error.code).toBe("INVALID_INPUT");
  });

  it.each([
    ["missing long_url", {}, "INVALID_INPUT"],
    ["empty long_url", { long_url: "" }, "INVALID_INPUT"],
    ["non-string long_url", { long_url: 123 }, "INVALID_INPUT"],
    ["over-length long_url", { long_url: `https://example.com/${"a".repeat(2049)}` }, "INVALID_INPUT"],
    ["unsupported URL scheme", { long_url: "ftp://example.com/file" }, "INVALID_INPUT"],
    ["unexpected body property", { long_url: "https://example.com", extra: true }, "INVALID_INPUT"],
  ])(
    "[FR-3][NFR-2] rejects %s and does not persist",
    async (_caseName, body, expectedCode) => {
      const { repository, insertCalls } = trackingRepository();
      const app = createApp(repository);

      const response = await request(app).post("/links").send(body);

      expect(response.status).toBe(400);
      expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
      expect(response.body.error.code).toBe(expectedCode);
      expect(insertCalls()).toBe(0);
    },
  );

  it("[FR-3][NFR-2] rejects malformed JSON and does not persist", async () => {
    const { repository, insertCalls } = trackingRepository();
    const app = createApp(repository);

    const response = await request(app)
      .post("/links")
      .set("Content-Type", "application/json")
      .send('{"long_url":');

    expect(response.status).toBe(400);
    expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
    expect(response.body.error.code).toBe("INVALID_INPUT");
    expect(insertCalls()).toBe(0);
  });

  it("[FR-1][FR-6][NFR-2] returns 503 when storage is unavailable", async () => {
    const repository = unavailableRepository();
    const app = createApp(repository);

    const response = await request(app).post("/links").send({ long_url: "http://example.com" });

    expect(response.status).toBe(503);
    expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
    expect(response.body.error.code).toBe("STORAGE_UNAVAILABLE");
  });

  it("[FR-6][NFR-2] retries a collision and creates the link on the next attempt", async () => {
    vi.mocked(generateShortCode)
      .mockReturnValueOnce("AAAAAAA")
      .mockReturnValueOnce("BBBBBBB");
    const { repository, successfulRecords, attempts } = collisionRepository(1);
    const app = createApp(repository);

    const response = await request(app)
      .post("/links")
      .send({ long_url: "https://example.com" });

    expect(response.status).toBe(201);
    expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
    expect(attempts()).toBe(2);
    expect(generateShortCode).toHaveBeenCalledTimes(2);
    expect(successfulRecords()).toHaveLength(1);
    expect(successfulRecords()[0]?.code).toBe("BBBBBBB");
  });

  it("[FR-6][NFR-2] returns 503 after three code collisions", async () => {
    vi.mocked(generateShortCode)
      .mockReturnValueOnce("AAAAAAA")
      .mockReturnValueOnce("BBBBBBB")
      .mockReturnValueOnce("CCCCCCC");
    const { repository, attempts } = collisionRepository(3);
    const app = createApp(repository);

    const response = await request(app)
      .post("/links")
      .send({ long_url: "https://example.com" });

    expect(response.status).toBe(503);
    expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
    expect(response.body.error.code).toBe("CODE_COLLISION_EXHAUSTED");
    expect(attempts()).toBe(3);
    expect(generateShortCode).toHaveBeenCalledTimes(3);
  });

  it("[FR-2][NFR-2] accepts custom TTL bounds", async () => {
    const now = new Date("2026-12-14T06:54:30.151Z");

    for (const ttlSeconds of [60, 2_592_000]) {
      const repository = new InMemoryLinkRepository();
      const app = createApp(repository, { now: () => now });
      const response = await request(app).post("/links").send({
        long_url: "https://example.com",
        ttl_seconds: ttlSeconds,
      });

      expect(response.status).toBe(201);
      expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
      expect(response.body.expires_at).toBe(
        new Date(now.getTime() + ttlSeconds * 1000).toISOString(),
      );
      expect(await repository.getByCode(response.body.code)).not.toBeNull();
    }
  });

  it.each([59, 2_592_001, 60.5, "60", null])(
    "[FR-2][NFR-2] rejects invalid ttl_seconds %p and does not persist",
    async (ttlSeconds) => {
      const { repository, insertCalls } = trackingRepository();
      const app = createApp(repository);

      const response = await request(app).post("/links").send({
        long_url: "https://example.com",
        ttl_seconds: ttlSeconds,
      });

      expect(response.status).toBe(400);
      expect(response.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
      expect(response.body.error.code).toBe("INVALID_INPUT");
      expect(insertCalls()).toBe(0);
    },
  );
});

function collisionRepository(collisions: number): {
  repository: LinkRepository;
  successfulRecords: () => LinkRecord[];
  attempts: () => number;
} {
  let insertAttempts = 0;
  const records: LinkRecord[] = [];
  const repository: LinkRepository = {
    async insert(record: LinkRecord): Promise<void> {
      insertAttempts++;
      if (insertAttempts <= collisions) throw new DuplicateCodeError(record.code);
      records.push(record);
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
  return {
    repository,
    successfulRecords: () => records,
    attempts: () => insertAttempts,
  };
}

function trackingRepository(): {
  repository: LinkRepository;
  insertCalls: () => number;
} {
  let calls = 0;
  const repository: LinkRepository = {
    async insert(_record: LinkRecord): Promise<void> {
      calls++;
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
  return { repository, insertCalls: () => calls };
}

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
