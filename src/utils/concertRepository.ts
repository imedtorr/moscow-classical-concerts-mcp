import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { NotFoundError } from "./errors.js";
import { logger } from "./logger.js";
import {
  endOfDayMoscow,
  isSameMoscowDay,
  isWeekendMoscow,
  parseIsoDate,
  resolveDayOffset,
  startOfDayMoscow,
  toIsoDateOnly,
} from "./dates.js";
import { fetchLiveConcerts } from "../integrations/tavilyConcerts.js";
import { rankConcerts } from "./ranking.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "../..");

const RawVenueSchema = z.object({
  id: z.string(),
  name: z.string(),
  aliases: z.array(z.string()).default([]),
  address: z.string(),
  description: z.string(),
  metro: z.string(),
  prestige: z.number().min(0).max(10),
});

const RawConcertSchema = z.object({
  id: z.string(),
  title: z.string(),
  venueId: z.string(),
  dayOffset: z.number().int(),
  time: z.string(),
  description: z.string(),
  ticketUrl: z.string().url(),
  composers: z.array(z.string()),
  tags: z.array(z.string()).default([]),
  moods: z.array(z.string()).default([]),
  instruments: z.array(z.string()).default([]),
});

export type Venue = z.infer<typeof RawVenueSchema>;
export type Concert = {
  id: string;
  title: string;
  venueId: string;
  venueName: string;
  date: Date;
  dateIso: string;
  time: string;
  description: string;
  ticketUrl: string;
  composers: string[];
  tags: string[];
  moods: string[];
  instruments: string[];
};

export type ConcertSearchFilters = {
  query: string;
  dateFrom?: string;
  dateTo?: string;
};

export type MoodType = "romantic" | "dramatic" | "relaxing";

/** Сопоставление настроения с композиторами (бонус-tool) */
export const MOOD_COMPOSERS: Record<MoodType, string[]> = {
  romantic: ["Шопен", "Chopin", "Чайковский", "Tchaikovsky", "Рахманинов", "Rachmaninoff"],
  dramatic: ["Верди", "Verdi", "Вагнер", "Wagner", "Прокофьев", "Prokofiev"],
  relaxing: ["Дебюсси", "Debussy", "Сати", "Satie", "Бах", "Bach", "Моцарт", "Mozart"],
};

let cachedConcerts: Concert[] | null = null;
let cachedVenues: Venue[] | null = null;
let venuesInitialized = false;
let mockConcertsInitialized = false;

async function loadJsonFile<T>(envKey: string, defaultRelativePath: string): Promise<T> {
  const relative = process.env[envKey] ?? defaultRelativePath;
  const absolute = path.isAbsolute(relative)
    ? relative
    : path.resolve(PROJECT_ROOT, relative);

  logger.debug(`Loading data from ${absolute}`);
  const raw = await readFile(absolute, "utf-8");
  return JSON.parse(raw) as T;
}

/** Загружает справочник площадок (нужен для live-поиска и ранжирования). */
export async function initVenues(): Promise<void> {
  if (venuesInitialized && cachedVenues) {
    return;
  }

  const rawVenues = await loadJsonFile<unknown[]>("VENUES_DATA_PATH", "src/data/venues.json");
  cachedVenues = z.array(RawVenueSchema).parse(rawVenues);
  venuesInitialized = true;

  logger.info("Venues loaded", { venues: cachedVenues.length });
}

/** Загружает mock-концерты для tools, не использующих web-поиск. */
export async function initMockConcerts(): Promise<void> {
  await initVenues();

  if (mockConcertsInitialized && cachedConcerts) {
    return;
  }

  const rawConcerts = await loadJsonFile<unknown[]>("CONCERTS_DATA_PATH", "src/data/concerts.json");
  const concertsRaw = z.array(RawConcertSchema).parse(rawConcerts);
  const venueMap = new Map(cachedVenues!.map((v) => [v.id, v]));
  const baseDate = new Date();

  cachedConcerts = concertsRaw.map((c) => {
    const venue = venueMap.get(c.venueId);
    if (!venue) {
      throw new Error(`Концерт ${c.id}: неизвестная площадка ${c.venueId}`);
    }
    const date = resolveDayOffset(c.dayOffset, baseDate);
    return {
      id: c.id,
      title: c.title,
      venueId: c.venueId,
      venueName: venue.name,
      date,
      dateIso: toIsoDateOnly(date),
      time: c.time,
      description: c.description,
      ticketUrl: c.ticketUrl,
      composers: c.composers,
      tags: c.tags,
      moods: c.moods,
      instruments: c.instruments,
    };
  });

  mockConcertsInitialized = true;
  logger.info("Mock concerts loaded", { concerts: cachedConcerts.length });
}

export async function initRepository(): Promise<void> {
  await initVenues();
  await initMockConcerts();
}

function getVenuesMap(): Map<string, Venue> {
  if (!cachedVenues) {
    throw new Error("Repository not initialized. Call initRepository() first.");
  }
  return new Map(cachedVenues.map((v) => [v.id, v]));
}

function getConcerts(): Concert[] {
  if (!cachedConcerts) {
    throw new Error("Mock concerts not loaded. Call initMockConcerts() first.");
  }
  return cachedConcerts;
}

function matchesQuery(concert: Concert, query: string, venuesById: Map<string, Venue>): boolean {
  const q = query.toLowerCase().trim();
  if (!q) {
    return true;
  }

  const venue = venuesById.get(concert.venueId);
  const haystack = [
    concert.title,
    concert.description,
    concert.venueName,
    ...concert.composers,
    ...concert.tags,
    ...concert.instruments,
    ...(venue?.aliases ?? []),
  ]
    .join(" ")
    .toLowerCase();

  // Специальные ключевые слова
  if (q.includes("орган") || q.includes("organ")) {
    if (concert.instruments.includes("organ") || concert.tags.some((t) => t.includes("орган"))) {
      return true;
    }
  }

  if (q.includes("выходн") || q.includes("weekend")) {
    return isWeekendMoscow(concert.date);
  }

  if (q.includes("сегодня") || q.includes("today")) {
    return isSameMoscowDay(concert.date, new Date());
  }

  if (q.includes("недел") || q.includes("week")) {
    const now = new Date();
    const weekEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    return concert.date >= startOfDayMoscow(now) && concert.date <= weekEnd;
  }

  return haystack.includes(q) || q.split(/\s+/).some((word) => word.length > 2 && haystack.includes(word));
}

function inDateRange(concert: Concert, dateFrom?: string, dateTo?: string): boolean {
  if (dateFrom) {
    const from = startOfDayMoscow(parseIsoDate(dateFrom));
    if (concert.date < from) {
      return false;
    }
  }
  if (dateTo) {
    const to = endOfDayMoscow(parseIsoDate(dateTo));
    if (concert.date > to) {
      return false;
    }
  }
  return true;
}

export async function searchConcerts(filters: ConcertSearchFilters): Promise<Concert[]> {
  await initVenues();
  const venues = cachedVenues!;
  const venuesById = getVenuesMap();

  const liveConcerts = await fetchLiveConcerts(filters, venues);
  const filtered = liveConcerts.filter(
    (c) => matchesQuery(c, filters.query, venuesById) && inDateRange(c, filters.dateFrom, filters.dateTo),
  );

  return rankConcerts(filtered, venuesById, { query: filters.query });
}

export async function getTodayConcerts(): Promise<Concert[]> {
  await initMockConcerts();
  const venuesById = getVenuesMap();
  const today = new Date();
  const list = getConcerts().filter((c) => isSameMoscowDay(c.date, today));
  return rankConcerts(list, venuesById, { query: "сегодня" });
}

export async function findVenueByName(venueName: string): Promise<Venue> {
  await initVenues();
  const normalized = venueName.toLowerCase().trim();

  const venue = cachedVenues!.find((v) => {
    const names = [v.name, ...v.aliases].map((n) => n.toLowerCase());
    return names.some(
      (n) => n.includes(normalized) || normalized.includes(n),
    );
  });

  if (!venue) {
    throw new NotFoundError(`Площадка не найдена: ${venueName}`);
  }

  return venue;
}

export async function recommendByMood(mood: MoodType): Promise<Concert[]> {
  await initMockConcerts();
  const venuesById = getVenuesMap();
  const targetComposers = MOOD_COMPOSERS[mood].map((c) => c.toLowerCase());

  const matched = getConcerts().filter(
    (c) =>
      c.moods.includes(mood) ||
      c.composers.some((composer) =>
        targetComposers.some(
          (tc) => composer.toLowerCase().includes(tc) || tc.includes(composer.toLowerCase()),
        ),
      ),
  );

  return rankConcerts(matched, venuesById, { query: mood });
}

/** Сериализация концерта для ответа MCP tool */
export function concertToPayload(concert: Concert) {
  return {
    id: concert.id,
    title: concert.title,
    venue: concert.venueName,
    date: concert.dateIso,
    time: concert.time,
    datetime_msk: `${concert.dateIso} ${concert.time}`,
    description: concert.description,
    ticket_url: concert.ticketUrl || null,
    composers: concert.composers,
    tags: concert.tags,
  };
}
