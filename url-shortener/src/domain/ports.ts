export interface UrlRepository {
  save(shortCode: string, longUrl: string): Promise<void>;
  findByShortCode(shortCode: string): Promise<string | null>;
  nextCounterValue(): Promise<number>;
}

export interface UrlCache {
  get(shortCode: string): Promise<string | null>;
  set(shortCode: string, longUrl: string): Promise<void>;
}
