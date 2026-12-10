// Cổng gọi Claude cho chatbot — dùng thư viện chính hãng @anthropic-ai/sdk (duyệt 10/12/2026).
//
// - Hai model: MODEL_MAIN (Sonnet 5.5) và MODEL_ECONOMY (Haiku 5.5). Tầng service chọn model
//   theo trần chi phí tháng rồi truyền vào từng lượt gọi; file này không tự chọn.
// - Chưa có ANTHROPIC_API_KEY hoặc CHATBOT_ENABLED != "true" → isChatbotConfigured() = false,
//   tầng gọi trả "đang bảo trì" thay vì lỗi. Build vẫn xanh.
// - Kiểu dữ liệu dùng thẳng của SDK (không tự định nghĩa lại). Engine giữ nguyên `content`
//   của model (kể cả khối thinking) khi gửi lại trong vòng gọi công cụ — bắt buộc với
//   Sonnet 5.5/Haiku 5.5.
//
// Tham số đã soát theo skill claude-api (12/2026): không gửi temperature, không tắt thinking,
// không ép tool_choice (đều bị từ chối trên Sonnet 5.5); độ sâu suy nghĩ chỉnh bằng effort.

import Anthropic from "@anthropic-ai/sdk";

export const MODEL_MAIN = "claude-sonnet-5-5";
export const MODEL_ECONOMY = "claude-haiku-5-5";
export type ChatModel = typeof MODEL_MAIN | typeof MODEL_ECONOMY;

// Thinking tính vào max_tokens dù không trả chữ → để dư chỗ; câu trả lời ngắn nhờ lời dặn.
const DEFAULT_MAX_TOKENS = 4000;
// Chat ngắn, nhiều công cụ → effort thấp (khuyến nghị cho chat trên Sonnet 5.5). Nâng "medium"
// nếu bộ nghiệm thu cho thấy sai ở câu nhiều điều kiện.
const EFFORT = "low" as const;
// Cổng chat tối đa 60 giây/lượt → không để một lần gọi model treo quá lâu.
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_RETRIES = 1;
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export type LlmMessage = Anthropic.Beta.BetaMessageParam;
export type LlmTool = Anthropic.Beta.BetaTool;
export type LlmResponse = Anthropic.Beta.BetaMessage;
export type LlmToolUseBlock = Anthropic.Beta.BetaToolUseBlock;
export type LlmToolResultBlock = Anthropic.Beta.BetaToolResultBlockParam;

/** Số token cộng dồn của một lượt chat (nhiều lần gọi model) — dùng để tính tiền. */
export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface LlmCallOptions {
  system: string;
  messages: LlmMessage[];
  tools?: LlmTool[];
  model: ChatModel;
  maxTokens?: number;
  signal?: AbortSignal;
}

export class ChatbotNotConfiguredError extends Error {
  constructor() {
    super("Chatbot chưa được cấu hình (thiếu ANTHROPIC_API_KEY hoặc CHATBOT_ENABLED).");
    this.name = "ChatbotNotConfiguredError";
  }
}

function apiKey(): string {
  return (process.env.ANTHROPIC_API_KEY || "").trim();
}

/** Bot đã bật (CHATBOT_ENABLED="true") và có API key chưa. */
export function isChatbotConfigured(): boolean {
  return process.env.CHATBOT_ENABLED === "true" && !!apiKey();
}

let cachedClient: { key: string; client: Anthropic } | null = null;

function getClient(): Anthropic {
  const key = apiKey();
  if (!key) throw new ChatbotNotConfiguredError();
  if (!cachedClient || cachedClient.key !== key) {
    cachedClient = {
      key,
      client: new Anthropic({ apiKey: key, timeout: REQUEST_TIMEOUT_MS, maxRetries: MAX_RETRIES }),
    };
  }
  return cachedClient.client;
}

/** Dựng tham số gọi Messages API. Tách riêng để test không cần gọi mạng. */
export function buildLlmParams(
  opts: LlmCallOptions,
): Anthropic.Beta.MessageCreateParamsNonStreaming {
  const params: Anthropic.Beta.MessageCreateParamsNonStreaming = {
    model: opts.model,
    max_tokens: opts.maxTokens ?? DEFAULT_MAX_TOKENS,
    // Thứ tự dựng prompt là tools → system → messages: đặt cache_control ở system để nhớ tạm
    // cả phần tools lẫn system (đều cố định). Ngày giờ nằm trong messages, không phá cache.
    system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
    messages: opts.messages,
    output_config: { effort: EFFORT },
  };
  if (opts.tools && opts.tools.length > 0) params.tools = opts.tools;
  // Model từ chối vì lý do chính sách → Anthropic tự chạy lại trên model dự phòng trong cùng
  // lần gọi. Haiku 5.5 không có cơ chế này nên không gửi.
  if (opts.model === MODEL_MAIN) {
    params.betas = [FALLBACK_BETA];
    params.fallbacks = "default";
  }
  return params;
}

/** Gọi một lượt model. Vòng gọi công cụ do tầng engine điều phối. */
export async function callLlm(opts: LlmCallOptions): Promise<LlmResponse> {
  return getClient().beta.messages.create(buildLlmParams(opts), { signal: opts.signal });
}

export function usageOf(response: LlmResponse): LlmUsage {
  return {
    inputTokens: response.usage.input_tokens ?? 0,
    outputTokens: response.usage.output_tokens ?? 0,
    cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: response.usage.cache_creation_input_tokens ?? 0,
  };
}
