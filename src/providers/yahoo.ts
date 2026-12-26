import { parse } from "node-html-parser";
import type { AppConfig } from "../config.js";
import { fetchWithTimeout, readTextWithLimit } from "../http.js";
import { collapseWhitespace } from "../html.js";
import {
  ProviderError,
  type Freshness,
  type SearchOptions,
  type SearchProvider,
  type SearchResult,
} from "./types.js";

const YAHOO_SEARCH_ENDPOINT = "https://search.yahoo.co.jp/search";

const FRESHNESS_PARAM: Record<Freshness, string> = {
  day: "d",
  week: "w",
  month: "m1",
  year: "y",
};

function unwrapYahooUrl(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href, "https://search.yahoo.co.jp");
  } catch {
    return null;
  }

  if (url.hostname === "r.search.yahoo.co.jp") {
    const match = /\/RU=([^/]+)\/RK=/.exec(url.pathname);
    if (match?.[1]) {
      try {
        const decoded = decodeURIComponent(match[1]);
        if (/^https?:\/\//i.test(decoded)) return decoded;
      } catch {
        return null;
      }
    }
    return null;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  return url.toString();
}

export function parseYahooResults(html: string, limit: number): SearchResult[] {
  const root = parse(html, { comment: false });
  const cards = root.querySelectorAll("div.sw-Card.Algo");
  const results: SearchResult[] = [];
  const seen = new Set<string>();

  for (const card of cards) {
    const link = card.querySelector("a.sw-Card__titleInner") ?? card.querySelector("a.sw-Card__title a");
    const href = link?.getAttribute("href");
    if (!link || !href) continue;

    const url = unwrapYahooUrl(href);
    if (!url) continue;

    const title = collapseWhitespace(card.querySelector("h3")?.textContent ?? link.textContent);
    if (!title) continue;

    const snippet = collapseWhitespace(card.querySelector("p.sw-Card__summary")?.textContent ?? "");
    const source =
      collapseWhitespace(card.querySelector(".sw-Cite__textSiteName")?.textContent ?? "") || undefined;

    if (seen.has(url)) continue;
    seen.add(url);

    results.push({
      title,
      url,
      snippet,
      ...(source ? { source } : {}),
    });

    if (results.length >= limit) break;
  }

  if (results.length === 0) {
    const pageText = root.textContent;
    if (/に一致する情報は見つかりません|見つかりませんでした/.test(pageText)) {
      return [];
    }
    if (/captcha|アクセスが集中|しばらく時間をおいて|JavaScriptが無効/i.test(pageText)) {
      throw new ProviderError(
        "Yahoo returned a bot challenge or an empty page. Try again later, or configure an API-backed provider (Brave, Tavily, or SearXNG).",
      );
    }
  }

  return results;
}

export class YahooProvider implements SearchProvider {
  readonly name = "yahoo";

  constructor(private readonly config: AppConfig) {}

  async search({ query, count, freshness }: SearchOptions): Promise<SearchResult[]> {
    const url = new URL(YAHOO_SEARCH_ENDPOINT);
    url.searchParams.set("p", query);
    url.searchParams.set("ei", "UTF-8");
    if (freshness) {
      url.searchParams.set("vd", FRESHNESS_PARAM[freshness]);
    }

    const response = await fetchWithTimeout(
      url,
      {
        headers: {
          "User-Agent": this.config.userAgent,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
        },
      },
      this.config.timeoutMs,
    );

    if (!response.ok) {
      await response.body?.cancel();
      throw new ProviderError(`Yahoo search failed with HTTP ${response.status}`, response.status);
    }

    const html = await readTextWithLimit(response, this.config.maxResponseBytes);
    return parseYahooResults(html, count);
  }
}
