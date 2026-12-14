import { StorageCorruptionError, StorageUnavailableError } from "../domain/errors";
import { LinkRepository } from "../domain/repository";

export const EXPIRATION_SWEEP_INTERVAL_MS = 60_000;

export function startExpirationSweep(repository: LinkRepository): () => void {
  const timer = setInterval(() => {
    void repository.deleteExpired(new Date().toISOString()).catch(reportSweepError);
  }, EXPIRATION_SWEEP_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}

function reportSweepError(error: unknown): void {
  if (error instanceof StorageUnavailableError) {
    process.stderr.write('{"error_code":"STORAGE_UNAVAILABLE"}\n');
    return;
  }
  if (error instanceof StorageCorruptionError) {
    process.stderr.write('{"error_code":"INTERNAL_ERROR"}\n');
    return;
  }
  throw error;
}
