import { LinkRecord } from "./link";

export interface LinkRepository {
  insert(record: LinkRecord): Promise<void>;
  getByCode(code: string): Promise<LinkRecord | null>;
  recordClick(code: string, increment: number, accessedAt: string): Promise<boolean>;
  deleteExpired(beforeIso: string): Promise<number>;
  deleteByCode(code: string): Promise<boolean>;
}
