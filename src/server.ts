import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadConfig, type AppConfig } from "./config.js";
import { fetchPage } from "./fetch-page.js";
import { formatPage, formatSearchResults } from "./format.js";
import { createProvider } from "./providers/index.js";

export const SERVER_NAME = "websearch-mcp";
export const SERVER_VERSION = "1.0.0";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toolError(message: string) {
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: message }],
  };
}

export function createServer(config: AppConfig = loadConfig()): McpServer {
  const provider = createProvider(config);

  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      capabilities: { tools: {} },
      instructions:
        "Use web_search to find current information on the web, then use fetch_page to read promising results in full. Cite the URLs you use.",
    },
  );

  server.registerTool(
    "web_search",
    {
      title: "Web Search",
      description:
        "Search the web for current information. Returns ranked results with titles, URLs, and snippets. Use fetch_page to read a result in full.",
      inputSchema: {
        query: z
          .string()
          .trim()
          .min(1)
          .max(400)
          .describe("The search query, e.g. 'latest Node.js release notes'."),
        count: z
          .number()
          .int()
          .min(1)
          .max(10)
          .default(5)
          .describe("Number of results to return (1-10)."),
        freshness: z
          .enum(["day", "week", "month", "year"])
          .optional()
          .describe("Only return results from the last day, week, month, or year."),
      },
      outputSchema: {
        query: z.string(),
        provider: z.string(),
        results: z.array(
          z.object({
            title: z.string(),
            url: z.string(),
            snippet: z.string(),
            source: z.string().optional(),
            publishedAt: z.string().optional(),
          }),
        ),
      },
      annotations: {
        title: "Web Search",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ query, count, freshness }) => {
      try {
        const results = await provider.search({ query, count, freshness });
        const structuredContent = {
          query,
          provider: provider.name,
          results,
        };

        return {
          content: [{ type: "text", text: formatSearchResults(query, provider.name, results) }],
          structuredContent,
        };
      } catch (error) {
        return toolError(`Web search failed: ${errorMessage(error)}`);
      }
    },
  );

  server.registerTool(
    "fetch_page",
    {
      title: "Fetch Page",
      description:
        "Fetch a public web page and return its readable content as Markdown or plain text. Useful for reading search results, documentation, articles, and other pages in full.",
      inputSchema: {
        url: z
          .string()
          .trim()
          .url()
          .refine((value) => /^https?:\/\//i.test(value), "URL must use http:// or https://")
          .describe("The HTTP or HTTPS URL to fetch."),
        max_chars: z
          .number()
          .int()
          .min(500)
          .max(50_000)
          .default(config.maxFetchChars)
          .describe("Maximum number of characters to return (500-50000)."),
        format: z
          .enum(["markdown", "text"])
          .default("markdown")
          .describe("Output format for HTML pages: 'markdown' (default) or 'text'."),
      },
      outputSchema: {
        url: z.string(),
        finalUrl: z.string(),
        title: z.string(),
        content: z.string(),
        contentType: z.string(),
        truncated: z.boolean(),
      },
      annotations: {
        title: "Fetch Page",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ url, max_chars, format }) => {
      try {
        const page = await fetchPage({ url, maxChars: max_chars, format }, config);
        return {
          content: [{ type: "text", text: formatPage(page) }],
          structuredContent: { ...page },
        };
      } catch (error) {
        return toolError(`Page fetch failed: ${errorMessage(error)}`);
      }
    },
  );

  return server;
}
