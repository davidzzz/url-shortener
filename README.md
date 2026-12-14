# URL Shortener Service

A TypeScript/Node.js URL shortener built spec-first (`SPEC.md`) with phone-readable short codes, 24-hour default expiration, atomic click tracking, zero client IP logging/storage, `X-Processing-Time-Micros` on every response, and a swappable `LinkRepository` storage port.

---

## How to Run the Service and Tests

### Prerequisites
* **Node.js** 20+ and **npm** (or **pnpm**)
* Strict TypeScript (`tsc --noEmit`) and ESLint configured in the repository

### Install & Run the Service
```bash
npm install
npm run build
npm start
```

### Run Tests, Typecheck, and Lint
```bash
# Run unit, integration, and contract test suites
npm test

# Strict TypeScript type-checking
npx tsc --noEmit

# Linting & complexity checks
npm run lint
```

---

## Built, Stubbed, and Cut for Time

### What Was Built
* **Spec-Driven Domain & API (`SPEC.md`):** Functional requirements (`FR-1` to `FR-11`), non-functional requirements (`NFR-1` to `NFR-5`), OpenAPI 3.1 contract (`/links`, `/s/{code}`, `/stats/{code}`), repository contract, and traceability matrix.
* **Phone-Readable Code Generation & Normalization:** 30-character unambiguous uppercase alphabet (`23456789ABCDEFGHJKMNPQRSTVWXYZ`, excluding `0`, `O`, `I`, `l`, `1`, `U`) with bounded collision retries and case/hyphen/space-insensitive lookup normalization.
* **Hybrid Expiration & Click Counting:** Immediate `now >= expires_at` expiration check on read plus periodic background sweep, paired with click count and `last_accessed_at` updates.
* **Privacy & Observability Middleware:** Zero persistence or logging of client IP addresses (`req.ip`, `X-Forwarded-For`, `X-Real-IP`, `Forwarded`) or PII, plus `X-Processing-Time-Micros` on every response.

### What Was Stubbed
* **Managed Database Adapter:** A `LinkRepository` interface and default in-memory implementation (`InMemoryLinkRepository`) are wired at the composition root, with a placeholder/stub secondary adapter demonstrating how a managed database plugs in without touching domain or HTTP route code.

### What Was Cut for Time
* **Full Production Managed Database Adapter & Cloud IaC:** Omitted live cloud provisioning scripts and full connection-pool/retry tuning for a production database to keep local execution zero-dependency and fast.
* **User Authentication, Custom Vanity Slugs & Web UI:** Cut from scope (`SPEC.md` non-goals) in favor of core link creation, redirection, stats, privacy, and contract clarity.
* **Distributed Multi-Node Rate Limiting & Metrics Exporter:** Focused on core single-process correctness, privacy, and `X-Processing-Time-Micros` rather than external metrics backends or distributed token buckets.
* **Click count handling in rapid succession:** Focused on correctly counting every single link click over checking whether someone clicks the same link for multiple times or a bot makes a rapid click in a few milliseconds.
* **Profanity handling in code generation:** Omitted the check whether the generated short code is closer to profanity word.

---

## Gap Analysis: In-Memory vs. Stateless Horizontal Scale

### Why In-Memory Fails in a Stateless, Horizontally Scaled Deployment
1. **Fragmented State Across Instances:** In a load-balanced deployment with multiple stateless pods/containers, `POST /links` handled by Instance A writes only to Instance A's heap. A subsequent `GET /s/{code}` or `GET /stats/{code}` routed to Instance B will miss (`404`) unless sticky routing is used—and sticky routing breaks load balancing and failover.
2. **Inconsistent Click Counts:** Each instance tracks `click_count` locally in memory. Reading `/stats/{code}` from different replicas yields divergent counts, and buffered/in-memory counts are lost on pod restarts, autoscaling scale-ins, or deploys.
3. **Unenforced Global Uniqueness & Memory Caps:** Collision checks happen against a single process's local map rather than a shared unique index, and per-instance memory caps do not bound total cluster memory.

### Chosen Managed Storage & Why
* **Primary Choice: Managed PostgreSQL (e.g., Amazon RDS / Cloud SQL / Neon)** for durable link records, atomic conditional inserts (`UNIQUE` constraint on `code`), and `expires_at` indexing—optionally paired with **Managed Redis** as a shared cache/counter layer if hot-key read/write pressure demands it.
* **Why:**
  * **Strong Uniqueness & Atomicity:** A `UNIQUE` index on `code` enforces collision safety across all replicas atomically at the database level.
  * **Clean Fit for `LinkRepository`:** Maps directly to `insert`, `getByCode`, `recordClick` (`UPDATE ... SET click_count = click_count + $1, last_accessed_at = GREATEST(...)`), and `deleteExpired` (`DELETE FROM links WHERE expires_at <= $1`) with zero changes to domain or HTTP handlers.
  * **Operational Maturity:** Straightforward backups, point-in-time recovery, and predictable relational queries for `/stats/{code}` and expiration sweeps.

---

## Capacity Planning: 12-Month Storage & 10,000 RPS Redirects

### 12-Month Storage Estimate (100M New URLs / Month)
* **Volume:** $100,000,000\text{ URLs/month} \times 12\text{ months} = 1,200,000,000\text{ URLs/year}$ ($1.2\text{ billion}$ records total if retained without deletion).
* **Per-Record Size Assumption:**
  * `code` (7 chars ASCII/UTF-8): ~7 bytes
  * `long_url` (average realistic URL ~120 bytes, capped at 2048 bytes): ~120 bytes
  * `created_at` & `expires_at` (two 8-byte timestamps): ~16 bytes
  * `click_count` (8-byte 64-bit integer) & `last_accessed_at` (8 bytes): ~16 bytes
  * Row framing, null bitmaps, and index overhead (~40–50%): ~80–100 bytes
  * **Total per record:** ~`300 bytes` ($\approx 0.3\text{ KB}$).
* **Raw / Logical Data Size Over 12 Months:**
  $$1.2 \times 10^9 \times 300\text{ bytes} = 3.6 \times 10^{11}\text{ bytes} \approx 360\text{ GB (decimal)} \quad (\text{or } \approx 335\text{ GiB})$$
* **With Indexes & Operational Headroom (~1.5x overhead):**
  $$\approx 500\text{–}540\text{ GB over 12 months}$$
  *(Note: If expired links are actively purged rather than archived indefinitely, steady-state storage is drastically smaller and governed by active retention rather than cumulative creation.)*

### Scaling Redirects (`GET /s/{code}`) to 10,000 RPS
1. **Cache Hot Links Ahead of the Database:** At 10,000 RPS, hitting primary database rows on every redirect wastes IOPS. Place a fast in-process LRU cache (with short TTL capped by remaining link TTL) and/or shared Redis cache in front of `LinkRepository.getByCode`, keeping `Cache-Control: no-store` on `302` responses so browsers still hit the edge/service for click tracking.
2. **Batch / Coalesce Click Increments:** Buffer click increments in memory per code and flush deltas asynchronously (e.g., every `250ms–1000ms` or at a batch threshold) and on graceful shutdown (`SIGTERM`), avoiding $10,000$ synchronous row updates per second on hot URLs.
3. **Stateless Horizontal Scaling & Connection Pooling:** Run multiple stateless service instances behind a load balancer, use pooled database connections (or read replicas for non-critical reads if acceptable), and keep `GET /s/{code}` non-blocking and minimal so event-loop latency stays low.

---

## SLIs, SLOs, and On-Call Alerting

### Service Level Indicators (SLIs) & Service Level Objectives (SLOs)

| SLI | Definition | Proposed SLO |
| :--- | :--- | :--- |
| **Redirect Availability & Error Rate** | Percentage of `GET /s/{code}` requests that complete with a valid application response (`302` for active codes, `404` for unknown/expired codes) rather than `5xx` errors or timeouts. | **99.9%** of `GET /s/{code}` requests succeed without `5xx` over a rolling 30-day window. |
| **Redirect Latency (`p99`)** | End-to-end server processing time (`X-Processing-Time-Micros`) for `GET /s/{code}` requests across all traffic. | **99%** of `GET /s/{code}` requests complete in **<= 25 ms** (`p99 <= 25 ms`) over a rolling 30-day window. |

### On-Call Page Scenario
* **Scenario:** `GET /s/{code}` returns HTTP `5xx` at **greater than 1% of traffic for 5 consecutive minutes** (or `p99` latency exceeds **250 ms for 5 consecutive minutes**), indicating a storage outage, exhausted connection pool, event-loop stall, or broken deployment. Page the primary on-call engineer immediately.

---

## Top Three Riskiest Assumptions in `SPEC.md`

1. **In-Memory Store vs. "Real Traffic" & Swappability:** Assuming an in-memory default store satisfies "real traffic" and that swapping to a managed database requires zero behavioral/performance tuning (such as indexing, connection pooling, batching semantics, or clock synchronization) can create surprises once real concurrency or multi-instance traffic arrives.
2. **24-Hour Default Expiration vs. Real User Expectations:** Assuming links should expire after 24 hours by default—and return `404` on `GET /s/{code}`—may surprise callers if real workflows expect longer lifetimes or distinguish expired links (`410`) from missing ones (`404`).
3. **Zero IP Retention vs. Abuse / Rate-Limiting Needs:** Prohibiting persistence or logging of client IPs (`NFR-1`) protects user privacy, but removes a common signal for per-client abuse/flood protection—meaning abusive link creation or redirect bursts must be mitigated without storing raw IPs.
