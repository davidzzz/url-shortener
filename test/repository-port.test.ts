import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/adapters/http/app";
import { AlternateLinkRepository } from "../src/adapters/repositories/alternateLinkRepository";

describe("Swappable LinkRepository", () => {
  it("[FR-11][NFR-2] runs creation, click tracking, stats, and lazy expiry through an alternate adapter", async () => {
    const repository = new AlternateLinkRepository();
    let now = new Date("2026-12-14T06:54:30.151Z");
    const app = createApp(repository, {
      publicBaseUrl: "https://short.example.com",
      now: () => now,
    });

    const created = await request(app).post("/links").send({
      long_url: "https://example.com/swappable",
      ttl_seconds: 60,
    });
    expect(created.status).toBe(201);
    expect(created.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
    const code: unknown = created.body.code;
    expect(typeof code).toBe("string");
    if (typeof code !== "string") throw new Error("Create response did not contain a code");

    const redirected = await request(app).get(`/s/${code}`);
    expect(redirected.status).toBe(302);
    expect(redirected.headers.location).toBe("https://example.com/swappable");
    expect(redirected.headers["x-processing-time-micros"]).toMatch(/^\d+$/);

    const stats = await request(app).get(`/stats/${code}`);
    expect(stats.status).toBe(200);
    expect(stats.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
    expect(stats.body.click_count).toBe(1);
    expect(stats.body.last_accessed_at).toBe(now.toISOString());

    now = new Date(now.getTime() + 60_000);
    const expiredRedirect = await request(app).get(`/s/${code}`);
    expect(expiredRedirect.status).toBe(404);
    expect(expiredRedirect.headers["x-processing-time-micros"]).toMatch(/^\d+$/);
    expect(await repository.getByCode(code)).toBeNull();
  });
});
