import express, { NextFunction, Request, Response } from "express";
import { normalizeShortCode } from "../../domain/normalizeShortCode";
import { LinkRepository } from "../../domain/repository";
import { createLink } from "../../services/createLink";
import { getLinkStats } from "../../services/getLinkStats";
import { redirectLink } from "../../services/redirectLink";

interface AppOptions {
  publicBaseUrl?: string;
  now?: () => Date;
}

export function createApp(repository: LinkRepository, options: AppOptions = {}): express.Express {
  const app = express();
  app.use(processingTime);
  app.use(express.json({ strict: true }));
  registerCreateRoute(app, repository, options);
  registerRedirectRoute(app, repository, options);
  registerStatsRoute(app, repository);
  app.use(handleRequestError);
  return app;
}

function registerCreateRoute(
  app: express.Express,
  repository: LinkRepository,
  options: AppOptions,
): void {
  app.post("/links", async (request: Request, response: Response) => {
    const body: unknown = request.body;
    if (!isCreateLinkBody(body)) {
      sendError(response, 400, "INVALID_INPUT", "Invalid request body");
      return;
    }

    const result = await createLink(repository, body.long_url, {
      publicBaseUrl: options.publicBaseUrl ?? `${request.protocol}://${request.get("host") ?? "localhost"}`,
      now: options.now,
      ttlSeconds: body.ttl_seconds,
    });
    if (!result.ok) {
      sendError(response, result.status, result.code, result.message);
      return;
    }

    response.status(201).json({
      code: result.response.code,
      short_url: result.response.shortUrl,
      long_url: result.response.longUrl,
      created_at: result.response.createdAt,
      expires_at: result.response.expiresAt,
    });
  });
}

function registerRedirectRoute(
  app: express.Express,
  repository: LinkRepository,
  options: AppOptions,
): void {
  app.get("/s/:code", async (request: Request, response: Response) => {
    const code = request.params.code;
    if (typeof code !== "string") {
      sendError(response, 404, "NOT_FOUND", "Short link not found");
      return;
    }
    const result = await redirectLink(
      repository,
      normalizeShortCode(code),
      (options.now ?? (() => new Date()))(),
    );
    if (!result.ok) {
      sendError(response, result.status, result.code, result.message);
      return;
    }

    response.set("Cache-Control", "no-store");
    response.redirect(302, result.longUrl);
  });
}

function registerStatsRoute(app: express.Express, repository: LinkRepository): void {
  app.get("/stats/:code", async (request: Request, response: Response) => {
    const code = request.params.code;
    if (typeof code !== "string") {
      sendError(response, 404, "NOT_FOUND", "Short link not found");
      return;
    }

    const result = await getLinkStats(repository, normalizeShortCode(code));
    if (!result.ok) {
      sendError(response, result.status, result.code, result.message);
      return;
    }

    response.status(200).json({
      code: result.stats.code,
      long_url: result.stats.longUrl,
      created_at: result.stats.createdAt,
      expires_at: result.stats.expiresAt,
      click_count: result.stats.clickCount,
      last_accessed_at: result.stats.lastAccessedAt,
    });
  });
}

function handleRequestError(
  error: unknown,
  _request: Request,
  response: Response,
  _next: NextFunction,
): void {
  if (isJsonParseError(error)) {
    sendError(response, 400, "INVALID_INPUT", "Malformed JSON body");
    return;
  }
  sendError(response, 500, "INTERNAL_ERROR", "Internal server error");
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCreateLinkBody(value: unknown): value is Record<string, unknown> & { long_url: string } {
  if (!isObject(value) || typeof value.long_url !== "string") return false;
  return Object.keys(value).every((key) => key === "long_url" || key === "ttl_seconds");
}

function isJsonParseError(error: unknown): boolean {
  return error instanceof SyntaxError && "body" in error;
}

function processingTime(_request: Request, response: Response, next: NextFunction): void {
  const start = process.hrtime.bigint();
  const originalEnd = response.end.bind(response);
  response.end = ((...args: unknown[]) => {
    if (!response.headersSent) {
      const elapsedMicros = (process.hrtime.bigint() - start) / 1000n;
      response.setHeader("X-Processing-Time-Micros", elapsedMicros.toString());
    }
    return Reflect.apply(originalEnd, response, args);
  }) as Response["end"];
  next();
}

function sendError(
  response: Response,
  status: 400 | 404 | 500 | 503,
  code:
    | "INVALID_INPUT"
    | "NOT_FOUND"
    | "STORAGE_UNAVAILABLE"
    | "INTERNAL_ERROR"
    | "CODE_COLLISION_EXHAUSTED",
  message: string,
): void {
  response.status(status).json({ error: { code, message } });
}
