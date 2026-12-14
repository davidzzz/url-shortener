import { createServer, get as httpGet } from "node:http";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/adapters/http/app";
import { closeServerGracefully } from "../src/adapters/http/gracefulShutdown";
import { InMemoryLinkRepository } from "../src/adapters/repositories/inMemoryLinkRepository";
import { LinkRecord } from "../src/domain/link";

const activeLink: LinkRecord = {
  code: "K7M9P2X",
  longUrl: "https://example.com/concurrent",
  createdAt: "2026-12-14T05:54:30.151Z",
  expiresAt: "2026-12-15T06:54:30.151Z",
  clickCount: 0,
  lastAccessedAt: null,
};

describe("Atomic Click Tracking", () => {
  it("[NFR-3] preserves every increment from concurrent redirects", async () => {
    const repository = new InMemoryLinkRepository();
    await repository.insert(activeLink);
    const app = createApp(repository, {
      now: () => new Date("2026-12-14T06:54:30.151Z"),
    });
    const concurrentRequests = 100;

    const responses = await Promise.all(
      Array.from({ length: concurrentRequests }, () => request(app).get("/s/K7M9P2X")),
    );

    expect(responses.every((response) => response.status === 302)).toBe(true);
    expect(await repository.getByCode(activeLink.code)).toMatchObject({
      clickCount: concurrentRequests,
      lastAccessedAt: "2026-12-14T06:54:30.151Z",
    });
  });

  it("[NFR-3] waits for an in-flight click update during graceful shutdown", async () => {
    const repository = new DelayedClickRepository();
    await repository.insert(activeLink);
    const app = createApp(repository, {
      now: () => new Date("2026-12-14T06:54:30.151Z"),
    });
    const server = createServer(app);
    await listen(server);
    let closing: Promise<void> | undefined;

    try {
      const redirect = getRedirectStatus(server);
      await repository.clickStarted;
      expect(await repository.getByCode(activeLink.code)).not.toBeNull();
      closing = closeServerGracefully(server);
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(server.listening).toBe(false);

      repository.completeClick();
      expect(await redirect).toBe(302);
      await closing;
      expect(await repository.getByCode(activeLink.code)).toMatchObject({ clickCount: 1 });
    } finally {
      repository.completeClick();
      if (closing) await closing;
      else if (server.listening) await closeServerGracefully(server);
    }
  });
});

class DelayedClickRepository extends InMemoryLinkRepository {
  private signalClickStarted: () => void = () => undefined;
  private releaseClick: () => void = () => undefined;
  readonly clickStarted = new Promise<void>((resolve) => {
    this.signalClickStarted = resolve;
  });
  private readonly clickGate = new Promise<void>((resolve) => {
    this.releaseClick = resolve;
  });

  completeClick(): void {
    this.releaseClick();
  }

  override async recordClick(code: string, increment: number, accessedAt: string): Promise<boolean> {
    this.signalClickStarted();
    await this.clickGate;
    return super.recordClick(code, increment, accessedAt);
  }
}

function listen(server: ReturnType<typeof createServer>): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, resolve);
  });
}

function getRedirectStatus(server: ReturnType<typeof createServer>): Promise<number> {
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Server has no TCP address");
  return new Promise((resolve, reject) => {
    const request = httpGet(
      { hostname: "127.0.0.1", port: address.port, path: "/s/K7M9P2X", agent: false },
      (response) => {
        response.resume();
        response.once("end", () => resolve(response.statusCode ?? 0));
      },
    );
    request.once("error", reject);
  });
}
