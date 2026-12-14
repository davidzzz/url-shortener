import { DuplicateCodeError, StorageCorruptionError } from "../../domain/errors";
import { LinkRecord } from "../../domain/link";
import { LinkRepository } from "../../domain/repository";

export class InMemoryLinkRepository implements LinkRepository {
  private readonly links = new Map<string, LinkRecord>();

  async insert(record: LinkRecord): Promise<void> {
    if (this.links.has(record.code)) throw new DuplicateCodeError(record.code);
    this.links.set(record.code, { ...record });
  }

  async getByCode(code: string): Promise<LinkRecord | null> {
    const record = this.links.get(code);
    return record ? { ...record } : null;
  }

  async recordClick(code: string, increment: number, accessedAt: string): Promise<boolean> {
    const record = this.links.get(code);
    if (!record) return false;
    record.clickCount += increment;
    record.lastAccessedAt =
      record.lastAccessedAt === null || record.lastAccessedAt < accessedAt
        ? accessedAt
        : record.lastAccessedAt;
    return true;
  }

  async deleteExpired(beforeIso: string): Promise<number> {
    let deleted = 0;
    for (const [code, record] of this.links) {
      if (record.expiresAt <= beforeIso) {
        this.links.delete(code);
        deleted++;
      }
    }
    return deleted;
  }

  async deleteByCode(code: string): Promise<boolean> {
    return this.links.delete(code);
  }

  validate(record: LinkRecord): void {
    if (!record.code || record.clickCount < 0) throw new StorageCorruptionError();
  }
}
