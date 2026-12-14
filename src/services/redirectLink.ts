import { StorageUnavailableError } from "../domain/errors";
import { LinkRecord } from "../domain/link";
import { LinkRepository } from "../domain/repository";

export type RedirectLinkResult =
  | { ok: true; longUrl: string }
  | { ok: false; status: 404 | 503; code: "NOT_FOUND" | "STORAGE_UNAVAILABLE"; message: string };

export async function redirectLink(
  repository: LinkRepository,
  code: string,
  now: Date,
): Promise<RedirectLinkResult> {
  try {
    const record = await repository.getByCode(code);
    if (!record) return notFound();
    if (!isActive(record, now)) {
      await repository.deleteByCode(code);
      return notFound();
    }

    const recorded = await repository.recordClick(code, 1, now.toISOString());
    return recorded ? { ok: true, longUrl: record.longUrl } : notFound();
  } catch (error) {
    if (error instanceof StorageUnavailableError) {
      return {
        ok: false,
        status: 503,
        code: "STORAGE_UNAVAILABLE",
        message: "Storage temporarily unavailable",
      };
    }
    throw error;
  }
}

function isActive(record: LinkRecord, now: Date): boolean {
  return new Date(record.expiresAt).getTime() > now.getTime();
}

function notFound(): RedirectLinkResult {
  return { ok: false, status: 404, code: "NOT_FOUND", message: "Short link not found" };
}
