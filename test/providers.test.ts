import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import { BraveProvider } from "../src/providers/brave.js";
import { SearxngProvider } from "../src/providers/searxng.js";
import { TavilyProvider } from "../src/providers/tavily.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("BraveProvider", () => {
  it("maps Brave results and sends the expected query parameters", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          web: {
            results: [
              {
                title: "Brave <strong>result</strong>",
                url: "https://example.com/brave",
                description: "A <strong>snippet</strong>.",
                page_age: "2026-01-02T00:00:00",
                meta_url: { hostname: "example.com" },
              },
            ],
          },
        }),
        { headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const provider = new BraveProvider(loadConfig({ SEARCH_PROVIDER: "brave", BRAVE_API_KEY: "secret" }));
    const results = await provider.search({ query: "test query", count: 3, freshness: "week" });

    expect(results).toEqual([
      {
        title: "Brave result",
        url: "https://example.com/brave",
        snippet: "A snippet.",
        source: "example.com",
        publishedAt: "2026-01-02T00:00:00",
      },
    ]);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.searchParams.get("q")).toBe("test query");
    expect(url.searchParams.get("count")).toBe("3");
    expect(url.searchParams.get("freshness")).toBe("pw");
    expect((init.headers as Record<string, string>)["X-Subscription-Token"]).toBe("secret");
  });

  it("surfaces API errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: { message: "Invalid API key" } }), { status: 401 })),
    );

    const provider = new BraveProvider(loadConfig({ SEARCH_PROVIDER: "brave", BRAVE_API_KEY: "bad" }));
    await expect(provider.search({ query: "test", count: 1 })).rejects.toThrow(/Invalid API key/);
  });
});

describe("TavilyProvider", () => {
  it("maps Tavily results and sends time_range", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          results: [
            {
              title: "Tavily result",
              url: "https://example.com/tavily",
              content: "Tavily snippet",
              published_date: "2026-01-03",
            },
          ],
        }),
        { headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const provider = new TavilyProvider(loadConfig({ SEARCH_PROVIDER: "tavily", TAVILY_API_KEY: "secret" }));
    const results = await provider.search({ query: "test query", count: 2, freshness: "month" });

    expect(results).toEqual([
      {
        title: "Tavily result",
        url: "https://example.com/tavily",
        snippet: "Tavily snippet",
        publishedAt: "2026-01-03",
      },
    ]);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.tavily.com/search");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer secret");
    expect(JSON.parse(init.body as string)).toMatchObject({
      query: "test query",
      max_results: 2,
      time_range: "month",
    });
  });
});

describe("SearxngProvider", () => {
  it("maps SearXNG results", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            results: [
              {
                title: "SearXNG result",
                url: "https://example.com/searx",
                content: "SearXNG snippet",
                engine: "duckduckgo",
                publishedDate: "2026-01-04",
              },
            ],
          }),
          { headers: { "content-type": "application/json; charset=utf-8" } },
        ),
      ),
    );

    const provider = new SearxngProvider(
      loadConfig({ SEARCH_PROVIDER: "searxng", SEARXNG_URL: "https://searx.example.com/" }),
    );
    const results = await provider.search({ query: "test", count: 1, freshness: "day" });

    expect(results).toEqual([
      {
        title: "SearXNG result",
        url: "https://example.com/searx",
        snippet: "SearXNG snippet",
        source: "duckduckgo",
        publishedAt: "2026-01-04",
      },
    ]);
  });

  it("explains how to enable JSON when an instance returns HTML", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>not json</html>", { headers: { "content-type": "text/html" } })),
    );

    const provider = new SearxngProvider(
      loadConfig({ SEARCH_PROVIDER: "searxng", SEARXNG_URL: "https://searx.example.com" }),
    );
    await expect(provider.search({ query: "test", count: 1 })).rejects.toThrow(/JSON output format/);
  });
});
