/**
 * Live-поиск концертов классической музыки в Москве через Tavily.
 */

import { createHash } from "node:crypto";
import { z } from "zod";
import { getTavilyModel, getWebCacheTtlMs } from "../config/tavily.js";
import type { Concert, ConcertSearchFilters, Venue } from "../utils/concertRepository.js";
import {
  addDays,
  endOfDayMoscow,
  parseIsoDate,
  startOfDayMoscow,
  toIsoDateOnly,
} from "../utils/dates.js";
import { logger } from "../utils/logger.js";
import {
  tavilyExtract,
  tavilyResearchCreate,
  tavilyResearchWait,
  tavilySearch,
} from "./tavilyClient.js";

const UNKNOWN_VENUE_ID = "web-unknown";

/** Домены с афишами классической музыки в Москве */
const PREFERRED_DOMAINS = [
  "meloman.ru",
  "mosconsv.ru",
  "mmdm.ru",
  "zaryadyehall.ru",
  "mosphil.ru",
  "philharmonia.ru",
  "kassir.ru",
  "afisha.yandex.ru",
  "kudago.com",
  "concert.ru",
];

const RawWebConcertSchema = z.object({
  title: z.string().min(1),
  venue: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().optional().default("19:00"),
  description: z.string().optional().default(""),
  ticket_url: z.string().optional(),
  composers: z.array(z.string()).optional().default([]),
  tags: z.array(z.string()).optional().default([]),
});

const ResearchOutputSchema = z.object({
  concerts: z.array(RawWebConcertSchema),
});

const CONCERTS_OUTPUT_SCHEMA = {
  properties: {
    concerts: {
      type: "array",
      description:
        "Список концертов классической музыки в Москве с указанными датами в периоде поиска",
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "Название концерта или программы" },
          venue: { type: "string", description: "Название площадки в Москве" },
          date: { type: "string", description: "Дата в формате YYYY-MM-DD (МСК)" },
          time: { type: "string", description: "Время начала HH:MM (МСК)" },
          description: { type: "string", description: "Краткое описание программы" },
          ticket_url: { type: "string", description: "Ссылка на покупку билетов или страницу события" },
          composers: {
            type: "array",
            items: { type: "string" },
            description: "Композиторы в программе",
          },
          tags: {
            type: "array",
            items: { type: "string" },
            description: "Жанры/теги: симфония, орган, хор и т.д.",
          },
        },
        required: ["title", "venue", "date"],
      },
    },
  },
  required: ["concerts"],
};

type CacheEntry = { expiresAt: number; concerts: Concert[] };
const webCache = new Map<string, CacheEntry>();

export type EffectiveDateRange = {
  dateFrom: string;
  dateTo: string;
};

/** Вычисляет диапазон дат для поиска (МСК). */
export function resolveEffectiveDateRange(
  filters: ConcertSearchFilters,
): EffectiveDateRange {
  const now = new Date();
  const today = toIsoDateOnly(now);

  if (filters.dateFrom && filters.dateTo) {
    return { dateFrom: filters.dateFrom, dateTo: filters.dateTo };
  }

  if (filters.dateFrom) {
    const end = addDays(startOfDayMoscow(parseIsoDate(filters.dateFrom)), 30);
    return { dateFrom: filters.dateFrom, dateTo: toIsoDateOnly(end) };
  }

  if (filters.dateTo) {
    const start = addDays(endOfDayMoscow(parseIsoDate(filters.dateTo)), -30);
    return { dateFrom: toIsoDateOnly(start), dateTo: filters.dateTo };
  }

  const q = filters.query.toLowerCase();
  if (q.includes("сегодня") || q.includes("today")) {
    return { dateFrom: today, dateTo: today };
  }

  if (q.includes("завтра") || q.includes("tomorrow")) {
    const tomorrow = toIsoDateOnly(addDays(startOfDayMoscow(now), 1));
    return { dateFrom: tomorrow, dateTo: tomorrow };
  }

  if (q.includes("выходн") || q.includes("weekend")) {
    const start = startOfDayMoscow(now);
    const end = addDays(start, 7);
    return { dateFrom: toIsoDateOnly(start), dateTo: toIsoDateOnly(end) };
  }

  if (q.includes("недел") || q.includes("week")) {
    const start = startOfDayMoscow(now);
    const end = addDays(start, 7);
    return { dateFrom: toIsoDateOnly(start), dateTo: toIsoDateOnly(end) };
  }

  const start = startOfDayMoscow(now);
  const end = addDays(start, 14);
  return { dateFrom: toIsoDateOnly(start), dateTo: toIsoDateOnly(end) };
}

function cacheKey(filters: ConcertSearchFilters, range: EffectiveDateRange): string {
  return JSON.stringify({
    q: filters.query.trim().toLowerCase(),
    from: range.dateFrom,
    to: range.dateTo,
  });
}

function getFromCache(key: string): Concert[] | null {
  const entry = webCache.get(key);
  if (!entry) {
    return null;
  }
  if (Date.now() > entry.expiresAt) {
    webCache.delete(key);
    return null;
  }
  return entry.concerts;
}

function setCache(key: string, concerts: Concert[]): void {
  webCache.set(key, {
    concerts,
    expiresAt: Date.now() + getWebCacheTtlMs(),
  });
}

function buildResearchInput(
  filters: ConcertSearchFilters,
  range: EffectiveDateRange,
): string {
  return [
    "Найди актуальные концерты классической музыки в Москве.",
    `Поисковый запрос пользователя: "${filters.query}".`,
    `Период (включительно, часовой пояс Europe/Moscow): с ${range.dateFrom} по ${range.dateTo}.`,
    "Включай только события в Москве с конкретной датой.",
    "Для каждого концерта укажи: title, venue, date (YYYY-MM-DD), time (HH:MM), description, ticket_url, composers, tags.",
    "Используй официальные сайты площадок и афиш: meloman.ru, mosconsv.ru, mmdm.ru, zaryadyehall.ru, kassir.ru, afisha.yandex.ru.",
    "Не выдумывай события — только реально анонсированные.",
  ].join(" ");
}

function parseResearchContent(content: string | Record<string, unknown>): z.infer<typeof ResearchOutputSchema> {
  if (typeof content === "object" && content !== null) {
    return ResearchOutputSchema.parse(content);
  }

  const text = String(content).trim();
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("Tavily research: не удалось извлечь JSON из ответа");
  }

  return ResearchOutputSchema.parse(JSON.parse(jsonMatch[0]));
}

async function fetchViaResearch(
  filters: ConcertSearchFilters,
  range: EffectiveDateRange,
): Promise<z.infer<typeof ResearchOutputSchema>> {
  const input = buildResearchInput(filters, range);
  const created = await tavilyResearchCreate({
    input,
    model: getTavilyModel(),
    output_schema: CONCERTS_OUTPUT_SCHEMA,
    stream: false,
  });

  const result = await tavilyResearchWait(created.request_id);
  return parseResearchContent(result.content);
}

/** Fallback: search + extract, затем эвристический парсинг событий из markdown. */
async function fetchViaSearchExtract(
  filters: ConcertSearchFilters,
  range: EffectiveDateRange,
): Promise<z.infer<typeof ResearchOutputSchema>> {
  const searchQuery = `концерт классическая музыка Москва ${filters.query} ${range.dateFrom} ${range.dateTo}`;
  const search = await tavilySearch({
    query: searchQuery,
    max_results: 8,
    include_domains: PREFERRED_DOMAINS,
    start_date: range.dateFrom,
    end_date: range.dateTo,
    country: "russia",
  });

  const urls = search.results.map((r) => r.url).filter(Boolean);
  if (urls.length === 0) {
    return { concerts: [] };
  }

  const extracted = await tavilyExtract({
    urls,
    query: `концерты классической музыки ${filters.query} Москва ${range.dateFrom}-${range.dateTo}`,
    extract_depth: "basic",
    chunks_per_source: 3,
  });

  const concerts: z.infer<typeof RawWebConcertSchema>[] = [];

  for (const page of extracted.results) {
    const parsed = parseConcertsFromMarkdown(page.raw_content, page.url, range);
    concerts.push(...parsed);
  }

  return { concerts };
}

/** Простой парсер дат/времени из markdown (fallback). */
function parseConcertsFromMarkdown(
  content: string,
  sourceUrl: string,
  range: EffectiveDateRange,
): z.infer<typeof RawWebConcertSchema>[] {
  const results: z.infer<typeof RawWebConcertSchema>[] = [];
  const isoDateRegex = /\b(20\d{2})-(\d{2})-(\d{2})\b/g;
  const ruDateRegex = /\b(\d{1,2})[.\-/](\d{1,2})[.\-/](20\d{2})\b/g;
  const timeRegex = /\b([01]?\d|2[0-3]):([0-5]\d)\b/;

  const lines = content.split("\n").map((l) => l.trim()).filter(Boolean);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length < 15) {
      continue;
    }

    let dateIso: string | null = null;
    const iso = line.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    if (iso) {
      dateIso = iso[1];
    } else {
      const ru = line.match(/\b(\d{1,2})[.\-/](\d{1,2})[.\-/](20\d{2})\b/);
      if (ru) {
        const [, d, m, y] = ru;
        dateIso = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
      }
    }

    if (!dateIso || dateIso < range.dateFrom || dateIso > range.dateTo) {
      continue;
    }

    const timeMatch = line.match(timeRegex);
    const time = timeMatch ? `${timeMatch[1].padStart(2, "0")}:${timeMatch[2]}` : "19:00";

    const title =
      line.replace(isoDateRegex, "").replace(ruDateRegex, "").replace(timeRegex, "").trim() ||
      `Концерт классической музыки`;

    if (title.length < 8) {
      continue;
    }

    results.push({
      title: title.slice(0, 200),
      venue: extractVenueGuess(line) ?? "Москва",
      date: dateIso,
      time,
      description: lines[i + 1]?.slice(0, 300) ?? "",
      ticket_url: sourceUrl,
      composers: [],
      tags: ["классика"],
    });
  }

  return results;
}

function extractVenueGuess(line: string): string | null {
  const venues = [
    "консерватор",
    "ммдм",
    "светланов",
    "чайковск",
    "зарядье",
    "филармон",
    "собор",
  ];
  const lower = line.toLowerCase();
  const hit = venues.find((v) => lower.includes(v));
  if (!hit) {
    return null;
  }
  if (hit.includes("консерватор")) {
    return "Московская консерватория";
  }
  if (hit.includes("ммдм") || hit.includes("светланов")) {
    return "ММДМ";
  }
  if (hit.includes("чайковск")) {
    return "Зал Чайковского";
  }
  if (hit.includes("зарядье")) {
    return "Зарядье";
  }
  return "Москва";
}

export function matchVenue(venueName: string, venues: Venue[]): { venueId: string; venueName: string } {
  const normalized = venueName.toLowerCase().trim();

  for (const venue of venues) {
    const names = [venue.name, ...venue.aliases].map((n) => n.toLowerCase());
    if (names.some((n) => n.includes(normalized) || normalized.includes(n))) {
      return { venueId: venue.id, venueName: venue.name };
    }
  }

  for (const venue of venues) {
    const tokens = venue.name.toLowerCase().split(/\s+/).filter((t) => t.length > 4);
    if (tokens.some((t) => normalized.includes(t))) {
      return { venueId: venue.id, venueName: venue.name };
    }
  }

  return { venueId: UNKNOWN_VENUE_ID, venueName: venueName.trim() || "Москва" };
}

function stableConcertId(raw: z.infer<typeof RawWebConcertSchema>, index: number): string {
  const hash = createHash("sha256")
    .update(`${raw.title}|${raw.venue}|${raw.date}|${raw.time}|${index}`)
    .digest("hex")
    .slice(0, 12);
  return `web-${hash}`;
}

function isValidUrl(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

function normalizeTime(time: string): string {
  const match = time.match(/(\d{1,2}):(\d{2})/);
  if (!match) {
    return "19:00";
  }
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

export function normalizeWebConcerts(
  rawConcerts: z.infer<typeof RawWebConcertSchema>[],
  venues: Venue[],
  fallbackTicketUrl?: string,
): Concert[] {
  return rawConcerts.map((raw, index) => {
    const { venueId, venueName } = matchVenue(raw.venue, venues);
    const date = startOfDayMoscow(parseIsoDate(raw.date));
    const ticketUrl =
      raw.ticket_url && isValidUrl(raw.ticket_url)
        ? raw.ticket_url
        : (fallbackTicketUrl && isValidUrl(fallbackTicketUrl) ? fallbackTicketUrl : "");

    return {
      id: stableConcertId(raw, index),
      title: raw.title,
      venueId,
      venueName,
      date,
      dateIso: raw.date,
      time: normalizeTime(raw.time),
      description: raw.description,
      ticketUrl,
      composers: raw.composers,
      tags: raw.tags,
      moods: [],
      instruments: [],
    };
  });
}

/**
 * Загружает концерты из web через Tavily (с кэшем).
 */
export async function fetchLiveConcerts(
  filters: ConcertSearchFilters,
  venues: Venue[],
): Promise<Concert[]> {
  const range = resolveEffectiveDateRange(filters);
  const key = cacheKey(filters, range);

  const cached = getFromCache(key);
  if (cached) {
    logger.info("Web concerts cache hit", { key });
    return cached;
  }

  logger.info("Fetching live concerts from Tavily", { query: filters.query, range });

  let parsed: z.infer<typeof ResearchOutputSchema>;

  try {
    parsed = await fetchViaResearch(filters, range);
  } catch (researchError) {
    logger.warn("Tavily research failed, falling back to search+extract", {
      error: researchError,
    });
    parsed = await fetchViaSearchExtract(filters, range);
  }

  const concerts = normalizeWebConcerts(parsed.concerts, venues);
  setCache(key, concerts);

  logger.info("Live concerts fetched", { count: concerts.length });
  return concerts;
}
