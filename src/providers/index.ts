import { resolveProviderName, type AppConfig } from "../config.js";
import { BraveProvider } from "./brave.js";
import { SearxngProvider } from "./searxng.js";
import { TavilyProvider } from "./tavily.js";
import type { SearchProvider } from "./types.js";
import { YahooProvider } from "./yahoo.js";

export function createProvider(config: AppConfig): SearchProvider {
  const name = resolveProviderName(config);

  switch (name) {
    case "brave":
      return new BraveProvider(config);
    case "tavily":
      return new TavilyProvider(config);
    case "searxng":
      return new SearxngProvider(config);
    case "yahoo":
      return new YahooProvider(config);
  }
}

export { ProviderError } from "./types.js";
export type { Freshness, SearchOptions, SearchProvider, SearchResult } from "./types.js";
