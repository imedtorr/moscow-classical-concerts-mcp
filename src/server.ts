#!/usr/bin/env node
/**
 * MCP Server: классическая музыка в Москве
 *
 * Транспорт: stdio (стандарт для Cursor / Claude Desktop).
 * Cursor запускает этот процесс как дочерний и обменивается JSON-RPC по stdin/stdout.
 */

import "dotenv/config";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerAllTools } from "./tools/index.js";
import { initRepository } from "./utils/concertRepository.js";
import { logger, setLogLevel, type LogLevel } from "./utils/logger.js";

const SERVER_NAME = process.env.MCP_SERVER_NAME ?? "moscow-classical-concerts";
const SERVER_VERSION = process.env.MCP_SERVER_VERSION ?? "1.0.0";

function bootstrapEnv(): void {
  const level = process.env.LOG_LEVEL as LogLevel | undefined;
  if (level) {
    setLogLevel(level);
  }
}

async function main(): Promise<void> {
  bootstrapEnv();
  logger.info("Starting MCP server", { name: SERVER_NAME, version: SERVER_VERSION });

  await initRepository();

  const server = new McpServer({
    name: SERVER_NAME,
    version: SERVER_VERSION,
  });

  registerAllTools(server);

  const transport = new StdioServerTransport();
  await server.connect(transport);

  logger.info("MCP server connected via stdio", {
    tools: [
      "search_concerts",
      "get_venue_info",
      "get_today_classical_events",
      "recommend_concerts_by_mood",
    ],
  });
}

main().catch((error: unknown) => {
  logger.error("Fatal server error", { error });
  process.exit(1);
});
