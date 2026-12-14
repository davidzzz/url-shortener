import { DuplicateCodeError } from "../../domain/errors";
import { LinkRecord } from "../../domain/link";
import { LinkRepository } from "../../domain/repository";

export class AlternateLinkRepository implements LinkRepository {
  private readonly records = new Map<string, LinkRecord>();

  async insert(record: LinkRecord): Promise<void> {
    if (this.records.has(record.code)) throw new DuplicateCodeError(record.code);
    this.records.set(record.code, { ...record });
  }

  async getByCode(code: string): Promise<LinkRecord | null> {
    const record = this.records.get(code);
    return record ? { ...record } : null;
  }

  async recordClick(code: string, increment: number, accessedAt: string): Promise<boolean> {
    const record = this.records.get(code);
    if (!record) return false;
    record.clickCount += increment;
    if (record.lastAccessedAt === null || record.lastAccessedAt < accessedAt) {
      record.lastAccessedAt = accessedAt;
    }
    return true;
  }

  async deleteExpired(beforeIso: string): Promise<number> {
    let deleted = 0;
    for (const [code, record] of this.records) {
      if (record.expiresAt <= beforeIso) {
        this.records.delete(code);
        deleted++;
      }
    }
    return deleted;
  }

  async deleteByCode(code: string): Promise<boolean> {
    return this.records.delete(code);
  }
}
