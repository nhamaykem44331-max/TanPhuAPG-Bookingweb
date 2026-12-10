// Tính tiền AI và quyết định model theo trần chi phí tháng (thiết kế mục 4.2, chốt 10/12/2026).
//
// Hàm thuần, không đụng DB: tầng service đọc tổng chi tháng + trần từ DB rồi gọi vào đây.
// Trần: Sonnet 30 USD/tháng → hết thì chuyển Haiku thêm tối đa 5 USD → hết thì ngừng hẳn.

import { MODEL_ECONOMY, MODEL_MAIN, type ChatModel, type LlmUsage } from "./llm";

interface ModelPrice {
  /** USD cho 1 triệu token. */
  input: number;
  output: number;
  cacheRead: number;
  /** Ghi cache 5 phút. */
  cacheWrite: number;
}

// Bảng giá soát theo skill claude-api, 12/2026. Đổi model/giá → sửa ở đây.
const PRICES: Record<string, ModelPrice> = {
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  // Model dự phòng Anthropic tự chuyển sang khi Sonnet 5.5 từ chối.
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  // Haiku 5.5, prompt ≤ 100K token (chatbot không bao giờ tới ngưỡng bảng giá cao).
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};

// Model lạ (Anthropic đổi model dự phòng) → tính theo giá cao nhất đang biết, thà dư còn hơn thiếu.
const UNKNOWN_MODEL_PRICE = PRICES["claude-sonnet-5-5"];

/** Tiền USD của một lượt chat, tính cả token đọc/ghi cache. */
export function costUsd(model: string, usage: LlmUsage): number {
  const price = PRICES[model] ?? UNKNOWN_MODEL_PRICE;
  return (
    (usage.inputTokens * price.input +
      usage.outputTokens * price.output +
      usage.cacheReadTokens * price.cacheRead +
      usage.cacheWriteTokens * price.cacheWrite) /
    1_000_000
  );
}

/** Lượt này tính vào trần nào: Haiku → trần phụ; mọi model khác → trần chính. */
export function budgetBucket(model: string): "main" | "economy" {
  return model === MODEL_ECONOMY ? "economy" : "main";
}

export const DEFAULT_MAIN_CAP_USD = 30;
export const DEFAULT_ECONOMY_CAP_USD = 5;
const WARN_RATIO = 0.8;

export interface BudgetState {
  /** Đã chi tháng này (giờ VN) cho từng trần. */
  spentMainUsd: number;
  spentEconomyUsd: number;
  capMainUsd: number;
  capEconomyUsd: number;
  /** Công tắc tắt bot khẩn cấp trên màn quản trị. */
  disabled: boolean;
}

export type BudgetDecision =
  | { mode: "main"; model: ChatModel; nearCap: boolean }
  | { mode: "economy"; model: ChatModel }
  | { mode: "off"; reason: "disabled" | "over_budget" };

/** Chọn model cho lượt tiếp theo. `nearCap` = đã qua 80% trần chính (để báo nội bộ một lần). */
export function decideModel(state: BudgetState): BudgetDecision {
  if (state.disabled) return { mode: "off", reason: "disabled" };
  if (state.spentMainUsd < state.capMainUsd) {
    return {
      mode: "main",
      model: MODEL_MAIN,
      nearCap: state.spentMainUsd >= state.capMainUsd * WARN_RATIO,
    };
  }
  if (state.spentEconomyUsd < state.capEconomyUsd) return { mode: "economy", model: MODEL_ECONOMY };
  return { mode: "off", reason: "over_budget" };
}
