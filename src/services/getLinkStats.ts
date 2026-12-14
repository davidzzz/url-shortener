import { StorageUnavailableError } from "../domain/errors";
import { LinkRecord } from "../domain/link";
import { LinkRepository } from "../domain/repository";

export type LinkStatsResponse = {
  code: string;
  longUrl: string;
  createdAt: string;
  expiresAt: string;
  clickCount: number;
  lastAccessedAt: string | null;
};

export type GetLinkStatsResult =
  | { ok: true; stats: LinkStatsResponse }
  | { ok: false; status: 404 | 503; code: "NOT_FOUND" | "STORAGE_UNAVAILABLE"; message: string };

export async function getLinkStats(
  repository: LinkRepository,
  code: string,
): Promise<GetLinkStatsResult> {
  try {
    const record = await repository.getByCode(code);
    if (!record) return notFound();
    return { ok: true, stats: toStats(record) };
  } catch (error) {
    if (error instanceof StorageUnavailableError) return storageUnavailable();
    throw error;
  }
}

function toStats(record: LinkRecord): LinkStatsResponse {
  return {
    code: record.code,
    longUrl: record.longUrl,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    clickCount: record.clickCount,
    lastAccessedAt: record.lastAccessedAt,
  };
}

function notFound(): GetLinkStatsResult {
  return { ok: false, status: 404, code: "NOT_FOUND", message: "Short link not found" };
}

function storageUnavailable(): GetLinkStatsResult {
  return {
    ok: false,
    status: 503,
    code: "STORAGE_UNAVAILABLE",
    message: "Storage temporarily unavailable",
  };
}
