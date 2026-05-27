import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { findVenueByName } from "../utils/concertRepository.js";
import { formatErrorForMcp } from "../utils/errors.js";
import { logger } from "../utils/logger.js";
import { errorResult, textResult } from "../utils/response.js";

const inputSchema = z.object({
  venue_name: z
    .string()
    .min(1)
    .describe("Название или часть названия площадки, например «Консерватория» или «ММДМ»"),
});

export function registerGetVenueInfoTool(server: McpServer): void {
  server.registerTool(
    "get_venue_info",
    {
      title: "Информация о концертной площадке",
      description:
        "Возвращает адрес, описание и ближайшее метро для концертной площадки в Москве.",
      inputSchema: {
        venue_name: inputSchema.shape.venue_name,
      },
    },
    async (args) => {
      try {
        const { venue_name } = inputSchema.parse(args);
        logger.info("get_venue_info called", { venue_name });

        const venue = await findVenueByName(venue_name);

        return textResult({
          name: venue.name,
          address: venue.address,
          description: venue.description,
          metro: venue.metro,
          aliases: venue.aliases,
        });
      } catch (error) {
        logger.error("get_venue_info failed", { error });
        return errorResult(formatErrorForMcp(error));
      }
    },
  );
}
