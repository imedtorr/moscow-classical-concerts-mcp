import type { Concert, Venue } from "./concertRepository.js";
import { isSameMoscowDay } from "./dates.js";

export interface RankingContext {
  query?: string;
  now?: Date;
}

/**
 * Ранжирование результатов поиска:
 * 1. Концерты сегодня — выше
 * 2. Известные залы (prestige) — выше
 * 3. Совпадение композитора из query — выше
 */
export function rankConcerts(
  concerts: Concert[],
  venuesById: Map<string, Venue>,
  context: RankingContext = {},
): Concert[] {
  const now = context.now ?? new Date();
  const queryLower = (context.query ?? "").toLowerCase().trim();

  return [...concerts].sort((a, b) => score(b, now, queryLower, venuesById) - score(a, now, queryLower, venuesById));
}

function score(
  concert: Concert,
  now: Date,
  queryLower: string,
  venuesById: Map<string, Venue>,
): number {
  let total = 0;

  if (isSameMoscowDay(concert.date, now)) {
    total += 100;
  }

  const venue = venuesById.get(concert.venueId);
  if (venue) {
    total += venue.prestige * 5;
  }

  if (queryLower) {
    const composerHit = concert.composers.some((c) =>
      queryLower.includes(c.toLowerCase()) || c.toLowerCase().includes(queryLower),
    );
    if (composerHit) {
      total += 80;
    }

    const titleHit = concert.title.toLowerCase().includes(queryLower);
    if (titleHit) {
      total += 40;
    }

    const tagHit = concert.tags.some((t) => queryLower.includes(t) || t.includes(queryLower));
    if (tagHit) {
      total += 25;
    }

    if (venue) {
      const venueNames = [venue.name, ...venue.aliases].map((n) => n.toLowerCase());
      if (venueNames.some((n) => queryLower.includes(n) || n.includes(queryLower))) {
        total += 50;
      }
    }
  }

  // Ближайшие по дате чуть выше при прочих равных
  const daysUntil = (concert.date.getTime() - now.getTime()) / (24 * 60 * 60 * 1000);
  if (daysUntil >= 0 && daysUntil < 7) {
    total += Math.max(0, 10 - daysUntil);
  }

  return total;
}
