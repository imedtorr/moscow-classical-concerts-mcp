import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  recommendByMood,
  concertToPayload,
  MOOD_COMPOSERS,
  type MoodType,
} from "../utils/concertRepository.js";
import { formatErrorForMcp, ValidationError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";
import { errorResult, textResult } from "../utils/response.js";

const moodSchema = z.enum(["romantic", "dramatic", "relaxing"]);

const inputSchema = z.object({
  mood: moodSchema.describe(
    "Настроение: romantic (Шопен, Чайковский), dramatic (Верди, Вагнер), relaxing (Дебюсси, Сати)",
  ),
});

const MOOD_LABELS: Record<MoodType, string> = {
  romantic: "романтическое",
  dramatic: "драматическое",
  relaxing: "расслабляющее",
};

export function registerRecommendConcertsByMoodTool(server: McpServer): void {
  server.registerTool(
    "recommend_concerts_by_mood",
    {
      title: "Рекомендации концертов по настроению",
      description:
        "Подбирает концерты по настроению: romantic → Шопен, Чайковский; dramatic → Верди, Вагнер; relaxing → Дебюсси, Сати.",
      inputSchema: {
        mood: inputSchema.shape.mood,
      },
    },
    async (args) => {
      try {
        const { mood } = inputSchema.parse(args);
        logger.info("recommend_concerts_by_mood called", { mood });

        const concerts = await recommendByMood(mood as MoodType);

        return textResult(
          {
            mood,
            mood_label: MOOD_LABELS[mood as MoodType],
            associated_composers: MOOD_COMPOSERS[mood as MoodType],
            count: concerts.length,
            concerts: concerts.map(concertToPayload),
          },
          concerts.length
            ? `Рекомендации для настроения «${MOOD_LABELS[mood as MoodType]}»: ${concerts.length} концерт(ов).`
            : `Для настроения «${mood}» концерты не найдены.`,
        );
      } catch (error) {
        if (error instanceof z.ZodError) {
          return errorResult(
            new ValidationError(
              `Недопустимое настроение. Используйте: romantic, dramatic, relaxing. Детали: ${error.message}`,
            ).message,
          );
        }
        logger.error("recommend_concerts_by_mood failed", { error });
        return errorResult(formatErrorForMcp(error));
      }
    },
  );
}
