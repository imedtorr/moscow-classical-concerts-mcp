import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { searchConcerts, concertToPayload } from "../utils/concertRepository.js";
import { formatErrorForMcp } from "../utils/errors.js";
import { logger } from "../utils/logger.js";
import { errorResult, textResult } from "../utils/response.js";

const inputSchema = z.object({
  query: z.string().min(1).describe("Поисковый запрос: композитор, жанр, площадка, «орган», «выходные» и т.д."),
  date_from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Формат YYYY-MM-DD")
    .optional()
    .describe("Начало периода (включительно), ISO дата"),
  date_to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Формат YYYY-MM-DD")
    .optional()
    .describe("Конец периода (включительно), ISO дата"),
});

export function registerSearchConcertsTool(server: McpServer): void {
  server.registerTool(
    "search_concerts",
    {
      title: "Поиск концертов классической музыки",
      description:
        "Ищет концерты классической музыки в Москве в реальном времени через Tavily (афиши и сайты площадок). Поддерживает фильтр по датам. Результаты ранжируются: сегодня → престижные залы → совпадение композитора. Требуется TAVILY_API_KEY в .env.",
      inputSchema: {
        query: inputSchema.shape.query,
        date_from: inputSchema.shape.date_from,
        date_to: inputSchema.shape.date_to,
      },
    },
    async (args) => {
      try {
        const parsed = inputSchema.parse(args);
        logger.info("search_concerts called", parsed);

        const concerts = await searchConcerts({
          query: parsed.query,
          dateFrom: parsed.date_from,
          dateTo: parsed.date_to,
        });

        const payload = {
          count: concerts.length,
          query: parsed.query,
          filters: {
            date_from: parsed.date_from ?? null,
            date_to: parsed.date_to ?? null,
          },
          concerts: concerts.map(concertToPayload),
        };

        return textResult(
          payload,
          concerts.length
            ? `Найдено концертов: ${concerts.length}`
            : "Концерты по запросу не найдены. Попробуйте расширить период или изменить запрос.",
        );
      } catch (error) {
        logger.error("search_concerts failed", { error });
        return errorResult(formatErrorForMcp(error));
      }
    },
  );
}
