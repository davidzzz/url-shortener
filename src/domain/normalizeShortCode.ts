export function normalizeShortCode(code: string): string {
  return code.trim().replace(/[- ]/g, "").toUpperCase();
}
