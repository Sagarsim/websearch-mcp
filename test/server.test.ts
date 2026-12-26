import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import { createServer } from "../src/server.js";

const YAHOO_HTML = `
  <div class="sw-CardBase">
    <div class="sw-Card Algo">
      <section>
        <div class="sw-Card__title">
          <a href="https://example.com/result" class="sw-Card__titleInner">
            <h3><span>Example Result</span></h3>
            <span class="sw-Cite__textSiteName">Example</span>
          </a>
        </div>
        <p class="sw-Card__summary">An example snippet.</p>
      </section>
    </div>
  </div>
`;

const PAGE_HTML = `
  <html>
    <head><title>Example Page</title></head>
    <body><article><h1>Example</h1><p>Page body text.</p></article></body>
  </html>
`;

afterEach(() => {
  vi.unstubAllGlobals();
});

function textOf(result: unknown): string {
  if (!result || typeof result !== "object" || !("content" in result) || !Array.isArray(result.content)) {
    return "";
  }

  return result.content
    .filter(
      (item): item is { type: string; text?: string } =>
        Boolean(item) && typeof item === "object" && "type" in item,
    )
    .filter((item) => item.type === "text")
    .map((item) => item.text ?? "")
    .join("\n");
}

function structuredOf(result: unknown): Record<string, unknown> {
  if (
    result &&
    typeof result === "object" &&
    "structuredContent" in result &&
    result.structuredContent &&
    typeof result.structuredContent === "object"
  ) {
    return result.structuredContent as Record<string, unknown>;
  }
  return {};
}

async function connectTestServer() {
  const server = createServer(loadConfig({ SEARCH_PROVIDER: "yahoo" }));
  const client = new Client({ name: "test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

describe("MCP server", () => {
  it("lists the web_search and fetch_page tools", async () => {
    const { client, close } = await connectTestServer();

    try {
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name)).toEqual(["web_search", "fetch_page"]);
      expect(tools[0]?.inputSchema.required).toContain("query");
      expect(tools[1]?.inputSchema.required).toContain("url");
    } finally {
      await close();
    }
  });

  it("returns text and structured content from web_search", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(YAHOO_HTML, { headers: { "content-type": "text/html" } })),
    );

    const { client, close } = await connectTestServer();

    try {
      const result = await client.callTool(
        {
          name: "web_search",
          arguments: { query: "example", count: 1 },
        },
        CallToolResultSchema,
      );

      expect(result.isError).toBeFalsy();
      expect(textOf(result)).toContain("Example Result");
      expect(structuredOf(result)).toMatchObject({
        query: "example",
        provider: "yahoo",
        results: [
          {
            title: "Example Result",
            url: "https://example.com/result",
            snippet: "An example snippet.",
            source: "Example",
          },
        ],
      });
    } finally {
      await close();
    }
  });

  it("returns text and structured content from fetch_page", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(PAGE_HTML, { headers: { "content-type": "text/html" } })),
    );

    const { client, close } = await connectTestServer();

    try {
      const result = await client.callTool(
        {
          name: "fetch_page",
          arguments: { url: "http://93.184.216.34/page", max_chars: 1000 },
        },
        CallToolResultSchema,
      );

      expect(result.isError).toBeFalsy();
      expect(textOf(result)).toContain("Example Page");
      expect(structuredOf(result)).toMatchObject({
        url: "http://93.184.216.34/page",
        finalUrl: "http://93.184.216.34/page",
        title: "Example Page",
        contentType: "text/html",
        truncated: false,
      });
      expect(structuredOf(result).content).toContain("# Example");
    } finally {
      await close();
    }
  });

  it("returns tool errors instead of throwing for blocked URLs", async () => {
    const { client, close } = await connectTestServer();

    try {
      const result = await client.callTool(
        {
          name: "fetch_page",
          arguments: { url: "http://127.0.0.1:8080/secret" },
        },
        CallToolResultSchema,
      );

      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/Blocked private or reserved address/);
    } finally {
      await close();
    }
  });
});
