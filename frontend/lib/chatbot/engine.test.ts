import assert from "node:assert/strict";
import { test } from "node:test";

import { runChatTurn, type ChatEngineDeps, type ChatTurnInput } from "./engine";
import type { ChatChannel } from "@prisma/client";
import { MODEL_MAIN, type LlmCallOptions, type LlmResponse } from "./llm";

const WEB = "WEB" as ChatChannel;

type FakeBlock =
  | { type: "text"; text: string }
  | { type: "thinking"; thinking: string; signature: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> };

function llmResponse(content: FakeBlock[], stopReason: string, model = "claude-sonnet-5-5"): LlmResponse {
  return {
    content,
    stop_reason: stopReason,
    model,
    usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 3, cache_creation_input_tokens: 0 },
  } as unknown as LlmResponse;
}

/** LLM giả: trả lần lượt các response đã kịch bản hoá, ghi lại tham số từng lần gọi. */
function scriptedLlm(responses: LlmResponse[]): { llm: ChatEngineDeps["llm"]; calls: LlmCallOptions[] } {
  let i = 0;
  const calls: LlmCallOptions[] = [];
  return {
    calls,
    llm: async (opts) => {
      // Chụp lại bản sao: engine nối thêm vào cùng mảng messages ở vòng sau.
      calls.push({ ...opts, messages: [...opts.messages] });
      return responses[Math.min(i++, responses.length - 1)];
    },
  };
}

function turn(overrides: Partial<ChatTurnInput> = {}): ChatTurnInput {
  return { channel: WEB, model: MODEL_MAIN, today: "2026-07-10", history: [], userText: "...", ...overrides };
}

test("engine: gọi công cụ rồi trả lời text", async () => {
  const executed: string[] = [];
  const { llm } = scriptedLlm([
    llmResponse(
      [{ type: "tool_use", id: "t1", name: "search_flights", input: { from: "HAN", to: "SGN", date: "2026-07-15" } }],
      "tool_use",
    ),
    llmResponse([{ type: "text", text: "Dạ có chuyến VN213 giá từ 1.850.000đ ạ." }], "end_turn"),
  ]);
  const deps: ChatEngineDeps = {
    llm,
    executeTool: async (name) => {
      executed.push(name);
      return JSON.stringify({ markupApplied: true, oneway: [] });
    },
  };

  const res = await runChatTurn(turn({ userText: "Vé HAN SGN 15/7 bao nhiêu?" }), deps);

  assert.deepEqual(executed, ["search_flights"]);
  assert.deepEqual(res.toolsUsed, ["search_flights"]);
  assert.equal(res.reply, "Dạ có chuyến VN213 giá từ 1.850.000đ ạ.");
  assert.equal(res.leaked, false);
  assert.equal(res.usage.inputTokens, 20); // 2 lượt gọi model
  assert.equal(res.usage.cacheReadTokens, 6);
  assert.equal(res.model, "claude-sonnet-5-5");
});

test("engine: gửi lại nguyên content của model (kể cả thinking) và gộp mọi tool_result vào một tin", async () => {
  const thinking = { type: "thinking" as const, thinking: "", signature: "sig-abc" };
  const { llm, calls } = scriptedLlm([
    llmResponse(
      [
        thinking,
        { type: "tool_use", id: "a", name: "search_flights", input: { from: "HAN", to: "DAD" } },
        { type: "tool_use", id: "b", name: "lookup_booking", input: { orderCode: "APG-1" } },
      ],
      "tool_use",
    ),
    llmResponse([thinking, { type: "text", text: "Dạ xong ạ." }], "end_turn"),
  ]);
  const deps: ChatEngineDeps = { llm, executeTool: async (name) => `{"tool":"${name}"}` };

  const res = await runChatTurn(turn(), deps);

  assert.equal(res.reply, "Dạ xong ạ.", "đọc text theo type, bỏ qua khối thinking đứng đầu");
  const second = calls[1].messages;
  const assistantTurn = second[second.length - 2];
  assert.equal(assistantTurn.role, "assistant");
  assert.deepEqual((assistantTurn.content as FakeBlock[])[0], thinking, "khối thinking phải được gửi lại nguyên vẹn");
  const toolTurn = second[second.length - 1];
  assert.equal(toolTurn.role, "user");
  assert.deepEqual(toolTurn.content, [
    { type: "tool_result", tool_use_id: "a", content: '{"tool":"search_flights"}' },
    { type: "tool_result", tool_use_id: "b", content: '{"tool":"lookup_booking"}' },
  ]);
});

test("engine: truyền đúng model của lượt cho mọi lần gọi", async () => {
  const { llm, calls } = scriptedLlm([llmResponse([{ type: "text", text: "Dạ." }], "end_turn", "claude-haiku-5-5")]);
  const res = await runChatTurn(turn({ model: "claude-haiku-5-5" }), { llm, executeTool: async () => "{}" });
  assert.equal(calls[0].model, "claude-haiku-5-5");
  assert.equal(res.model, "claude-haiku-5-5");
});

test("engine: model từ chối (refusal) → chuyển nhân viên, không đọc content", async () => {
  const { llm } = scriptedLlm([llmResponse([], "refusal")]);
  const res = await runChatTurn(turn(), { llm, executeTool: async () => "{}" });
  assert.ok(res.reply.includes("nhân viên"));
});

test("engine: che tên nhà cung cấp nếu model lỡ nhắc + báo cờ leaked", async () => {
  const { llm } = scriptedLlm([llmResponse([{ type: "text", text: "Em đang chờ Nam Thành trả PNR ạ." }], "end_turn")]);

  const res = await runChatTurn(turn({ userText: "Vé của tôi sao rồi?" }), { llm, executeTool: async () => "{}" });

  assert.equal(res.leaked, true);
  assert.ok(!res.reply.toLowerCase().includes("nam thành"), "phải che 'Nam Thành'");
  assert.ok(res.reply.includes("đối tác"), "thay bằng 'đối tác'");
});

test("engine: lặp gọi công cụ quá số vòng → chuyển nhân viên", async () => {
  const deps: ChatEngineDeps = {
    // Luôn đòi gọi công cụ, không bao giờ trả text
    llm: async () => llmResponse([{ type: "tool_use", id: "x", name: "search_flights", input: {} }], "tool_use"),
    executeTool: async () => "{}",
  };

  const res = await runChatTurn(turn(), deps);

  assert.ok(res.reply.includes("nhân viên"), "phải chuyển nhân viên khi lặp quá");
  assert.equal(res.toolsUsed.length, 6); // MAX_TOOL_ITERATIONS
});
