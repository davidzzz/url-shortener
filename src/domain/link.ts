export interface LinkRecord {
  code: string;
  longUrl: string;
  createdAt: string;
  expiresAt: string;
  clickCount: number;
  lastAccessedAt: string | null;
}

export interface CreateLinkResponse {
  code: string;
  shortUrl: string;
  longUrl: string;
  createdAt: string;
  expiresAt: string;
}
