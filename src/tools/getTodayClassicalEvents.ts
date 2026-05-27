import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getTodayConcerts, concertToPayload } from "../utils/concertRepository.js";
import { formatErrorForMcp } from "../utils/errors.js";
import { toIsoDateOnly } from "../utils/dates.js";
import { logger } from "../utils/logger.js";
import { errorResult, textResult } from "../utils/response.js";

export function registerGetTodayClassicalEventsTool(server: McpServer): void {
  server.registerTool(
    "get_today_classical_events",
    {
      title: "Концерты классической музыки сегодня",
      description:
        "Возвращает список концертов классической музыки в Москве на сегодня (по московскому времени). Без параметров.",
      inputSchema: {},
    },
    async () => {
      try {
        logger.info("get_today_classical_events called");
        const concerts = await getTodayConcerts();
        const today = toIsoDateOnly(new Date());

        return textResult(
          {
            date: today,
            timezone: "Europe/Moscow",
            count: concerts.length,
            concerts: concerts.map(concertToPayload),
          },
          concerts.length
            ? `Сегодня (${today}) в Москве ${concerts.length} концерт(ов).`
            : `На сегодня (${today}) классических концертов в базе не найдено.`,
        );
      } catch (error) {
        logger.error("get_today_classical_events failed", { error });
        return errorResult(formatErrorForMcp(error));
      }
    },
  );
}
