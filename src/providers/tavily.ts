import type { AppConfig } from "../config.js";
import {
  extractApiError,
  fetchWithTimeout,
  readErrorBody,
  readTextWithLimit,
} from "../http.js";
import { collapseWhitespace } from "../html.js";
import {
  ProviderError,
  type SearchOptions,
  type SearchProvider,
  type SearchResult,
} from "./types.js";

const TAVILY_SEARCH_ENDPOINT = "https://api.tavily.com/search";

interface TavilyResult {
  title?: string;
  url?: string;
  content?: string;
  published_date?: string;
}

interface TavilyResponse {
  results?: TavilyResult[];
}

export class TavilyProvider implements SearchProvider {
  readonly name = "tavily";

  constructor(private readonly config: AppConfig) {
    if (!config.tavilyApiKey) {
      throw new Error("TAVILY_API_KEY is required for the Tavily provider");
    }
  }

  async search({ query, count, freshness }: SearchOptions): Promise<SearchResult[]> {
    const payload: Record<string, unknown> = {
      query,
      max_results: Math.min(Math.max(count, 1), 20),
      search_depth: "basic",
      topic: "general",
      include_answer: false,
      include_raw_content: false,
      include_images: false,
      include_published_date: true,
    };
    if (freshness) {
      payload.time_range = freshness;
    }

    const response = await fetchWithTimeout(
      TAVILY_SEARCH_ENDPOINT,
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.config.tavilyApiKey as string}`,
        },
        body: JSON.stringify(payload),
      },
      this.config.timeoutMs,
    );

    if (!response.ok) {
      const body = await readErrorBody(response);
      throw new ProviderError(
        `Tavily API error (HTTP ${response.status}): ${extractApiError(body)}`,
        response.status,
      );
    }

    const text = await readTextWithLimit(response, this.config.maxResponseBytes);
    let data: TavilyResponse;
    try {
      data = JSON.parse(text) as TavilyResponse;
    } catch {
      throw new ProviderError("Tavily API returned invalid JSON");
    }

    const results: SearchResult[] = [];
    for (const item of data.results ?? []) {
      if (!item.url || !item.title) continue;

      const publishedAt = item.published_date ? collapseWhitespace(item.published_date) : undefined;
      results.push({
        title: collapseWhitespace(item.title),
        url: item.url,
        snippet: collapseWhitespace(item.content ?? ""),
        ...(publishedAt ? { publishedAt } : {}),
      });

      if (results.length >= count) break;
    }

    return results;
  }
}
