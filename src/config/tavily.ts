/**
 * Конфигурация Tavily из переменных окружения.
 */

import { ValidationError } from "../utils/errors.js";

export function getTavilyApiKey(): string {
  const key = process.env.TAVILY_API_KEY?.trim();
  if (!key) {
    throw new ValidationError(
      "TAVILY_API_KEY не задан. Добавьте ключ в .env (см. .env.example).",
    );
  }
  return key;
}

export function getTavilyProjectId(): string | undefined {
  const id = process.env.TAVILY_PROJECT_ID?.trim();
  return id || undefined;
}

export type TavilyResearchModel = "mini" | "pro" | "auto";

export function getTavilyModel(): TavilyResearchModel {
  const model = (process.env.TAVILY_MODEL ?? "auto").trim() as TavilyResearchModel;
  if (model === "mini" || model === "pro" || model === "auto") {
    return model;
  }
  return "auto";
}

export function getWebCacheTtlMs(): number {
  const raw = process.env.WEB_CACHE_TTL_MS;
  const parsed = raw ? Number.parseInt(raw, 10) : 900_000;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 900_000;
}

export const TAVILY_API_BASE = "https://api.tavily.com";
