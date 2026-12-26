export const PROVIDER_NAMES = ["yahoo", "brave", "tavily", "searxng"] as const;

export type ProviderName = (typeof PROVIDER_NAMES)[number];
export type ProviderSetting = ProviderName | "auto";

export interface AppConfig {
  provider: ProviderSetting;
  braveApiKey?: string;
  tavilyApiKey?: string;
  searxngUrl?: string;
  userAgent: string;
  timeoutMs: number;
  maxResponseBytes: number;
  maxFetchChars: number;
  allowPrivateUrls: boolean;
}

export const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const DEFAULTS = {
  timeoutMs: 15_000,
  maxResponseBytes: 2_000_000,
  maxFetchChars: 15_000,
} as const;

function readString(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function readInteger(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
  name: string,
): number {
  const raw = readString(value);
  if (!raw) return fallback;

  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max} (received "${raw}")`);
  }
  return parsed;
}

function readBoolean(value: string | undefined): boolean {
  const raw = readString(value)?.toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

function readProvider(value: string | undefined): ProviderSetting {
  const raw = readString(value)?.toLowerCase() ?? "auto";
  if (raw === "auto") return "auto";
  if ((PROVIDER_NAMES as readonly string[]).includes(raw)) {
    return raw as ProviderName;
  }
  throw new Error(
    `SEARCH_PROVIDER must be one of: auto, ${PROVIDER_NAMES.join(", ")} (received "${raw}")`,
  );
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const searxngUrl = readString(env.SEARXNG_URL)?.replace(/\/+$/, "");

  return {
    provider: readProvider(env.SEARCH_PROVIDER),
    braveApiKey: readString(env.BRAVE_API_KEY),
    tavilyApiKey: readString(env.TAVILY_API_KEY),
    searxngUrl,
    userAgent: readString(env.WEBSEARCH_USER_AGENT) ?? DEFAULT_USER_AGENT,
    timeoutMs: readInteger(
      env.WEBSEARCH_TIMEOUT_MS,
      DEFAULTS.timeoutMs,
      1_000,
      120_000,
      "WEBSEARCH_TIMEOUT_MS",
    ),
    maxResponseBytes: readInteger(
      env.WEBSEARCH_MAX_RESPONSE_BYTES,
      DEFAULTS.maxResponseBytes,
      100_000,
      20_000_000,
      "WEBSEARCH_MAX_RESPONSE_BYTES",
    ),
    maxFetchChars: readInteger(
      env.WEBSEARCH_MAX_CHARS,
      DEFAULTS.maxFetchChars,
      500,
      50_000,
      "WEBSEARCH_MAX_CHARS",
    ),
    allowPrivateUrls: readBoolean(env.WEBSEARCH_ALLOW_PRIVATE_URLS),
  };
}

/**
 * Resolve the provider that will actually be used.
 *
 * In `auto` mode, API-backed providers win over the keyless Yahoo fallback:
 * Brave -> Tavily -> SearXNG -> Yahoo.
 */
export function resolveProviderName(config: AppConfig): ProviderName {
  if (config.provider !== "auto") {
    if (config.provider === "brave" && !config.braveApiKey) {
      throw new Error("SEARCH_PROVIDER=brave requires BRAVE_API_KEY to be set");
    }
    if (config.provider === "tavily" && !config.tavilyApiKey) {
      throw new Error("SEARCH_PROVIDER=tavily requires TAVILY_API_KEY to be set");
    }
    if (config.provider === "searxng" && !config.searxngUrl) {
      throw new Error("SEARCH_PROVIDER=searxng requires SEARXNG_URL to be set");
    }
    return config.provider;
  }

  if (config.braveApiKey) return "brave";
  if (config.tavilyApiKey) return "tavily";
  if (config.searxngUrl) return "searxng";
  return "yahoo";
}
