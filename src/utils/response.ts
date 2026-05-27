import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

/** Успешный текстовый ответ MCP tool */
export function textResult(data: unknown, summary?: string): CallToolResult {
  const json = JSON.stringify(data, null, 2);
  const text = summary ? `${summary}\n\n${json}` : json;
  return {
    content: [{ type: "text", text }],
  };
}

/** Ответ с ошибкой (isError помечает результат как неуспешный для клиента) */
export function errorResult(message: string): CallToolResult {
  return {
    content: [{ type: "text", text: message }],
    isError: true,
  };
}
