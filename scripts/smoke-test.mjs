#!/usr/bin/env node

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const env = Object.fromEntries(
  Object.entries(process.env).filter((entry) => entry[1] !== undefined),
);

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["dist/index.js"],
  cwd: process.cwd(),
  env,
  stderr: "inherit",
});

const client = new Client({ name: "websearch-mcp-smoke-test", version: "1.0.0" });

function textOf(result) {
  return (result.content ?? [])
    .filter((item) => item.type === "text")
    .map((item) => item.text)
    .join("\n");
}

try {
  await client.connect(transport);

  const { tools } = await client.listTools();
  const names = tools.map((tool) => tool.name);
  console.log(`Tools: ${names.join(", ")}`);

  for (const expected of ["web_search", "fetch_page"]) {
    if (!names.includes(expected)) {
      throw new Error(`Missing expected tool: ${expected}`);
    }
  }

  const query = process.env.SMOKE_QUERY ?? "Model Context Protocol";
  const search = await client.callTool({
    name: "web_search",
    arguments: { query, count: 3 },
  });

  console.log("\n--- web_search ---");
  console.log(textOf(search));

  if (search.isError) {
    throw new Error("web_search returned an error");
  }

  const results = search.structuredContent?.results;
  if (!Array.isArray(results) || results.length === 0) {
    throw new Error("web_search returned no structured results");
  }

  const page = await client.callTool({
    name: "fetch_page",
    arguments: { url: results[0].url, max_chars: 1500 },
  });

  console.log("\n--- fetch_page ---");
  console.log(textOf(page).slice(0, 1200));

  if (page.isError) {
    throw new Error("fetch_page returned an error");
  }

  console.log("\nSmoke test passed.");
} catch (error) {
  console.error("\nSmoke test failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await client.close().catch(() => {});
}
