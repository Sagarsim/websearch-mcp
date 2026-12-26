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

interface SearxngResult {
  title?: string;
  url?: string;
  content?: string;
  engine?: string;
  publishedDate?: string;
}

interface SearxngResponse {
  results?: SearxngResult[];
}

export class SearxngProvider implements SearchProvider {
  readonly name = "searxng";

  constructor(private readonly config: AppConfig) {
    if (!config.searxngUrl) {
      throw new Error("SEARXNG_URL is required for the SearXNG provider");
    }

    try {
      const parsed = new URL(config.searxngUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("unsupported protocol");
      }
    } catch {
      throw new Error(`SEARXNG_URL must be a valid http(s) URL (received "${config.searxngUrl}")`);
    }
  }

  async search({ query, count, freshness }: SearchOptions): Promise<SearchResult[]> {
    const url = new URL(`${this.config.searxngUrl as string}/search`);
    url.searchParams.set("q", query);
    url.searchParams.set("format", "json");
    url.searchParams.set("categories", "general");
    if (freshness) {
      url.searchParams.set("time_range", freshness);
    }

    const response = await fetchWithTimeout(
      url,
      {
        headers: {
          Accept: "application/json",
          "User-Agent": this.config.userAgent,
        },
      },
      this.config.timeoutMs,
    );

    if (!response.ok) {
      const body = await readErrorBody(response);
      throw new ProviderError(
        `SearXNG error (HTTP ${response.status}): ${extractApiError(body)}`,
        response.status,
      );
    }

    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (!contentType.includes("json")) {
      await response.body?.cancel();
      throw new ProviderError(
        "SearXNG did not return JSON. Enable the JSON output format in your SearXNG settings (search.formats: [html, json]).",
      );
    }

    const text = await readTextWithLimit(response, this.config.maxResponseBytes);
    let data: SearxngResponse;
    try {
      data = JSON.parse(text) as SearxngResponse;
    } catch {
      throw new ProviderError("SearXNG returned invalid JSON");
    }

    const results: SearchResult[] = [];
    for (const item of data.results ?? []) {
      if (!item.url || !item.title) continue;

      const source = item.engine ? collapseWhitespace(item.engine) : undefined;
      const publishedAt = item.publishedDate ? collapseWhitespace(item.publishedDate) : undefined;

      results.push({
        title: collapseWhitespace(item.title),
        url: item.url,
        snippet: collapseWhitespace(item.content ?? ""),
        ...(source ? { source } : {}),
        ...(publishedAt ? { publishedAt } : {}),
      });

      if (results.length >= count) break;
    }

    return results;
  }
}
