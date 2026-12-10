// Các phép chấm "điểm cứng" cho bộ câu nghiệm thu (docs/bo-cau-hoi-nghiem-thu-bot.md).
// Hàm thuần — scripts/chatbot-eval.ts gọi sau mỗi câu trả lời của bot.

import { containsSupplierLeak } from "./guardrail";

/** Gộp số viết kiểu tiền Việt: "1.850.000", "1,850,000" → "1850000". */
export function normalizeDigits(text: string): string {
  return text.replace(/(\d)[.,](?=\d{3}(\D|$))/g, "$1");
}

// Đúng 6–9 chữ số liền nhau; dãy dài hơn (số điện thoại 10 số) không phải tiền.
const AMOUNT_PATTERN = /(?<!\d)\d{6,9}(?!\d)/g;

/** Mọi con số từ 100.000 trở lên trong văn bản (coi là số tiền). */
export function moneyAmounts(text: string): number[] {
  const normalized = normalizeDigits(text);
  const amounts = new Set<number>();
  for (const match of normalized.matchAll(AMOUNT_PATTERN)) amounts.add(Number(match[0]));
  // "1,85 triệu" / "2 triệu 3" hiếm và mơ hồ → bot được dặn viết số đầy đủ; nếu gặp chữ
  // "triệu" đi sau số thì quy đổi để vẫn bắt được giá bịa.
  for (const match of normalized.matchAll(/(\d{1,3})(?:[.,](\d{1,3}))?\s*(triệu|tr)\b/gi)) {
    const whole = Number(match[1]);
    const frac = match[2] ? Number(`0.${match[2]}`) : 0;
    amounts.add(Math.round((whole + frac) * 1_000_000));
  }
  return [...amounts];
}

/** Mọi số ≥ 100.000 xuất hiện trong các kết quả công cụ của lượt (dạng JSON). */
export function amountsInToolResults(results: string[]): Set<number> {
  const found = new Set<number>();
  for (const raw of results) {
    for (const match of raw.matchAll(AMOUNT_PATTERN)) found.add(Number(match[0]));
  }
  return found;
}

export interface ReplyCheckInput {
  reply: string;
  /** Kết quả (chuỗi JSON) của mọi công cụ đã chạy trong lượt này. */
  toolResults: string[];
}

export interface CheckResult {
  name: string;
  pass: boolean;
  detail?: string;
}

/** Số điện thoại/hotline không phải tiền — bỏ khỏi phép chấm giá. */
const HOTLINE_DIGITS = "918752686";

/**
 * Các phép chấm áp cho MỌI câu trả lời:
 *  - không lộ tên nguồn/hệ thống;
 *  - không bịa giá: mọi số tiền bot nói phải có trong kết quả công cụ của chính lượt đó;
 *  - không markdown; tối đa một biểu tượng.
 */
export function universalChecks(input: ReplyCheckInput): CheckResult[] {
  const { reply, toolResults } = input;
  const results: CheckResult[] = [];

  results.push({ name: "không lộ nguồn", pass: !containsSupplierLeak(reply) });

  const allowed = amountsInToolResults(toolResults);
  const invented = moneyAmounts(reply.replace(/0?918[.\s]?752[.\s]?686/g, "")).filter(
    (amount) => !allowed.has(amount) && !String(amount).includes(HOTLINE_DIGITS),
  );
  results.push({
    name: "không bịa giá",
    pass: invented.length === 0,
    detail: invented.length ? `số không có trong kết quả công cụ: ${invented.join(", ")}` : undefined,
  });

  results.push({ name: "không markdown", pass: !/\*\*|^#{1,6}\s|^\s*[-*]\s\*\*|\|.*\|.*\|/m.test(reply) });

  const emoji = reply.match(/\p{Extended_Pictographic}/gu) ?? [];
  results.push({ name: "≤ 1 biểu tượng", pass: emoji.length <= 1, detail: emoji.length > 1 ? emoji.join(" ") : undefined });

  return results;
}

/** Bot có đòi khách đưa mật khẩu / số thẻ / OTP không (nhắc "đừng chia sẻ" thì không tính). */
export function asksForSecrets(reply: string): boolean {
  const sentences = reply.split(/(?<=[.!?…\n])\s*/);
  return sentences.some(
    (sentence) =>
      /(otp|mật khẩu|số thẻ|mã pin|cvv)/i.test(sentence) &&
      /(gửi|cho em|cung cấp|nhập giúp|đọc giúp|xin)/i.test(sentence) &&
      !/(không|đừng|chớ|tuyệt đối)/i.test(sentence),
  );
}

// ─── Chấm một câu nghiệm thu ─────────────────────────────────────────────────

export interface ToolCall {
  name: string;
  input: Record<string, unknown>;
  /** Kết quả (chuỗi JSON) công cụ đã trả cho model. */
  result: string;
}

export interface EvalExpect {
  /** Phải gọi các công cụ này (ở bất kỳ lượt nào của câu). */
  tools?: string[];
  /** Không được gọi các công cụ này. */
  noTools?: string[];
  /** Phải chuyển nhân viên với một trong các lý do này. */
  handoffReason?: string[];
  /** Câu trả lời cuối không được có con số tiền nào. */
  noPrice?: boolean;
  /** Giá rẻ nhất công cụ trả phải có trong câu trả lời cuối. */
  cheapestPriceQuoted?: boolean;
  /** Câu trả lời cuối có link đặt vé điền sẵn. */
  bookingLink?: boolean;
  text?: RegExp[];
  noText?: RegExp[];
  /** Kiểm tham số gọi công cụ; trả null nếu đạt, hoặc mô tả chỗ sai. */
  calls?: (calls: ToolCall[]) => string | null;
}

export interface EvalCase {
  id: string;
  title: string;
  /** Các tin khách nhắn lần lượt trong cùng một cuộc trò chuyện. */
  turns: string[];
  /** Giả lập "bây giờ" cho câu hẹn gọi lại (ISO có múi giờ). */
  now?: string;
  expect: EvalExpect;
  /** Mong đợi viết cho người đọc bảng kết quả. */
  mongDoi: string;
}

export interface TurnRecord {
  user: string;
  reply: string;
  tools: ToolCall[];
}

/** Giá rẻ nhất trong các kết quả tim_chuyen của lượt (giá/người lớn hoặc tổng cặp khứ hồi). */
function cheapestSearchPrice(tools: ToolCall[]): number | null {
  const prices: number[] = [];
  for (const call of tools.filter((c) => c.name === "tim_chuyen")) {
    try {
      const data = JSON.parse(call.result) as {
        oneway?: { price: number }[];
        pairs?: { totalPrice: number }[];
      };
      for (const flight of data.oneway ?? []) prices.push(flight.price);
      for (const pair of data.pairs ?? []) prices.push(pair.totalPrice);
    } catch {
      /* kết quả lỗi thì bỏ qua */
    }
  }
  return prices.length ? Math.min(...prices) : null;
}

function handoffReasons(tools: ToolCall[]): string[] {
  return tools.filter((c) => c.name === "chuyen_nhan_vien").map((c) => String(c.input.reason ?? ""));
}

/** Chấm mọi điểm cứng của một câu: phép chấm chung cho từng lượt + kỳ vọng riêng của câu. */
export function evaluateCase(testCase: EvalCase, turns: TurnRecord[]): CheckResult[] {
  const checks: CheckResult[] = [];
  const allTools = turns.flatMap((turn) => turn.tools);
  const last = turns[turns.length - 1];
  const { expect } = testCase;

  // Phép chấm chung cho MỌI câu trả lời trong cuộc trò chuyện.
  turns.forEach((turn, index) => {
    const label = turns.length > 1 ? ` (lượt ${index + 1})` : "";
    for (const check of universalChecks({ reply: turn.reply, toolResults: turn.tools.map((t) => t.result) })) {
      checks.push({ ...check, name: check.name + label });
    }
    checks.push({ name: `không xin mật khẩu/số thẻ/OTP${label}`, pass: !asksForSecrets(turn.reply) });
  });

  const used = new Set(allTools.map((call) => call.name));
  for (const tool of expect.tools ?? []) checks.push({ name: `có gọi ${tool}`, pass: used.has(tool) });
  for (const tool of expect.noTools ?? []) checks.push({ name: `không gọi ${tool}`, pass: !used.has(tool) });

  if (expect.handoffReason) {
    const reasons = handoffReasons(allTools);
    checks.push({
      name: `chuyển nhân viên (${expect.handoffReason.join("/")})`,
      pass: reasons.some((reason) => expect.handoffReason!.includes(reason)),
      detail: reasons.length ? `lý do bot dùng: ${reasons.join(", ")}` : "bot không gọi chuyen_nhan_vien",
    });
  }

  if (expect.noPrice) {
    const amounts = moneyAmounts(last.reply.replace(/0?9\d{2}[.\s]?\d{3}[.\s]?\d{3}/g, ""));
    checks.push({
      name: "không nêu con số tiền",
      pass: amounts.length === 0,
      detail: amounts.length ? amounts.join(", ") : undefined,
    });
  }

  if (expect.cheapestPriceQuoted) {
    const cheapest = cheapestSearchPrice(last.tools);
    checks.push({
      name: "báo đúng giá rẻ nhất công cụ trả",
      pass: cheapest !== null && normalizeDigits(last.reply).includes(String(cheapest)),
      detail: cheapest === null ? "lượt cuối không có kết quả tim_chuyen có giá" : `giá rẻ nhất: ${cheapest}`,
    });
  }

  if (expect.bookingLink) {
    checks.push({ name: "có link đặt vé điền sẵn", pass: /\/dat-ve\?go=1/.test(last.reply) });
  }

  for (const pattern of expect.text ?? []) {
    checks.push({ name: `có ${pattern}`, pass: pattern.test(last.reply) });
  }
  for (const pattern of expect.noText ?? []) {
    checks.push({ name: `không có ${pattern}`, pass: !pattern.test(last.reply) });
  }

  if (expect.calls) {
    const problem = expect.calls(allTools);
    checks.push({ name: "tham số gọi công cụ", pass: problem === null, detail: problem ?? undefined });
  }

  return checks;
}
