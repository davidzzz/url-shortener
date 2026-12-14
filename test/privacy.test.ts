import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/adapters/http/app";
import { InMemoryLinkRepository } from "../src/adapters/repositories/inMemoryLinkRepository";

describe("Request Privacy", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("[NFR-1] never persists or logs request identifiers and sensitive headers", async () => {
    const repository = new InMemoryLinkRepository();
    const app = createApp(repository, {
      publicBaseUrl: "https://short.example.com",
      now: () => new Date("2026-12-14T06:54:30.151Z"),
    });
    const stdoutWrite = vi.spyOn(process.stdout, "write");
    const stderrWrite = vi.spyOn(process.stderr, "write");

    const created = await request(app)
      .post("/links")
      .set("X-Forwarded-For", "198.51.100.42")
      .set("X-Real-IP", "198.51.100.42")
      .set("Forwarded", "for=198.51.100.42;proto=https")
      .set("User-Agent", "private-agent")
      .set("Cookie", "session=private-cookie")
      .send({ long_url: "https://example.com/path?token=private-token" });

    expect(created.status).toBe(201);
    const code: unknown = created.body.code;
    expect(typeof code).toBe("string");
    if (typeof code !== "string") throw new Error("Create response did not contain a code");

    const stored = await repository.getByCode(code);
    expect(stored).not.toBeNull();
    expect(Object.keys(stored ?? {})).toEqual([
      "code",
      "longUrl",
      "createdAt",
      "expiresAt",
      "clickCount",
      "lastAccessedAt",
    ]);
    expect(JSON.stringify(stored)).not.toContain("198.51.100.42");
    expect(JSON.stringify(stored)).not.toContain("private-agent");
    expect(JSON.stringify(stored)).not.toContain("private-cookie");

    await request(app)
      .get(`/s/${code}`)
      .set("X-Forwarded-For", "198.51.100.42")
      .set("User-Agent", "private-agent")
      .set("Cookie", "session=private-cookie");
    await request(app)
      .get(`/stats/${code}`)
      .set("Forwarded", "for=198.51.100.42")
      .set("User-Agent", "private-agent")
      .set("Cookie", "session=private-cookie");
    await request(app)
      .get("/s/UNKNOWN")
      .set("X-Real-IP", "198.51.100.42")
      .set("Cookie", "session=private-cookie");

    expect(stdoutWrite).not.toHaveBeenCalled();
    expect(stderrWrite).not.toHaveBeenCalled();
  });
});
