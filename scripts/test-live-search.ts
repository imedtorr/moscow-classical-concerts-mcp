#!/usr/bin/env npx tsx
/**
 * Ручная проверка live-поиска (требует TAVILY_API_KEY в .env).
 */
import "dotenv/config";
import { searchConcerts, concertToPayload, initVenues } from "../src/utils/concertRepository.js";
import { toIsoDateOnly, addDays, startOfDayMoscow } from "../src/utils/dates.js";

async function main(): Promise<void> {
  await initVenues();

  const now = new Date();
  const dateFrom = toIsoDateOnly(startOfDayMoscow(now));
  const dateTo = toIsoDateOnly(addDays(startOfDayMoscow(now), 7));

  console.log(`Поиск: Рахманинов, ${dateFrom} — ${dateTo}\n`);

  const concerts = await searchConcerts({
    query: "Рахманинов на этой неделе",
    dateFrom,
    dateTo,
  });

  console.log(JSON.stringify({ count: concerts.length, concerts: concerts.map(concertToPayload) }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
