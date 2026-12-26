#!/usr/bin/env node

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig, resolveProviderName } from "./config.js";
import { createServer, SERVER_NAME, SERVER_VERSION } from "./server.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const providerName = resolveProviderName(config);
  const server = createServer(config);
  const transport = new StdioServerTransport();

  await server.connect(transport);

  // stdout is reserved for the MCP protocol; diagnostics go to stderr.
  console.error(`${SERVER_NAME} v${SERVER_VERSION} started (search provider: ${providerName})`);

  const shutdown = () => {
    void server.close().finally(() => process.exit(0));
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`${SERVER_NAME} failed to start: ${message}`);
  process.exit(1);
});
