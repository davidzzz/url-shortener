import { DuplicateCodeError, StorageUnavailableError } from "../domain/errors";
import { CreateLinkResponse, LinkRecord } from "../domain/link";
import { LinkRepository } from "../domain/repository";
import { generateShortCode } from "../domain/shortCode";

export interface CreateLinkOptions {
  now?: () => Date;
  publicBaseUrl: string;
  ttlSeconds?: unknown;
}

export type CreateLinkResult =
  | { ok: true; response: CreateLinkResponse }
  | {
      ok: false;
      status: 400 | 503;
      code: "INVALID_INPUT" | "CODE_COLLISION_EXHAUSTED" | "STORAGE_UNAVAILABLE";
      message: string;
    };

export async function createLink(
  repository: LinkRepository,
  longUrl: string,
  options: CreateLinkOptions,
): Promise<CreateLinkResult> {
  if (!isValidHttpUrl(longUrl)) return invalidInput();

  const ttlSeconds = resolveTtlSeconds(options.ttlSeconds);
  if (ttlSeconds === null) return invalidTtl();

  const now = (options.now ?? (() => new Date()))();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();

  for (let attempt = 0; attempt < 3; attempt++) {
    const record = makeRecord(generateShortCode(), longUrl, createdAt, expiresAt);
    try {
      await repository.insert(record);
      return { ok: true, response: toResponse(record, options.publicBaseUrl) };
    } catch (error) {
      if (error instanceof DuplicateCodeError) continue;
      if (error instanceof StorageUnavailableError) {
        return unavailable();
      }
      throw error;
    }
  }

  return {
    ok: false,
    status: 503,
    code: "CODE_COLLISION_EXHAUSTED",
    message: "Unable to allocate a unique short code",
  };
}

function makeRecord(code: string, longUrl: string, createdAt: string, expiresAt: string): LinkRecord {
  return { code, longUrl, createdAt, expiresAt, clickCount: 0, lastAccessedAt: null };
}

function isValidHttpUrl(value: string): boolean {
  if (value.length === 0 || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function invalidInput(): CreateLinkResult {
  return { ok: false, status: 400, code: "INVALID_INPUT", message: "Invalid long_url" };
}

function resolveTtlSeconds(value: unknown): number | null {
  if (value === undefined) return 86_400;
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) return null;
  if (value < 60 || value > 2_592_000) return null;
  return value;
}

function invalidTtl(): CreateLinkResult {
  return { ok: false, status: 400, code: "INVALID_INPUT", message: "Invalid ttl_seconds" };
}

function unavailable(): CreateLinkResult {
  return { ok: false, status: 503, code: "STORAGE_UNAVAILABLE", message: "Storage temporarily unavailable" };
}

function toResponse(record: LinkRecord, publicBaseUrl: string): CreateLinkResponse {
  return {
    code: record.code,
    shortUrl: `${publicBaseUrl.replace(/\/$/, "")}/s/${record.code}`,
    longUrl: record.longUrl,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
  };
}
