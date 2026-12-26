export type Freshness = "day" | "week" | "month" | "year";

export interface SearchOptions {
  query: string;
  count: number;
  freshness?: Freshness;
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  source?: string;
  publishedAt?: string;
}

export interface SearchProvider {
  readonly name: string;
  search(options: SearchOptions): Promise<SearchResult[]>;
}

export class ProviderError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "ProviderError";
    this.status = status;
  }
}
