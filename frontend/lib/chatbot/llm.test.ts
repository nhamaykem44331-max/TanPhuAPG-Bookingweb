import assert from "node:assert/strict";
import { test, afterEach } from "node:test";

import {
  buildLlmParams,
  isChatbotConfigured,
  usageOf,
  MODEL_ECONOMY,
  MODEL_MAIN,
  type LlmCallOptions,
  type LlmResponse,
} from "./llm";

afterEach(() => {
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.CHATBOT_ENABLED;
});

function baseOpts(overrides: Partial<LlmCallOptions> = {}): LlmCallOptions {
  return {
    system: "SYS",
    messages: [{ role: "user", content: "Chào shop" }],
    model: MODEL_MAIN,
    ...overrides,
  };
}

test("isChatbotConfigured: cần cả CHATBOT_ENABLED=true lẫn ANTHROPIC_API_KEY", () => {
  assert.equal(isChatbotConfigured(), false);
  process.env.ANTHROPIC_API_KEY = "sk-ant-test";
  assert.equal(isChatbotConfigured(), false);
  process.env.CHATBOT_ENABLED = "true";
  assert.equal(isChatbotConfigured(), true);
  process.env.ANTHROPIC_API_KEY = "   ";
  assert.equal(isChatbotConfigured(), false);
});

test("buildLlmParams: system có cache_control, effort low, không gửi tham số bị Sonnet 5.5 từ chối", () => {
  const params = buildLlmParams(baseOpts()) as unknown as Record<string, unknown>;

  assert.equal(params.model, "claude-sonnet-5-5");
  assert.deepEqual(params.system, [
    { type: "text", text: "SYS", cache_control: { type: "ephemeral" } },
  ]);
  assert.deepEqual(params.output_config, { effort: "low" });
  // Các tham số này trả 400 trên Sonnet 5.5 / phiên bản API mới → tuyệt đối không gửi.
  for (const banned of ["temperature", "top_p", "top_k", "thinking", "tool_choice"]) {
    assert.ok(!(banned in params), `không được gửi ${banned}`);
  }
  assert.ok(!("tools" in params), "không có công cụ thì không gửi mảng tools rỗng");
});

test("buildLlmParams: Sonnet bật model dự phòng khi bị từ chối, Haiku thì không", () => {
  const main = buildLlmParams(baseOpts({ model: MODEL_MAIN }));
  assert.equal(main.fallbacks, "default");
  assert.deepEqual(main.betas, ["server-side-fallback-2026-07-01"]);

  const economy = buildLlmParams(baseOpts({ model: MODEL_ECONOMY }));
  assert.equal(economy.model, "claude-haiku-5-5");
  assert.equal(economy.fallbacks, undefined);
  assert.equal(economy.betas, undefined);
});

test("buildLlmParams: truyền nguyên tools và max_tokens", () => {
  const tools = [
    { name: "t", description: "d", input_schema: { type: "object" as const, properties: {} } },
  ];
  const params = buildLlmParams(baseOpts({ tools, maxTokens: 1234 }));
  assert.equal(params.max_tokens, 1234);
  assert.deepEqual(params.tools, tools);
});

test("usageOf: đọc đủ token thường và token cache, thiếu thì coi là 0", () => {
  const usage = usageOf({
    usage: {
      input_tokens: 100,
      output_tokens: 40,
      cache_read_input_tokens: 900,
      cache_creation_input_tokens: null,
    },
  } as unknown as LlmResponse);
  assert.deepEqual(usage, {
    inputTokens: 100,
    outputTokens: 40,
    cacheReadTokens: 900,
    cacheWriteTokens: 0,
  });
});
