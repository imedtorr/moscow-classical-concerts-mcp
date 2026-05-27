import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerSearchConcertsTool } from "./searchConcerts.js";
import { registerGetVenueInfoTool } from "./getVenueInfo.js";
import { registerGetTodayClassicalEventsTool } from "./getTodayClassicalEvents.js";
import { registerRecommendConcertsByMoodTool } from "./recommendConcertsByMood.js";

/** Регистрирует все MCP tools на сервере */
export function registerAllTools(server: McpServer): void {
  registerSearchConcertsTool(server);
  registerGetVenueInfoTool(server);
  registerGetTodayClassicalEventsTool(server);
  registerRecommendConcertsByMoodTool(server);
}
