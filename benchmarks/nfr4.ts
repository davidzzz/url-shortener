import assert from "node:assert/strict";
import { createServer, request as httpRequest, Agent, Server } from "node:http";
import { performance } from "node:perf_hooks";
import { createApp } from "../src/adapters/http/app";
import { InMemoryLinkRepository } from "../src/adapters/repositories/inMemoryLinkRepository";
import { LinkRecord } from "../src/domain/link";

const INITIAL_LINKS = 198_000;
const REQUESTS_PER_BATCH = 20;
const BATCH_INTERVAL_MS = 9;
const BATCH_COUNT = 1_000;
const ACTIVE_CODE = "K7M9P2X";
const LONG_URL = "https://target.example/path";

interface LoadResponse {
  status: number;
  latencyMs: number;
  body: string;
}

async function main(): Promise<void> {
  const memoryStart = process.memoryUsage().rss;
  const heapStart = process.memoryUsage().heapUsed;
  const repository = new InMemoryLinkRepository();
  const peakStoreRss = await seedCapacity(repository);
  const seededMemory = process.memoryUsage();
  const app = createApp(repository, {
    publicBaseUrl: "https://short.example.com",
    now: () => new Date("2026-12-14T06:54:30.151Z"),
  });
  const server = createServer(app);
  const agent = new Agent({ keepAlive: true, maxSockets: 32 });

  await listen(server);
  try {
    const port = getPort(server);
    await assertTargetIsReadable(port, agent);
    const result = await runMixedLoad(port, agent);
    await verifyCreatedLinks(repository, result.createdCodes);
    const storedActive = await repository.getByCode(ACTIVE_CODE);
    assert.equal(storedActive?.clickCount, 18_000);

    const memoryDeltaMb = (peakStoreRss - memoryStart) / 1_048_576;
    process.stdout.write(
      `${JSON.stringify({
        requestsPerSecond: result.requestsPerSecond,
        p50Ms: result.p50Ms,
        p95Ms: result.p95Ms,
        p99Ms: result.p99Ms,
        createdLinkCount: result.createdCodes.length,
        activeLinks: 200_000,
        storePeakRssDeltaMb: memoryDeltaMb,
        seededHeapDeltaMb: (seededMemory.heapUsed - heapStart) / 1_048_576,
        requestWindowSeconds: result.requestWindowSeconds,
        completedDurationSeconds: result.completedDurationSeconds,
      })}\n`,
    );
    assert.ok(result.requestsPerSecond >= 2_000, `RPS was ${result.requestsPerSecond}`);
    assert.ok(result.p50Ms <= 2, `p50 was ${result.p50Ms} ms`);
    assert.ok(result.p95Ms <= 10, `p95 was ${result.p95Ms} ms`);
    assert.ok(result.p99Ms <= 25, `p99 was ${result.p99Ms} ms`);
    assert.equal(INITIAL_LINKS + result.createdCodes.length, 200_000);
    assert.ok(memoryDeltaMb <= 80, `RSS delta was ${memoryDeltaMb.toFixed(1)} MB`);
  } finally {
    agent.destroy();
    await close(server);
  }
}

async function seedCapacity(repository: InMemoryLinkRepository): Promise<number> {
  let peakRss = process.memoryUsage().rss;
  for (let index = 0; index < INITIAL_LINKS; index++) {
    const code = index === 0 ? ACTIVE_CODE : `STORE${index.toString(36).toUpperCase()}`;
    await repository.insert(makeRecord(code));
    if (index % 1_000 === 0) peakRss = Math.max(peakRss, process.memoryUsage().rss);
  }
  return Math.max(peakRss, process.memoryUsage().rss);
}

function makeRecord(code: string): LinkRecord {
  return {
    code,
    longUrl: `${LONG_URL}/${code}`,
    createdAt: "2026-12-14T06:54:30.151Z",
    expiresAt: "2026-12-15T06:54:30.151Z",
    clickCount: 0,
    lastAccessedAt: null,
  };
}

async function assertTargetIsReadable(port: number, agent: Agent): Promise<void> {
  const response = await sendRequest(port, agent, "GET", `/stats/${ACTIVE_CODE}`);
  assert.equal(response.status, 200);
}

async function runMixedLoad(port: number, agent: Agent): Promise<{
  requestsPerSecond: number;
  requestWindowSeconds: number;
  completedDurationSeconds: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  createdCodes: string[];
}> {
  const latencies: number[] = [];
  const createdCodes: string[] = [];
  const start = performance.now();
  let finalBatchDispatchedAt = start;

  for (let batch = 0; batch < BATCH_COUNT; batch++) {
    const requests = Array.from(
      { length: REQUESTS_PER_BATCH },
      (_, index) =>
        index % 10 === 9
          ? sendRequest(port, agent, "POST", "/links", JSON.stringify({ long_url: LONG_URL }))
          : sendRequest(port, agent, "GET", `/s/${ACTIVE_CODE}`),
    );
    if (batch === BATCH_COUNT - 1) finalBatchDispatchedAt = performance.now();
    const responses = await Promise.all(requests);
    collectResponses(responses, latencies, createdCodes);
    await waitForNextBatch(start, batch);
  }

  const completedDurationSeconds = (performance.now() - start) / 1000;
  const requestWindowSeconds = (finalBatchDispatchedAt - start) / 1000;
  latencies.sort((left, right) => left - right);
  return {
    requestsPerSecond: latencies.length / completedDurationSeconds,
    requestWindowSeconds,
    completedDurationSeconds,
    p50Ms: percentile(latencies, 0.5),
    p95Ms: percentile(latencies, 0.95),
    p99Ms: percentile(latencies, 0.99),
    createdCodes,
  };
}

function collectResponses(
  responses: LoadResponse[],
  latencies: number[],
  createdCodes: string[],
): void {
  for (let index = 0; index < responses.length; index++) {
    const response = responses[index];
    assert.ok(response);
    const expectedStatus = index % 10 === 9 ? 201 : 302;
    assert.equal(response.status, expectedStatus);
    latencies.push(response.latencyMs);
    if (expectedStatus === 201) {
      const body: unknown = JSON.parse(response.body);
      assert.ok(isCreatedLinkResponse(body));
      createdCodes.push(body.code);
    }
  }
}

async function verifyCreatedLinks(repository: InMemoryLinkRepository, codes: string[]): Promise<void> {
  assert.equal(codes.length, 2_000);
  assert.equal(new Set(codes).size, codes.length);
  for (const code of codes) {
    assert.ok(await repository.getByCode(code), `Created link ${code} was not stored`);
  }
}

async function sendRequest(
  port: number,
  agent: Agent,
  method: "GET" | "POST",
  path: string,
  body?: string,
): Promise<LoadResponse> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      {
        hostname: "127.0.0.1",
        port,
        path,
        method,
        agent,
        headers: body
          ? { "content-type": "application/json", "content-length": Buffer.byteLength(body) }
          : undefined,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.once("end", () => {
          const processingTime = response.headers["x-processing-time-micros"];
          if (typeof processingTime !== "string" || !/^\d+$/.test(processingTime)) {
            reject(new Error("Response omitted a valid X-Processing-Time-Micros header"));
            return;
          }
          resolve({
            status: response.statusCode ?? 0,
            latencyMs: Number(processingTime) / 1_000,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    request.once("error", reject);
    if (body) request.write(body);
    request.end();
  });
}

async function waitForNextBatch(start: number, batch: number): Promise<void> {
  const nextStart = start + (batch + 1) * BATCH_INTERVAL_MS;
  const waitMs = nextStart - performance.now();
  if (waitMs > 0) await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
}

function percentile(values: number[], fraction: number): number {
  const index = Math.max(0, Math.ceil(values.length * fraction) - 1);
  return values[index] ?? Number.POSITIVE_INFINITY;
}

function isCreatedLinkResponse(value: unknown): value is { code: string } {
  return typeof value === "object" && value !== null && "code" in value && typeof value.code === "string";
}

function getPort(server: Server): number {
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Server has no TCP address");
  return address.port;
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, resolve);
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

void main().catch((error: unknown) => {
  process.stderr.write(
    `${JSON.stringify({ error_code: "NFR4_BENCHMARK_FAILED", message: error instanceof Error ? error.message : "Unknown failure" })}\n`,
  );
  process.exitCode = 1;
});
