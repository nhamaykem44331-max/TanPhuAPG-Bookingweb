// Engine chatbot — điều phối vòng lặp gọi công cụ (tool-use loop).
//
// Một lượt: ghép lịch sử + tin mới → gọi model. Nếu model đòi dùng công cụ thì chạy
// công cụ, đưa kết quả lại cho model, lặp tới khi model trả lời text. Lọc đầu ra
// (chặn tên nhà cung cấp) trước khi trả về.
//
// llm + executeTool được tiêm qua deps để test loop mà không cần API key / DB thật.

import type { ChatChannel } from "@prisma/client";
import {
  callLlm,
  usageOf,
  type ChatModel,
  type LlmCallOptions,
  type LlmMessage,
  type LlmResponse,
  type LlmToolResultBlock,
  type LlmToolUseBlock,
  type LlmUsage,
} from "./llm";
import { CHAT_TOOLS, executeTool as realExecuteTool, type ToolContext } from "./tools";
import { SYSTEM_PROMPT, buildDateContext } from "./systemPrompt";
import { filterBotOutput } from "./guardrail";

// Một câu hỏi tư vấn có thể cần: lịch giá → tìm chuyến → tính tổng cả nhà → trả lời.
const MAX_TOOL_ITERATIONS = 6;

const FALLBACK_REPLY = "Dạ em chưa rõ ý anh/chị lắm, anh/chị nói rõ hơn giúp em nhé ạ.";
const ESCALATE_REPLY = "Dạ để chắc chắn nhất, em xin phép chuyển nhân viên hỗ trợ anh/chị kỹ hơn nhé ạ.";

export interface ChatTurnInput {
  conversationId?: string;
  channel: ChatChannel;
  /** Định danh khách theo kênh + IP (nếu có) — công cụ dùng để đếm lượt tra vé. */
  externalId?: string;
  ip?: string;
  /** Model cho lượt này — tầng service chọn theo trần chi phí. */
  model: ChatModel;
  /** Ngày hôm nay YYYY-MM-DD theo giờ Việt Nam. */
  today: string;
  /** Lịch sử các lượt text trước đó (không gồm system prompt). */
  history: LlmMessage[];
  userText: string;
}

export interface ChatTurnResult {
  reply: string;
  usage: LlmUsage;
  /** Model thực tế đã trả lời (có thể khác model yêu cầu nếu Anthropic chuyển model dự phòng). */
  model: string;
  toolsUsed: string[];
  /** true nếu đầu ra model có lọt tên nhà cung cấp (đã che) — tầng gọi nên cảnh báo nội bộ. */
  leaked: boolean;
}

export interface ChatEngineDeps {
  llm: (opts: LlmCallOptions) => Promise<LlmResponse>;
  executeTool: (name: string, input: Record<string, unknown>, ctx: ToolContext) => Promise<string>;
}

const defaultDeps: ChatEngineDeps = { llm: callLlm, executeTool: realExecuteTool };

function addUsage(a: LlmUsage, b: LlmUsage): LlmUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
  };
}

function toolInput(block: LlmToolUseBlock): Record<string, unknown> {
  return block.input && typeof block.input === "object" ? (block.input as Record<string, unknown>) : {};
}

export async function runChatTurn(
  input: ChatTurnInput,
  deps: ChatEngineDeps = defaultDeps,
): Promise<ChatTurnResult> {
  const toolCtx: ToolContext = {
    conversationId: input.conversationId,
    channel: input.channel,
    externalId: input.externalId,
    ip: input.ip,
    today: input.today,
    // Bảng tra ref → chuyến gốc, sống trong đúng một lượt chat.
    selections: new Map(),
  };
  const messages: LlmMessage[] = [
    ...input.history,
    { role: "user", content: `${buildDateContext(input.today)}\n\n${input.userText}` },
  ];

  let usage: LlmUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  let servedBy: string = input.model;
  const toolsUsed: string[] = [];

  for (let i = 0; i < MAX_TOOL_ITERATIONS; i++) {
    const res = await deps.llm({
      system: SYSTEM_PROMPT,
      messages,
      tools: CHAT_TOOLS,
      model: input.model,
    });
    usage = addUsage(usage, usageOf(res));
    servedBy = res.model || servedBy;

    // Model từ chối (kể cả sau khi đã thử model dự phòng) → không đọc content, chuyển người.
    if (res.stop_reason === "refusal") {
      return { reply: ESCALATE_REPLY, usage, model: servedBy, toolsUsed, leaked: false };
    }

    if (res.stop_reason === "tool_use") {
      const toolUses = res.content.filter((b): b is LlmToolUseBlock => b.type === "tool_use");
      // Gửi lại NGUYÊN content của model (gồm cả khối thinking) — không lọc, không sửa.
      messages.push({ role: "assistant", content: res.content });

      // Model có thể gọi nhiều công cụ một lúc → chạy song song, trả đủ kết quả trong MỘT tin.
      const toolResults: LlmToolResultBlock[] = await Promise.all(
        toolUses.map(async (tu) => {
          toolsUsed.push(tu.name);
          const out = await deps.executeTool(tu.name, toolInput(tu), toolCtx);
          return { type: "tool_result" as const, tool_use_id: tu.id, content: out };
        }),
      );
      messages.push({ role: "user", content: toolResults });
      continue;
    }

    // Model đã trả lời text → lọc đầu ra rồi trả về. Đọc theo `type`, không theo vị trí:
    // câu trả lời có thể mở đầu bằng khối thinking rỗng.
    const rawText = res.content
      .filter((b): b is Extract<LlmResponse["content"][number], { type: "text" }> => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    const { text, leaked } = filterBotOutput(rawText);
    return { reply: text || FALLBACK_REPLY, usage, model: servedBy, toolsUsed, leaked };
  }

  // Quá số vòng gọi công cụ → chuyển nhân viên cho an toàn.
  return { reply: ESCALATE_REPLY, usage, model: servedBy, toolsUsed, leaked: false };
}
