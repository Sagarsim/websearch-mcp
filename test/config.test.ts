import { describe, expect, it } from "vitest";
import { loadConfig, resolveProviderName } from "../src/config.js";

describe("loadConfig", () => {
  it("uses sensible defaults", () => {
    const config = loadConfig({});

    expect(config.provider).toBe("auto");
    expect(config.timeoutMs).toBe(15_000);
    expect(config.maxResponseBytes).toBe(2_000_000);
    expect(config.maxFetchChars).toBe(15_000);
    expect(config.allowPrivateUrls).toBe(false);
    expect(resolveProviderName(config)).toBe("yahoo");
  });

  it("reads provider credentials and trims values", () => {
    const config = loadConfig({
      SEARCH_PROVIDER: " Brave ",
      BRAVE_API_KEY: "  key  ",
      SEARXNG_URL: "https://searx.example.com/",
      WEBSEARCH_TIMEOUT_MS: "30000",
      WEBSEARCH_MAX_CHARS: "20000",
      WEBSEARCH_ALLOW_PRIVATE_URLS: "true",
    });

    expect(config.provider).toBe("brave");
    expect(config.braveApiKey).toBe("key");
    expect(config.searxngUrl).toBe("https://searx.example.com");
    expect(config.timeoutMs).toBe(30_000);
    expect(config.maxFetchChars).toBe(20_000);
    expect(config.allowPrivateUrls).toBe(true);
  });

  it("rejects invalid provider names and numeric settings", () => {
    expect(() => loadConfig({ SEARCH_PROVIDER: "google" })).toThrow(/SEARCH_PROVIDER/);
    expect(() => loadConfig({ WEBSEARCH_TIMEOUT_MS: "10" })).toThrow(/WEBSEARCH_TIMEOUT_MS/);
    expect(() => loadConfig({ WEBSEARCH_MAX_CHARS: "abc" })).toThrow(/WEBSEARCH_MAX_CHARS/);
    expect(() => loadConfig({ WEBSEARCH_MAX_CHARS: "60000" })).toThrow(/WEBSEARCH_MAX_CHARS/);
  });
});

describe("resolveProviderName", () => {
  it("prefers API-backed providers in auto mode", () => {
    expect(resolveProviderName(loadConfig({ BRAVE_API_KEY: "b", TAVILY_API_KEY: "t" }))).toBe("brave");
    expect(resolveProviderName(loadConfig({ TAVILY_API_KEY: "t", SEARXNG_URL: "https://s.example" }))).toBe(
      "tavily",
    );
    expect(resolveProviderName(loadConfig({ SEARXNG_URL: "https://s.example" }))).toBe("searxng");
  });

  it("requires credentials for explicitly selected providers", () => {
    expect(() => resolveProviderName(loadConfig({ SEARCH_PROVIDER: "brave" }))).toThrow(/BRAVE_API_KEY/);
    expect(() => resolveProviderName(loadConfig({ SEARCH_PROVIDER: "tavily" }))).toThrow(/TAVILY_API_KEY/);
    expect(() => resolveProviderName(loadConfig({ SEARCH_PROVIDER: "searxng" }))).toThrow(/SEARXNG_URL/);
  });

  it("allows explicitly selecting the keyless Yahoo provider", () => {
    expect(resolveProviderName(loadConfig({ SEARCH_PROVIDER: "yahoo", BRAVE_API_KEY: "b" }))).toBe("yahoo");
  });
});
