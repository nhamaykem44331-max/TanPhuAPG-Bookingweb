import assert from "node:assert/strict";
import { test } from "node:test";

import { budgetBucket, costUsd, decideModel, type BudgetState } from "./cost";

const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

test("costUsd: Sonnet 5.5 tính đủ token thường + đọc cache + ghi cache", () => {
  const usd = costUsd("claude-sonnet-5-5", {
    inputTokens: 1_000_000,
    outputTokens: 100_000,
    cacheReadTokens: 2_000_000,
    cacheWriteTokens: 400_000,
  });
  // 2 + 1 + 0,2 + 1
  near(usd, 4.2);
});

test("costUsd: Haiku 5.5 rẻ hơn Sonnet 20 lần ở token thường", () => {
  const usage = { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 0, cacheWriteTokens: 0 };
  near(costUsd("claude-haiku-5-5", usage), 0.6);
  near(costUsd("claude-sonnet-5-5", usage), 12);
});

test("costUsd: model lạ tính theo giá cao (không bao giờ tính thiếu)", () => {
  const usage = { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  near(costUsd("claude-model-moi", usage), 2);
});

test("budgetBucket: Haiku vào trần phụ, còn lại (kể cả model dự phòng) vào trần chính", () => {
  assert.equal(budgetBucket("claude-haiku-5-5"), "economy");
  assert.equal(budgetBucket("claude-sonnet-5-5"), "main");
  assert.equal(budgetBucket("claude-sonnet-5"), "main");
});

function state(overrides: Partial<BudgetState> = {}): BudgetState {
  return { spentMainUsd: 0, spentEconomyUsd: 0, capMainUsd: 30, capEconomyUsd: 5, disabled: false, ...overrides };
}

test("decideModel: dưới 80% → Sonnet, chưa cảnh báo", () => {
  assert.deepEqual(decideModel(state({ spentMainUsd: 23.99 })), {
    mode: "main",
    model: "claude-sonnet-5-5",
    nearCap: false,
  });
});

test("decideModel: từ 80% (24 USD) → vẫn Sonnet nhưng bật cảnh báo", () => {
  assert.deepEqual(decideModel(state({ spentMainUsd: 24 })), {
    mode: "main",
    model: "claude-sonnet-5-5",
    nearCap: true,
  });
});

test("decideModel: chạm trần Sonnet → chuyển Haiku", () => {
  assert.deepEqual(decideModel(state({ spentMainUsd: 30 })), { mode: "economy", model: "claude-haiku-5-5" });
  assert.deepEqual(decideModel(state({ spentMainUsd: 31.2, spentEconomyUsd: 4.99 })), {
    mode: "economy",
    model: "claude-haiku-5-5",
  });
});

test("decideModel: hết cả hai trần → ngừng; tổng không vượt 35 USD", () => {
  assert.deepEqual(decideModel(state({ spentMainUsd: 30, spentEconomyUsd: 5 })), {
    mode: "off",
    reason: "over_budget",
  });
});

test("decideModel: công tắc tắt khẩn cấp thắng mọi thứ", () => {
  assert.deepEqual(decideModel(state({ disabled: true })), { mode: "off", reason: "disabled" });
});

test("decideModel: trần sửa trên màn quản trị có hiệu lực ngay", () => {
  assert.equal(decideModel(state({ spentMainUsd: 30, capMainUsd: 50 })).mode, "main");
  assert.equal(decideModel(state({ spentMainUsd: 10, capMainUsd: 0, capEconomyUsd: 0 })).mode, "off");
});
