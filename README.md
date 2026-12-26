# websearch-mcp

A [Model Context Protocol](https://modelcontextprotocol.io/) (MCP) server that gives AI assistants two tools:

- **`web_search`** — search the web and get ranked titles, URLs, and snippets.
- **`fetch_page`** — fetch a public web page and turn it into readable Markdown or plain text.

It works out of the box with no API key, and can use Brave Search, Tavily, or a self-hosted SearXNG instance when you want an API-backed provider.

## Features

- Zero-config default search provider (Yahoo! JAPAN web search).
- Optional API-backed providers: Brave, Tavily, and SearXNG.
- Freshness filters: past day, week, month, or year.
- Readable page extraction with article detection, clutter removal, and absolute links.
- Markdown or plain-text page output with configurable truncation.
- Structured tool results (`structuredContent`) plus human-readable text.
- SSRF protection for `fetch_page`: blocks private/reserved IPs, validates every redirect, and rejects embedded credentials.
- Timeouts and response-size limits on every outbound request.
- Stdio transport, compatible with Claude Desktop, Cursor, VS Code, OpenCode, and other MCP clients.

## Requirements

- Node.js 20 or newer
- npm

## Quick start

```bash
npm install
npm run build
npm run smoke   # optional live check against the default provider
```

The server entry point is `dist/index.js`.

## Connect an MCP client

Replace `/absolute/path/to/websearch-mcp` with the absolute path to this repository.

### Claude Desktop / Cursor

Add this to your MCP client configuration:

```json
{
  "mcpServers": {
    "websearch": {
      "command": "node",
      "args": ["/absolute/path/to/websearch-mcp/dist/index.js"],
      "env": {
        "SEARCH_PROVIDER": "auto"
      }
    }
  }
}
```

### OpenCode (V2)

Add this to `opencode.jsonc` (project or global config):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "websearch": {
        "type": "local",
        "command": ["node", "/absolute/path/to/websearch-mcp/dist/index.js"],
        "protocol": "legacy",
        "environment": {
          "SEARCH_PROVIDER": "auto"
        }
      }
    }
  }
}
```

`protocol: "legacy"` skips OpenCode's 2026-07-28 probe because this server uses the MCP SDK's 2025-11-25 protocol revision.

### VS Code

Add this to `.vscode/mcp.json`:

```json
{
  "servers": {
    "websearch": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/websearch-mcp/dist/index.js"],
      "env": {
        "SEARCH_PROVIDER": "auto"
      }
    }
  }
}
```

## Tools

### `web_search`

Search the web for current information.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `query` | string | yes | Search query, 1–400 characters. |
| `count` | integer | no | Number of results, 1–10. Default: `5`. |
| `freshness` | `"day" \| "week" \| "month" \| "year"` | no | Only return results from the last day, week, month, or year. |

Example result:

```text
Search results for "Model Context Protocol" (provider: yahoo, 3 results):

1. What is the Model Context Protocol (MCP)?
   URL: https://modelcontextprotocol.io/docs/getting-started/intro
   Source: Model Context Protocol
   MCP (Model Context Protocol) is an open-source standard for connecting AI applications to external systems...
```

Structured content:

```json
{
  "query": "Model Context Protocol",
  "provider": "yahoo",
  "results": [
    {
      "title": "What is the Model Context Protocol (MCP)?",
      "url": "https://modelcontextprotocol.io/docs/getting-started/intro",
      "snippet": "MCP (Model Context Protocol) is an open-source standard...",
      "source": "Model Context Protocol"
    }
  ]
}
```

### `fetch_page`

Fetch a public web page and return its readable content.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `url` | string | yes | HTTP or HTTPS URL to fetch. |
| `max_chars` | integer | no | Maximum characters to return, 500–50000. Default: `15000` (or `WEBSEARCH_MAX_CHARS`). |
| `format` | `"markdown" \| "text"` | no | Output format for HTML pages. Default: `"markdown"`. |

Behavior:

- HTML pages are cleaned (scripts, navigation, sidebars, ads, forms, and similar clutter are removed), the main article/main/body content is selected, and links/images are made absolute.
- JSON responses are pretty-printed.
- Plain text and XML responses are returned as text.
- PDFs and binary content return a clear error.
- Redirects are followed up to 5 hops, with each hop re-validated.
- Content is truncated at a word boundary when possible and marked with `truncated: true`.

Structured content:

```json
{
  "url": "https://example.com/page",
  "finalUrl": "https://example.com/page",
  "title": "Example Page",
  "content": "# Example Page\n\n...",
  "contentType": "text/html",
  "truncated": false
}
```

## Search providers

| Provider | Required environment variable | Notes |
| --- | --- | --- |
| `yahoo` | none | Default keyless fallback. Uses Yahoo! JAPAN web search. May rate-limit or serve a bot challenge under heavy use. Intended for personal/development use. |
| `brave` | `BRAVE_API_KEY` | Brave Search API. Free tier available. Recommended for production. |
| `tavily` | `TAVILY_API_KEY` | Tavily Search API. Free tier available. |
| `searxng` | `SEARXNG_URL` | Self-hosted SearXNG. The instance must allow JSON output (`search.formats: [html, json]`). |

### Provider selection

`SEARCH_PROVIDER` defaults to `auto`. In `auto` mode the server picks the first configured provider in this order:

1. Brave (`BRAVE_API_KEY`)
2. Tavily (`TAVILY_API_KEY`)
3. SearXNG (`SEARXNG_URL`)
4. Yahoo (keyless fallback)

Set `SEARCH_PROVIDER` explicitly to force a provider:

```bash
SEARCH_PROVIDER=brave BRAVE_API_KEY=... node dist/index.js
SEARCH_PROVIDER=tavily TAVILY_API_KEY=... node dist/index.js
SEARCH_PROVIDER=searxng SEARXNG_URL=https://searx.example.com node dist/index.js
SEARCH_PROVIDER=yahoo node dist/index.js
```

If an explicitly selected provider is missing its required configuration, the server exits at startup with a clear error message.

## Configuration

All configuration is via environment variables. See `.env.example` for a template.

| Variable | Default | Description |
| --- | --- | --- |
| `SEARCH_PROVIDER` | `auto` | `auto`, `yahoo`, `brave`, `tavily`, or `searxng`. |
| `BRAVE_API_KEY` | — | Brave Search API subscription token. |
| `TAVILY_API_KEY` | — | Tavily API key. |
| `SEARXNG_URL` | — | Base URL of a SearXNG instance, e.g. `https://searx.example.com`. |
| `WEBSEARCH_TIMEOUT_MS` | `15000` | Per-request timeout in milliseconds (1000–120000). Covers headers and body. |
| `WEBSEARCH_MAX_RESPONSE_BYTES` | `2000000` | Maximum response body size in bytes (100000–20000000). |
| `WEBSEARCH_MAX_CHARS` | `15000` | Default `fetch_page` character limit (500–50000). |
| `WEBSEARCH_ALLOW_PRIVATE_URLS` | `false` | Set to `true` to allow `fetch_page` to access localhost/private IPs. Disables SSRF protection. |
| `WEBSEARCH_USER_AGENT` | Browser-like UA | Override the `User-Agent` header used for search and page requests. |

## Security notes

- `fetch_page` only accepts `http://` and `https://` URLs and rejects URLs with embedded credentials.
- Hostnames are resolved with DNS and every resolved address must be public (`unicast`). Loopback, private, link-local, carrier-grade NAT, multicast, documentation, and other reserved ranges are blocked.
- Redirect targets are validated the same way, and redirect chains are capped at 5 hops.
- Response bodies are streamed with a hard byte limit, and the request timeout remains active while the body is read.
- DNS rebinding is not fully prevented by a pre-flight lookup. For untrusted environments, run the server with network egress restrictions or in a sandbox.
- `WEBSEARCH_ALLOW_PRIVATE_URLS=true` disables the private-address checks. Only use it in trusted local setups.
- API keys are read from the environment and are never logged.
- Search queries are sent to the selected search provider. Do not put secrets in search queries.

## Development

```bash
npm run dev        # run from TypeScript sources with tsx
npm run build      # compile to dist/
npm start          # run the compiled server
npm run typecheck  # TypeScript check
npm test           # unit tests (Vitest)
npm run smoke      # live end-to-end MCP smoke test (requires network)
npm run inspector  # open the MCP Inspector against dist/index.js
```

### Project structure

```text
src/
  index.ts              stdio entry point
  server.ts             MCP server and tool registration
  config.ts             environment parsing and provider selection
  http.ts               fetch timeout, size limits, error helpers
  html.ts               HTML extraction and Markdown conversion
  fetch-page.ts         safe page fetching and SSRF checks
  format.ts             human-readable tool output
  providers/
    index.ts            provider factory
    types.ts            shared provider types
    yahoo.ts            keyless Yahoo! JAPAN provider
    brave.ts            Brave Search API provider
    tavily.ts           Tavily API provider
    searxng.ts          SearXNG JSON API provider
test/                   unit and in-memory MCP tests
scripts/smoke-test.mjs  live stdio MCP smoke test
```

## Troubleshooting

**Yahoo returns a bot challenge or empty page**

Yahoo is a keyless fallback and can rate-limit automated traffic. Configure `BRAVE_API_KEY`, `TAVILY_API_KEY`, or `SEARXNG_URL` for a more reliable provider.

**SearXNG says JSON output is not enabled**

In your SearXNG `settings.yml`, enable JSON in `search.formats`:

```yaml
search:
  formats:
    - html
    - json
```

**`fetch_page` blocks a local URL**

This is intentional. Set `WEBSEARCH_ALLOW_PRIVATE_URLS=true` only if you trust the caller and want to allow local/private addresses.

**The server exits at startup**

Check stderr. Common causes are an invalid `SEARCH_PROVIDER`, a missing API key for an explicitly selected provider, or an invalid numeric setting.

## License

MIT
