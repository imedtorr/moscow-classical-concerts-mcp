/**
 * HTTP-клиент Tavily API (Search, Extract, Research).
 */

import {
  getTavilyApiKey,
  getTavilyProjectId,
  TAVILY_API_BASE,
} from "../config/tavily.js";
import { logger } from "../utils/logger.js";

export type TavilySearchDepth = "basic" | "advanced" | "fast" | "ultra-fast";

export interface TavilySearchResult {
  title: string;
  url: string;
  content: string;
  score?: number;
}

export interface TavilySearchResponse {
  results: TavilySearchResult[];
  answer?: string;
}

export interface TavilyExtractResult {
  url: string;
  raw_content: string;
}

export interface TavilyExtractResponse {
  results: TavilyExtractResult[];
  failed_results: Array<{ url: string; error: string }>;
}

export type TavilyResearchStatus = "pending" | "completed" | "failed";

export interface TavilyResearchCreateResponse {
  request_id: string;
  status?: TavilyResearchStatus;
}

export interface TavilyResearchGetResponse {
  request_id: string;
  status: TavilyResearchStatus;
  content: string | Record<string, unknown>;
  sources?: Array<{ title?: string; url: string }>;
  response_time?: number;
}

async function tavilyFetch<T>(
  path: string,
  body: Record<string, unknown>,
  options?: { method?: "GET" | "POST" },
): Promise<T> {
  const method = options?.method ?? "POST";
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${getTavilyApiKey()}`,
  };

  const projectId = getTavilyProjectId();
  if (projectId) {
    headers["X-Project-ID"] = projectId;
  }

  const url = `${TAVILY_API_BASE}${path}`;
  logger.debug("Tavily request", { path, method });

  const response = await fetch(url, {
    method,
    headers,
    body: method === "POST" ? JSON.stringify(body) : undefined,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Tavily API ${path} failed: ${response.status} ${text}`);
  }

  return response.json() as Promise<T>;
}

export async function tavilySearch(params: {
  query: string;
  search_depth?: TavilySearchDepth;
  max_results?: number;
  include_domains?: string[];
  country?: string;
  start_date?: string;
  end_date?: string;
  include_answer?: boolean;
}): Promise<TavilySearchResponse> {
  return tavilyFetch<TavilySearchResponse>("/search", {
    query: params.query,
    search_depth: params.search_depth ?? "basic",
    max_results: params.max_results ?? 10,
    topic: "general",
    country: params.country ?? "russia",
    include_domains: params.include_domains ?? [],
    start_date: params.start_date ?? null,
    end_date: params.end_date ?? null,
    include_answer: params.include_answer ?? false,
  });
}

export async function tavilyExtract(params: {
  urls: string[];
  query?: string;
  extract_depth?: "basic" | "advanced";
  chunks_per_source?: number;
}): Promise<TavilyExtractResponse> {
  return tavilyFetch<TavilyExtractResponse>("/extract", {
    urls: params.urls.slice(0, 20),
    query: params.query,
    extract_depth: params.extract_depth ?? "basic",
    chunks_per_source: params.chunks_per_source ?? 3,
    format: "markdown",
  });
}

export async function tavilyResearchCreate(params: {
  input: string;
  model?: "mini" | "pro" | "auto";
  output_schema?: Record<string, unknown>;
  stream?: boolean;
}): Promise<TavilyResearchCreateResponse> {
  return tavilyFetch<TavilyResearchCreateResponse>("/research", {
    input: params.input,
    model: params.model ?? "auto",
    stream: params.stream ?? false,
    output_schema: params.output_schema,
    citation_format: "numbered",
  });
}

export async function tavilyResearchGet(
  requestId: string,
): Promise<TavilyResearchGetResponse> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${getTavilyApiKey()}`,
  };
  const projectId = getTavilyProjectId();
  if (projectId) {
    headers["X-Project-ID"] = projectId;
  }

  const url = `${TAVILY_API_BASE}/research/${encodeURIComponent(requestId)}`;
  const response = await fetch(url, { method: "GET", headers });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Tavily research get failed: ${response.status} ${text}`);
  }

  return response.json() as Promise<TavilyResearchGetResponse>;
}

const RESEARCH_POLL_MS = 2_000;
const RESEARCH_MAX_WAIT_MS = 90_000;

/** Ожидает завершения research-задачи с polling. */
export async function tavilyResearchWait(
  requestId: string,
): Promise<TavilyResearchGetResponse> {
  const deadline = Date.now() + RESEARCH_MAX_WAIT_MS;

  while (Date.now() < deadline) {
    const result = await tavilyResearchGet(requestId);

    if (result.status === "completed") {
      return result;
    }
    if (result.status === "failed") {
      throw new Error(`Tavily research task failed: ${requestId}`);
    }

    await new Promise((resolve) => setTimeout(resolve, RESEARCH_POLL_MS));
  }

  throw new Error(`Tavily research timeout after ${RESEARCH_MAX_WAIT_MS}ms`);
}
