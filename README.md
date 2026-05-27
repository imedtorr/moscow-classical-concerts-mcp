# Moscow Classical Concerts MCP Server

MCP-сервер для Cursor IDE: поиск концертов классической музыки в Москве через tools.

## Возможности

| Tool | Описание |
|------|----------|
| `search_concerts` | **Live-поиск** через [Tavily](https://www.tavily.com/) по афишам и сайтам площадок |
| `get_venue_info` | Адрес, описание, метро площадки (справочник `venues.json`) |
| `get_today_classical_events` | Концерты на сегодня (МСК), mock-данные |
| `recommend_concerts_by_mood` | Рекомендации по настроению, mock-данные |

- **`search_concerts`** — динамический web-поиск (Tavily Research + fallback Search/Extract).
- Остальные tools — локальный mock JSON (`src/data/concerts.json`), даты вычисляются относительно «сегодня».

## Быстрый старт

```bash
cd ~/projects/moscow-classical-concerts-mcp
npm install
cp .env.example .env
# Добавьте ключ Tavily в .env: https://app.tavily.com
npm run dev
```

### Tavily (обязательно для `search_concerts`)

1. Зарегистрируйтесь на [app.tavily.com](https://app.tavily.com) и получите API key.
2. В `.env` укажите `TAVILY_API_KEY=tvly-...`
3. При необходимости настройте `TAVILY_MODEL` (`mini` | `pro` | `auto`) и `WEB_CACHE_TTL_MS`.

Сборка для production:

```bash
npm run build
npm start
```

## Подключение к Cursor

В примерах ниже путь `~/projects/moscow-classical-concerts-mcp` — замените на каталог, куда вы клонировали репозиторий.

1. Откройте **Cursor Settings → MCP** (или файл `~/.cursor/mcp.json`).
2. Добавьте конфигурацию сервера (пример ниже).
3. Перезапустите Cursor или обновите MCP-серверы.
4. В чате Agent убедитесь, что tools сервера включены.

### Пример `mcp.json` для Cursor

```json
{
  "mcpServers": {
    "moscow-classical-concerts": {
      "command": "npx",
      "args": [
        "-y",
        "tsx",
        "~/projects/moscow-classical-concerts-mcp/src/server.ts"
      ],
      "env": {
        "LOG_LEVEL": "info",
        "TAVILY_API_KEY": "tvly-your-key-here"
      }
    }
  }
}
```

После сборки можно запускать скомпилированный JS:

```json
{
  "mcpServers": {
    "moscow-classical-concerts": {
      "command": "node",
      "args": [
        "~/projects/moscow-classical-concerts-mcp/dist/server.js"
      ],
      "cwd": "~/projects/moscow-classical-concerts-mcp"
    }
  }
}
```

## Примеры запросов в Cursor

- «Найди концерты Рахманинова в Москве на этой неделе»
- «Какие концерты классической музыки будут в выходные?»
- «Есть ли сегодня органная музыка?»
- «Покажи ближайшие концерты в Консерватории»
- «Порекомендуй романтический концерт на вечер»

## Примеры ответов tools

### `search_concerts`

**Запрос tool:** `{ "query": "Рахманинов", "date_from": "2026-05-27" }`

**Фрагмент ответа:**

```json
{
  "count": 2,
  "query": "Рахманинов",
  "concerts": [
    {
      "title": "С. Рахманинов — Второй концерт для фортепиано с оркестром",
      "venue": "Большой зал Московской консерватории",
      "date": "2026-05-27",
      "time": "19:00",
      "description": "Симфонический оркестр Московской консерватории...",
      "ticket_url": "https://meloman.ru/concert/rachmaninov-piano-2"
    }
  ]
}
```

### `get_venue_info`

**Запрос:** `{ "venue_name": "Консерватория" }`

```json
{
  "name": "Большой зал Московской консерватории",
  "address": "125009, Москва, ул. Большая Никитская, 13/6",
  "description": "Один из лучших акустических залов мира...",
  "metro": "Библиотека им. Ленина, Арбатская"
}
```

### `get_today_classical_events`

```json
{
  "date": "2026-05-27",
  "timezone": "Europe/Moscow",
  "count": 3,
  "concerts": [ "..."]
}
```

### `recommend_concerts_by_mood`

**Запрос:** `{ "mood": "relaxing" }`

```json
{
  "mood": "relaxing",
  "mood_label": "расслабляющее",
  "associated_composers": ["Дебюсси", "Debussy", "Сати", "Satie", "..."],
  "concerts": [ "..."]
}
```

## Ранжирование результатов

При поиске концерты сортируются по score:

1. **Сегодня** — +100 баллов
2. **Престиж площадки** — до +50 (Консерватория, ММДМ, Зал Чайковского)
3. **Композитор из query** — +80
4. **Совпадение в названии / тегах / площадке** — дополнительные баллы
5. **Близость даты** — в пределах недели

## Структура проекта

```
src/
├── server.ts           # Точка входа, stdio transport
├── tools/              # Регистрация MCP tools
├── integrations/       # Tavily client + live-поиск концертов
├── config/             # Конфигурация Tavily из .env
├── data/               # Mock JSON (концерты, площадки)
└── utils/              # Репозиторий, даты, ranking, логгер
```

## Переменные окружения

| Переменная | По умолчанию | Описание |
|------------|--------------|----------|
| `LOG_LEVEL` | `info` | Уровень логов (stderr) |
| `CONCERTS_DATA_PATH` | `src/data/concerts.json` | Путь к концертам |
| `VENUES_DATA_PATH` | `src/data/venues.json` | Путь к площадкам |
| `MCP_SERVER_NAME` | `moscow-classical-concerts` | Имя сервера |
| `MCP_SERVER_VERSION` | `1.0.0` | Версия |
| `TAVILY_API_KEY` | — | **Обязателен** для `search_concerts` |
| `TAVILY_PROJECT_ID` | — | Опционально, учёт запросов в Tavily |
| `TAVILY_MODEL` | `auto` | Модель Tavily Research |
| `WEB_CACHE_TTL_MS` | `900000` | TTL кэша live-результатов (15 мин) |

## Отладка

```bash
npm run inspect
```

Или вручную:

```bash
npx @modelcontextprotocol/inspector npx tsx src/server.ts
```

## Лицензия

MIT
