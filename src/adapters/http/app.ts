import express, { NextFunction, Request, Response } from "express";
import { LinkRepository } from "../../domain/repository";
import { createLink } from "../../services/createLink";

interface AppOptions {
  publicBaseUrl?: string;
  now?: () => Date;
}

export function createApp(repository: LinkRepository, options: AppOptions = {}): express.Express {
  const app = express();
  app.use(processingTime);
  app.use(express.json({ strict: true }));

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

  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    if (isJsonParseError(error)) {
      sendError(response, 400, "INVALID_INPUT", "Malformed JSON body");
      return;
    }
    sendError(response, 500, "INTERNAL_ERROR", "Internal server error");
  });

  return app;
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
  status: 400 | 500 | 503,
  code: "INVALID_INPUT" | "STORAGE_UNAVAILABLE" | "INTERNAL_ERROR" | "CODE_COLLISION_EXHAUSTED",
  message: string,
): void {
  response.status(status).json({ error: { code, message } });
}
