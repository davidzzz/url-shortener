# URL Shortener — Technical Specification

## 1. Purpose and Scope
- **Purpose:** Shorten the long, unreadable URL into short, readable URL.
- **Scope:** Low-latency URL redirection, phonetically unambiguous short codes, 24h default expiration, accurate click counting under burst traffic, zero IP retention, and swappable storage via a clean repository boundary.
- **Non-Goals:** User authentication/accounts, custom slugs, link editing, UI dashboard.

## 2. Assumptions and Open Questions
- **Ambiguity:**
  - There is no indication whether TTL can be extended for every click
  - Click count does not specify if it applies to all links or only active links
  - Do we increase the count for literally every click, including the clicks that are done in rapid succession?
  - What exactly "easy to read" means when it comes to shortened code?
  - What does "handle real traffic" mean?
  - It does not specify which kind of URL schemes that are allowed for shortening the URL
- **Assumptions:**
  - Whenever any link is clicked, it does not extend the TTL. The link should stay within 24 hours expiration.
  - Click count only applies to active links
  - We will count every single click, even if the successive click is done in a few milliseconds
  - We will use phonetically unambiguous alphanumeric characters (23456789ABCDEFGHJKMNPQRSTVWXYZ)
  - The service should able to handle concurrency clicks and at least 2000 RPS
  - Only URL scheme `http:` and `https:` are valid for shortening the URL
- **Open Questions:**
  - Does every clicks automatically extend the TTL?
  - Does the same url submitted twice given the same code?
  - What kind of URL schemes that are valid?
  - Does `GET /stats/{code}` also includes expired code?

## 3. Functional Requirements
- FR-1: Create Short Link — Valid Request, Defaults, and Response Shape
  
  **Given** a client sends `POST /links` with a valid `http://` or `https://` `long_url` and omits `ttl_seconds`
  
  **When** the system processes the request at creation time $T_0$
  
  **Then** the system allocates a unique short code, sets `created_at` to $T_0$ and `expires_at` to $T_0 + 86400$ seconds (24 hours), initializes `click_count` to 0 and `last_accessed_at` to null, persists the record through the storage repository port, and returns HTTP 201 Created with JSON containing `code`, `short_url`, `long_url`, `created_at`, and `expires_at`.

- FR-2: Create Short Link — Custom TTL Bounds

  **Given** a client sends `POST /links` with a valid `long_url` and an explicit `ttl_seconds` integer
  
  **When** the system validates `ttl_seconds` against allowed bounds of minimum 60 seconds and maximum 2592000 seconds (30 days)
  
  **Then** if `ttl_seconds` is within [60, 2592000] the system sets expires_at to $T_0 + \text{ttl\_seconds}$ and returns HTTP `201 Created`; if `ttl_seconds` is less than 60, greater than 2592000, or not a finite integer, the system rejects the request with HTTP `400 Bad Request` and does not store a link.

- FR-3: Create Short Link — Input Validation Errors

  **Given** a client sends `POST /links` with a missing, empty, over-length (greater than 2048 characters), malformed, or non-HTTP(S) `long_url` (such as `javascript:`, `data:`, `file:`, or `ftp:`) or invalid JSON body

  **When** the request validation layer inspects the payload

  **Then** the system returns HTTP `400 Bad Request` with a structured validation error payload and does not generate or persist a short code.

- FR-4: Short-Code Alphabet and Readability Over Voice

  **Given** the system generates a new short code

  **When** characters are sampled from the code alphabet

  **Then** the system uses only the 30 phonetically and visually unambiguous uppercase alphanumeric characters `23456789ABCDEFGHJKMNPQRSTVWXYZ`—explicitly excluding `0, O, 1, I, L, U`—with a default code length of 7 characters (providing 30^7 = 21,870,000,000 possible codes).

- FR-5: Short-Code Lookup Normalization

  **Given** a client calls `GET /s/{code}` or `GET /stats/{code}` with a `{code}` parameter

  **When** the lookup handler normalizes `{code}`

  **Then** the system trims surrounding whitespace, strips optional separator hyphens or spaces, and uppercases the value before looking up or validating the code.

- FR-6: Short-Code Uniqueness and Collision Handling

  **Given** the system generates a candidate short code during `POST /links`

  **When** the storage repository reports a uniqueness conflict because code already exists

  **Then** the system catches the collision, generates a new cryptographically random candidate code, and retries up to 3 attempts total; if a unique code is persisted within 3 attempts the request succeeds with HTTP `201 Created`, and if all 3 attempts collide the system aborts creation and returns HTTP `503 Service Unavailable`.

- FR-7: Active Redirect and Click Recording

  **Given** `{code}` resolves to an existing link record whose `expires_at` is strictly greater than the current server timestamp now

  **When** a client sends `GET /s/{code}`

  **Then** the system records the click (incrementing `click_count` by 1 and updating `last_accessed_at` to now) and returns HTTP `302 Found` with `Location: <long_url>` and `Cache-Control: no-store`.

- FR-8: Redirect on Unknown or Expired Code

  **Given** a client sends `GET /s/{code}`

  **When** `{code}` does not exist in storage OR the matching record has `now >= expires_at`

  **Then** the system does not redirect, does not increment `click_count`, marks or removes the expired record if present, and returns HTTP `404 Not Found`.

- FR-9: Link Statistics Retrieval

  **Given** a client sends `GET /stats/{code}`

  **When** `{code}` corresponds to a known link record (whether active or expired)

  **Then** the system returns HTTP 200 OK with JSON containing `long_url`, `created_at`, `expires_at`, `click_count`, and `last_accessed_at` (`null` if never accessed); if `{code}` does not exist, the system returns HTTP `404 Not Found`.

- FR-10: Expiration Definition and Hybrid Cleanup Trade-Off

  **Given** a link record has `created_at` and `expires_at` (default `created_at + 86400s`)

  **When** current time reaches `now >= expires_at`

  **Then** the system treats the record as expired immediately on read (lazy expiration—preventing stale redirects even before a sweep runs, at the cost of extra read-path check logic) AND runs a periodic background sweep every 60 seconds to delete expired records (reclaiming memory/storage without waiting for future reads, at the cost of periodic background CPU/I/O work and up to 60s lag before unclicked expired items are purged).

- FR-11: Swappable Storage Port Boundary

  **Given** the service is initialized with a `LinkRepository` implementation (`create`, `findByCode`, `recordClick`, `deleteExpired`)

  **When** the underlying storage adapter is switched from the default in-memory store to another implementation (such as a managed database repository) via configuration

  **Then** HTTP handlers, short-code generation, expiration rules, and click-tracking orchestration operate identically without modifying domain or route logic.

## 4. Non Functional Requirements
- NFR-1: Privacy — Zero PII and IP Address Persistence or Logging

  **Given** an incoming HTTP request arrives at any endpoint (`POST /links`, `GET /s/{code}`, `GET /stats/{code}`)

  **When** the system processes the request, logs events, handles errors, or persists data

  **Then** the system never stores, indexes, forwards to analytics, or writes to application/audit logs any client IP address (`req.ip`, `X-Forwarded-For`, `X-Real-IP`, `Forwarded`), user agent, cookie, or other PII; what is logged is strictly limited to `timestamp`, `http_method`, `route_template`, `status_code`, `processing_time_micros`, `link_code` (when applicable), and non-PII error codes, while what is never logged includes client IP addresses, query strings/URLs that may contain tokens or PII, request/response bodies, and request headers.

- NFR-2: Observability — Mandatory `X-Processing-Time-Micros` Header

  **Given** a client sends any HTTP request to the service

  **When** the system generates a response—whether `2xx` success, `302` redirect, `4xx` client error, or `5xx` server error

  **Then** the response includes the header `X-Processing-Time-Micros` containing a non-negative integer string representing elapsed server-side request handling time in microseconds (1 ms = 1000 µs), measured from high-resolution monotonic clock start (`process.hrtime.bigint()`) upon entering the HTTP handler/middleware pipeline until response headers are finalized.

- NFR-3: Concurrency — Atomic Click Count Guarantee

  **Given** $N$ concurrent `GET /s/{code}` requests hit the same active short code simultaneously

  **When** all $N$ requests complete and any buffered updates are flushed

  **Then** `click_count` equals `initial_click_count + N` with zero lost increments or race-condition overwrites, using atomic/serialized counter updates and flushing pending increments on graceful shutdown (SIGTERM/SIGINT).

- NFR-4: Performance and Capacity Targets & Derivation

  **Given** the service runs as a single Node.js/TypeScript process with an in-memory `LinkRepository` behind a clean repository interface

  **When** subjected to sustained and peak load

  **Then** the system sustains at least 2,000 requests/sec across mixed traffic (1,800 redirects/sec and 200 creations/sec), achieves p50 <= 2 ms, p95 <= 10 ms, and p99 <= 25 ms end-to-end handler latency at 2,000 RPS, and supports up to 200,000 active links (~60–80 MB peak memory assuming ~300–400 bytes per entry including map/index overhead, with 24h default TTL keeping steady-state growth bounded); derivation: 2,000 RPS (~172.8M requests/day if sustained, or ~5x typical small-to-mid internal/product burst) fits comfortably on a single vCPU event loop when redirects do non-blocking O(1) memory operations, and 200,000 * 400 bytes ≈ 80 MB stays well below a standard 512 MB container limit.

- NFR-5: CI Quality Gates — Lint and Complexity Thresholds

  **Given** a pull request or commit runs in the Continuous Integration (CI) pipeline

  **When** static analysis and test checks execute

  **Then** CI fails the build if TypeScript strict type-checking (`tsc --noEmit`) reports any error, if ESLint reports any error (`--max-warnings 0`), if cyclomatic complexity exceeds 10 for any function, if nesting depth exceeds 4 levels, if any function exceeds 60 lines (excluding blank/comment lines), or if unit and contract tests do not pass with at least 80% line coverage on `src/domain` and `src/services`.

## 5. Interface Contracts
- **HTTP API Contract**

  ```
  openapi: 3.1.0
  info:
    title: URL Shortener API
    version: 1.0.0
    description: >
      Minimal URL shortener HTTP contract with 24-hour default TTL, phone-readable
      short codes, click counting, zero IP retention, and swappable storage.

  paths:
    /links:
      post:
        summary: Create a short link
        operationId: createLink
        requestBody:
          required: true
          content:
            application/json:
              schema:
                type: object
                required: [long_url]
                additionalProperties: false
                properties:
                  long_url:
                    type: string
                    format: uri
                    maxLength: 2048
                    description: Valid http:// or https:// target URL.
                  ttl_seconds:
                    type: integer
                    minimum: 60
                    maximum: 2592000
                    default: 86400
                    description: Time-to-live in seconds (default 86400 = 24h).
        responses:
          "201":
            description: Short link created
            headers:
              X-Processing-Time-Micros:
                $ref: "#/components/headers/ProcessingTimeMicros"
            content:
              application/json:
                schema:
                  $ref: "#/components/schemas/CreateLinkResponse"
          "400":
            description: Invalid URL, out-of-range ttl_seconds, or malformed JSON body
            headers:
              X-Processing-Time-Micros:
                $ref: "#/components/headers/ProcessingTimeMicros"
            content:
              application/json:
                schema:
                  $ref: "#/components/schemas/ErrorResponse"
          "503":
            description: Short-code collision retries exhausted or storage temporarily unavailable
            headers:
              X-Processing-Time-Micros:
                $ref: "#/components/headers/ProcessingTimeMicros"
            content:
              application/json:
                schema:
                  $ref: "#/components/schemas/ErrorResponse"

    /s/{code}:
      get:
        summary: Redirect to target URL and record a click
        operationId: redirectByCode
        parameters:
          - name: code
            in: path
            required: true
            schema:
              type: string
              minLength: 1
              maxLength: 32
            description: Normalized case-insensitive short code (hyphens/spaces ignored).
        responses:
          "302":
            description: Redirect to active target URL (click recorded)
            headers:
              Location:
                schema:
                  type: string
                  format: uri
              Cache-Control:
                schema:
                  type: string
                  enum: ["no-store"]
              X-Processing-Time-Micros:
                $ref: "#/components/headers/ProcessingTimeMicros"
          "404":
            description: Short code does not exist or has expired
            headers:
              X-Processing-Time-Micros:
                $ref: "#/components/headers/ProcessingTimeMicros"
            content:
              application/json:
                schema:
                  $ref: "#/components/schemas/ErrorResponse"

    /stats/{code}:
      get:
        summary: Retrieve link metadata and click statistics
        operationId: getLinkStats
        parameters:
          - name: code
            in: path
            required: true
            schema:
              type: string
              minLength: 1
              maxLength: 32
        responses:
          "200":
            description: Link statistics returned
            headers:
              X-Processing-Time-Micros:
                $ref: "#/components/headers/ProcessingTimeMicros"
            content:
              application/json:
                schema:
                  $ref: "#/components/schemas/LinkStatsResponse"
          "404":
            description: Short code not found
            headers:
              X-Processing-Time-Micros:
                $ref: "#/components/headers/ProcessingTimeMicros"
            content:
              application/json:
                schema:
                  $ref: "#/components/schemas/ErrorResponse"

  components:
    headers:
      ProcessingTimeMicros:
        description: Elapsed server-side request duration in microseconds.
        required: true
        schema:
          type: string
          pattern: "^[0-9]+$"

    schemas:
      CreateLinkResponse:
        type: object
        required: [code, short_url, long_url, created_at, expires_at]
        properties:
          code:
            type: string
            example: "K7M9P2X"
          short_url:
            type: string
            format: uri
            example: "https://short.example.com/s/K7M9P2X"
          long_url:
            type: string
            format: uri
            example: "https://example.com/docs/spec"
          created_at:
            type: string
            format: date-time
          expires_at:
            type: string
            format: date-time

      LinkStatsResponse:
        type: object
        required: [long_url, created_at, expires_at, click_count, last_accessed_at]
        properties:
          long_url:
            type: string
            format: uri
          created_at:
            type: string
            format: date-time
          expires_at:
            type: string
            format: date-time
          click_count:
            type: integer
            minimum: 0
          last_accessed_at:
            type: ["string", "null"]
            format: date-time

      ErrorResponse:
        type: object
        required: [error]
        properties:
          error:
            type: object
            required: [code, message]
            properties:
              code:
                type: string
                enum:
                  - INVALID_INPUT
                  - NOT_FOUND
                  - CODE_COLLISION_EXHAUSTED
                  - STORAGE_UNAVAILABLE
                  - INTERNAL_ERROR
              message:
                type: string
  ```
- **Storage Interface Contract** (`LinkRepository`)
  - **Zero-Change Swappability Rule**
    - **Business logic owns all rules**: Short-code generation, collision retries (**FR-6**), `now >= expires_at` expiration checks (**FR-8, FR-10**), 404 vs. 302 HTTP decisions, and PII/IP exclusion (**NFR-1**) live in the domain and application service layers—never in a storage adapter.

    - **Storage adapter owns persistence mechanics**: Each adapter (`InMemoryLinkRepository`, or a future managed database adapter such as `PostgreSQL` or `DynamoDB`) implements `LinkRepository` and translates backend-specific errors into the shared repository error types below.

    - **Swapping storage engines**: Changing the active storage engine is strictly a composition/configuration change (wiring a different `LinkRepository` instance at startup). Zero files in `src/domain`, `src/services`, or `src/adapters/http` require code edits when swapping engines.
  - **Operations & Atomicity Guarantees**

    `LinkRecord` represents a conceptual object that contains record about link.
    - `insert`: **Atomic conditional insert (insert-if-absent)**: Must atomically verify code does not already exist and persist the full `LinkRecord`. Two concurrent insert calls with the same code must never both succeed or silently overwrite each other; exactly one succeeds and the other throws `DuplicateCodeError`.
    - `getByCode`: **Point-in-time read**: Returns the stored `LinkRecord` for code or null if absent. Must not mutate `click_count` or `last_accessed_at`. Caller checks `expires_at` against current time.
    - `recordClick`: **Atomic counter & timestamp update**: When `increment > 0`, atomically adds increment to `click_count` and sets `last_accessed_at = accessedAt` (if `accessedAt` is newer or current) in a single atomic operation so concurrent increments never lose updates. Returns `true` if code existed, `false` if not found.
    - `deleteExpired`: **Atomic per-record/batch removal**: Deletes records where `expires_at <= beforeIso` without racing against concurrent insert of a newly created record under the same code. Returns the count of deleted records.
    - `deleteByCode`: **Atomic conditional delete**: Removes the record for code if present and returns `true`, or `false` if absent. Useful for lazy purge on read or targeted cleanup.
  - **Repository Error Cases**
    
    Every `LinkRepository` method may only reject with typed repository errors mapped by the application service:
    - `DuplicateCodeError`: Thrown by `insert` when a record with `record.code` already exists (e.g., in-memory key collision or SQL `UNIQUE` violation `23505` / conditional write failure). The service layer catches this and retries code generation up to the configured limit (**FR-6**).
    - `StorageUnavailableError`: Thrown when the backing store cannot be reached, times out, hits connection/resource exhaustion, or fails mid-operation. The service/HTTP layer maps this to `503 Service Unavailable` (`STORAGE_UNAVAILABLE`) without leaking internal connection strings, stack traces, or client IP details.
    - `StorageCorruptionError (Optional / Defensive)`: Thrown if a persisted record fails schema/invariant deserialization; logged as a non-PII system fault and mapped to `500 Internal Server Error` (`INTERNAL_ERROR`).

## 6. Traceability Matrix
| Requirement ID | Requirement Summary | Verification Test(s) | Test Type |
| :--- | :--- | :--- | :--- |
| **FR-1** | Create short link with valid `http(s)` URL, default `86400s` (24h) TTL, zero initial clicks, and `201 Created` response schema (`code`, `short_url`, `long_url`, `created_at`, `expires_at`). | `test/create-short-link.test.ts` — `[FR-1][NFR-2]` default TTL/201/record shape; `[FR-1][FR-3][NFR-2]` invalid scheme/400/no persistence | Unit + HTTP contract |
| **FR-2** | Custom `ttl_seconds` bounds (`60` to `2592000` accepted; out-of-range or non-integer rejected with `400 Bad Request`). | `test/create-short-link.test.ts` — `[FR-2][NFR-2]` accepts 60 and 2592000; rejects 59, 2592001, 60.5, `"60"`, and `null` with 400/no persistence | Unit + HTTP contract |
| **FR-3** | Input validation for missing, malformed, over-length (>2048 chars), or non-`http(s)` URLs and invalid JSON returning `400 Bad Request`. | `test/create-short-link.test.ts` — `[FR-3][NFR-2]` rejects missing, empty, non-string, over-length, unsupported-scheme, extra-property payloads and malformed JSON with 400, verifies no repository insert, and verifies processing-time header | Unit + HTTP contract |
| **FR-4** | Phonetically unambiguous 30-char uppercase alphabet (`23456789ABCDEFGHJKMNPQRSTVWXYZ`, excluding `0`, `O`, `I`, `L`, `1`, `U`) with default length `7`. | `test/short-code.test.ts` — `[FR-4][NFR-1]` verifies the exact 30-character alphabet, prohibited-character exclusions, and 100 generated seven-character codes containing only allowed characters | Unit |
| **FR-5** | Lookup code normalization (trim, strip hyphens/spaces, uppercase) on `GET /s/{code}` and `GET /stats/{code}`. | `test/redirect.test.ts` — `[FR-5][NFR-1]` normalization helper and `[FR-5][NFR-2]` normalized redirect lookup; `test/stats.test.ts` — `[FR-5][NFR-2]` normalized stats lookup | Unit + HTTP contract |
| **FR-6** | Collision retry loop up to `3` attempts on `DuplicateCodeError`, succeeding on retry or returning `503 Service Unavailable` when exhausted. | `test/create-short-link.test.ts` — `[FR-6][NFR-2]` collision then success returns 201 after 2 insert attempts; 3 collisions return 503 `CODE_COLLISION_EXHAUSTED` after exactly 3 attempts | Unit + HTTP contract |
| **FR-7** | Active redirect (`GET /s/{code}`) returns `302 Found` with `Location` and `Cache-Control: no-store`, incrementing `click_count` and updating `last_accessed_at`. | `test/redirect.test.ts` — `[FR-7][NFR-2]` active link returns 302 with Location/ no-store and increments once; expiration exactly at now does not redirect or increment | Unit + HTTP contract |
| **FR-8** | Redirect (`GET /s/{code}`) on unknown or expired (`now >= expires_at`) code returns `404 Not Found` without incrementing clicks. | `test/redirect.test.ts` — `[FR-8][NFR-2]` exact-expiration and unknown-code cases return 404, remove expired records, and do not redirect or increment clicks | Unit + HTTP contract |
| **FR-9** | Stats endpoint (`GET /stats/{code}`) returns `200 OK` with `long_url`, `created_at`, `expires_at`, `click_count`, `last_accessed_at`, or `404` when absent. | `test/stats.test.ts` — `[FR-9][NFR-2]` active and expired known records return 200 with complete stats; unknown code returns 404; processing-time header is present | Unit + HTTP contract |
| **FR-10** | Hybrid expiration: lazy `now >= expires_at` check on read plus `60s` background sweep removing expired entries, with trade-offs documented. | `test/redirect.test.ts` — `[FR-8][FR-10][NFR-2]` exact-expiration lazy redirect check returns 404; `test/expiration-sweep.test.ts` — `[FR-10]` fake-timer test verifies 60-second periodic purge, expired-only removal, and read lookup before sweep | Unit + HTTP contract |
| **FR-11** | Swappable `LinkRepository` port (`insert`, `getByCode`, `recordClick`, `deleteExpired`, `deleteByCode`) with zero business-logic changes across adapters. | `test/repository-port.test.ts` — `[FR-11][NFR-2]` alternate `LinkRepository` adapter supports HTTP creation, redirect/click tracking, stats retrieval, and lazy expiry without production domain or route changes | Unit + HTTP integration |
| **NFR-1** | Zero persistence or logging of client IPs (`req.ip`, `X-Forwarded-For`, `Forwarded`) or PII; strict allowlist/denylist on log fields. | `test/privacy.test.ts` — `[NFR-1]` sends IP, user-agent, cookie, and token-bearing URL data through create/redirect/stats/error requests; verifies client identifiers are absent from stored records and no request data is written to stdout/stderr | HTTP integration + privacy |
| **NFR-2** | Every response (`2xx`, `302`, `4xx`, `5xx`) includes `X-Processing-Time-Micros` measuring server-side handler duration in microseconds. | `test/processing-time.test.ts` — `[NFR-2]` verifies non-negative integer microsecond headers for 201, 302, 400, 404, 500, and 503 responses, including malformed JSON and unmatched paths | HTTP contract |
| **NFR-3** | Atomic `click_count` updates under $N$ concurrent `GET /s/{code}` requests and flush on `SIGTERM`/`SIGINT` shutdown. | `test/concurrency.test.ts` — `[NFR-3]` verifies 100 concurrent redirects produce 100 increments and graceful server close waits for an in-flight click update; `src/index.ts` registers SIGTERM/SIGINT shutdown handlers | Concurrency + integration |
| **NFR-4** | Meets target throughput (2,000 RPS mixed load), latency (`p50 <= 2ms`, `p95 <= 10ms`, `p99 <= 25ms`), and up to 200,000 active links capacity. | `npm run test:nfr4` — `benchmarks/nfr4.ts` runs 20,000 mixed HTTP requests above 2,000 RPS after seeding 198,000 active records; asserts completed RPS, p50/p95/p99 from `X-Processing-Time-Micros`, 200,000 active links, and <=80 MiB peak store RSS growth | Performance benchmark |
| **NFR-5** | CI enforces `tsc --noEmit`, ESLint (`--max-warnings 0`), cyclomatic complexity `<= 10`, nesting `<= 4`, function length `<= 60` lines, and `>= 80%` coverage. | `.github/workflows/ci.yml` — `NFR-5 quality gates` runs `npm run typecheck`, `npm run lint`, and `npm test`; ESLint enforces complexity/depth on code and function-length on `src`/benchmarks (test suites excluded); Vitest enforces >=80% line coverage separately for `src/domain` and `src/services` | CI quality gate |

## 7. Spec Change Log
- Remove `code` field in the response from `GET /stats/{code}` to match with the API contract (FR-9)
