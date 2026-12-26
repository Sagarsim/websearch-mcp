import type { AppConfig } from "../config.js";
import {
  extractApiError,
  fetchWithTimeout,
  readErrorBody,
  readTextWithLimit,
} from "../http.js";
import { collapseWhitespace, stripHtml } from "../html.js";
import {
  ProviderError,
  type Freshness,
  type SearchOptions,
  type SearchProvider,
  type SearchResult,
} from "./types.js";

const BRAVE_SEARCH_ENDPOINT = "https://api.search.brave.com/res/v1/web/search";

const FRESHNESS_PARAM: Record<Freshness, string> = {
  day: "pd",
  week: "pw",
  month: "pm",
  year: "py",
};

interface BraveResult {
  title?: string;
  url?: string;
  description?: string;
  page_age?: string;
  meta_url?: {
    hostname?: string;
  };
}

interface BraveResponse {
  web?: {
    results?: BraveResult[];
  };
}

export class BraveProvider implements SearchProvider {
  readonly name = "brave";

  constructor(private readonly config: AppConfig) {
    if (!config.braveApiKey) {
      throw new Error("BRAVE_API_KEY is required for the Brave provider");
    }
  }

  async search({ query, count, freshness }: SearchOptions): Promise<SearchResult[]> {
    const url = new URL(BRAVE_SEARCH_ENDPOINT);
    url.searchParams.set("q", query);
    url.searchParams.set("count", String(Math.min(Math.max(count, 1), 20)));
    url.searchParams.set("safesearch", "moderate");
    if (freshness) {
      url.searchParams.set("freshness", FRESHNESS_PARAM[freshness]);
    }

    const response = await fetchWithTimeout(
      url,
      {
        headers: {
          Accept: "application/json",
          "X-Subscription-Token": this.config.braveApiKey as string,
        },
      },
      this.config.timeoutMs,
    );

    if (!response.ok) {
      const body = await readErrorBody(response);
      throw new ProviderError(
        `Brave Search API error (HTTP ${response.status}): ${extractApiError(body)}`,
        response.status,
      );
    }

    const text = await readTextWithLimit(response, this.config.maxResponseBytes);
    let data: BraveResponse;
    try {
      data = JSON.parse(text) as BraveResponse;
    } catch {
      throw new ProviderError("Brave Search API returned invalid JSON");
    }

    const items = data.web?.results ?? [];
    const results: SearchResult[] = [];

    for (const item of items) {
      if (!item.url || !item.title) continue;

      const source = item.meta_url?.hostname
        ? collapseWhitespace(item.meta_url.hostname)
        : undefined;
      const publishedAt = item.page_age ? collapseWhitespace(item.page_age) : undefined;

      results.push({
        title: stripHtml(item.title),
        url: item.url,
        snippet: stripHtml(item.description ?? ""),
        ...(source ? { source } : {}),
        ...(publishedAt ? { publishedAt } : {}),
      });

      if (results.length >= count) break;
    }

    return results;
  }
}
