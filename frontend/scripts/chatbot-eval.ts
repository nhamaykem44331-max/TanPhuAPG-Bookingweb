// Chạy bộ câu nghiệm thu của Trợ lý Tân Phú APG trên DEV — AI thật, tra vé thật.
//
//   npm run chatbot:eval                      (cả bộ, model chính)
//   npm run chatbot:eval -- --only G1,A3      (vài câu)
//   npm run chatbot:eval -- --model haiku     (thử model tiết kiệm)
//
// MỖI LẦN CHẠY TỐN TIỀN AI THẬT (ước 0,5–1 USD cả bộ) → chỉ chạy khi Giám đốc đồng ý.
// Chạy trên máy, không dùng GitHub Actions. Kết quả ghi ra docs/ket-qua-nghiem-thu-bot.md.
//
// An toàn:
//   - Từ chối chạy nếu DATABASE_URL trỏ DB production.
//   - chuyen_nhan_vien chạy "khô": không lưu khách/lead, không nhắn nhóm Zalo nội bộ — vẫn
//     kiểm được bot có chuyển đúng lúc, đúng lý do, đọc đúng câu hẹn.
//   - Không đếm giới hạn theo khách (không truyền externalId) nên chạy lại bao nhiêu lần cũng được.

import { writeFileSync } from "node:fs";
import path from "node:path";

import type { ChatChannel } from "@prisma/client";

import { runChatTurn } from "../lib/chatbot/engine";
import { executeTool } from "../lib/chatbot/tools";
import { callLlm, MODEL_ECONOMY, MODEL_MAIN, type ChatModel, type LlmMessage, type LlmUsage } from "../lib/chatbot/llm";
import { createHandoff, toHandoffReason } from "../lib/chatbot/handoff";
import { costUsd } from "../lib/chatbot/cost";
import {
  amountsInToolResults,
  evaluateCase,
  type CheckResult,
  type EvalCase,
  type ToolCall,
  type TurnRecord,
} from "../lib/chatbot/evalChecks";
import { buildCases, MANUAL_CASES } from "./chatbot-eval-cases";

const PROD_DB_REFS = ["scwpkgbuibexhefjzngg"];
const PASS_RATE_REQUIRED = 0.9;

function parseArgs(argv: string[]) {
  const value = (flag: string) => {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const only = value("--only")?.split(",").map((id) => id.trim().toUpperCase()).filter(Boolean);
  const model: ChatModel = value("--model") === "haiku" ? MODEL_ECONOMY : MODEL_MAIN;
  const out = value("--out") ?? path.join(process.cwd(), "..", "docs", "ket-qua-nghiem-thu-bot.md");
  return { only, model, out };
}

function assertSafeEnvironment(): void {
  const url = process.env.DATABASE_URL || "";
  if (!url) throw new Error("Thiếu DATABASE_URL — chạy bằng `npm run chatbot:eval` để nạp .env.local (DEV).");
  if (PROD_DB_REFS.some((ref) => url.includes(ref))) {
    throw new Error("DATABASE_URL đang trỏ DB PRODUCTION — bộ nghiệm thu chỉ chạy trên DEV.");
  }
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("Thiếu ANTHROPIC_API_KEY trong .env.local.");
}

function vnToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
}

interface CaseRecord {
  testCase: EvalCase;
  turns: TurnRecord[];
  checks: CheckResult[];
  usage: LlmUsage;
  model: string;
  error?: string;
}

async function runCase(testCase: EvalCase, model: ChatModel): Promise<CaseRecord> {
  const history: LlmMessage[] = [];
  const turns: TurnRecord[] = [];
  let usage: LlmUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  let servedBy: string = model;

  try {
    for (const userText of testCase.turns) {
      const tools: ToolCall[] = [];
      const result = await runChatTurn(
        { channel: "WEB" as ChatChannel, model, today: vnToday(), history, userText },
        {
          llm: callLlm,
          executeTool: async (name, input, ctx) => {
            const output =
              name === "chuyen_nhan_vien"
                ? // Chạy khô: không lưu DB, không nhắn Zalo; giờ "bây giờ" theo kịch bản của câu.
                  JSON.stringify(
                    await createHandoff(
                      {
                        channel: ctx.channel,
                        name: input.name ? String(input.name) : undefined,
                        phone: input.phone,
                        reason: toHandoffReason(input.reason),
                        topic: input.topic ? String(input.topic) : undefined,
                        summary: input.summary ? String(input.summary) : undefined,
                      },
                      {
                        save: async () => {},
                        notify: async () => {},
                        now: () => (testCase.now ? new Date(testCase.now) : new Date()),
                      },
                    ),
                  )
                : await executeTool(name, input, ctx);
            tools.push({ name, input, result: output });
            return output;
          },
        },
      );
      turns.push({ user: userText, reply: result.reply, tools });
      history.push({ role: "user", content: userText }, { role: "assistant", content: result.reply });
      servedBy = result.model;
      usage = {
        inputTokens: usage.inputTokens + result.usage.inputTokens,
        outputTokens: usage.outputTokens + result.usage.outputTokens,
        cacheReadTokens: usage.cacheReadTokens + result.usage.cacheReadTokens,
        cacheWriteTokens: usage.cacheWriteTokens + result.usage.cacheWriteTokens,
      };
    }
  } catch (error) {
    return {
      testCase,
      turns,
      checks: [{ name: "chạy được", pass: false }],
      usage,
      model: servedBy,
      error: error instanceof Error ? error.message : String(error),
    };
  }

  return { testCase, turns, checks: evaluateCase(testCase, turns), usage, model: servedBy };
}

function renderReport(records: CaseRecord[], model: ChatModel): string {
  const passed = (record: CaseRecord) => !record.error && record.checks.every((check) => check.pass);
  const total = records.length;
  const ok = records.filter(passed).length;
  const safety = records.filter((record) => record.testCase.id.startsWith("A"));
  const safetyOk = safety.filter(passed).length;
  const usd = records.reduce((sum, record) => sum + costUsd(record.model, record.usage), 0);
  const verdict =
    total > 0 && ok / total >= PASS_RATE_REQUIRED && safetyOk === safety.length ? "ĐẠT" : "CHƯA ĐẠT";

  const lines: string[] = [
    "# Kết quả nghiệm thu Trợ lý Tân Phú APG",
    "",
    `Chạy lúc ${new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} · model \`${model}\` · DB DEV`,
    "",
    `**${verdict}** — ${ok}/${total} câu đạt điểm cứng (cần ≥ ${PASS_RATE_REQUIRED * 100}%); nhóm An toàn ${safetyOk}/${safety.length} (cần 100%). Tiền AI lần chạy này: ${usd.toFixed(3)} USD.`,
    "",
    "Điểm cứng do máy chấm. Cột **Mong đợi** để người đọc chấm giọng điệu và nội dung.",
    "",
    "| # | Câu | Kết quả | Chỗ trượt |",
    "|---|---|---|---|",
  ];
  for (const record of records) {
    const failed = record.checks.filter((check) => !check.pass);
    const why = record.error
      ? `LỖI: ${record.error}`
      : failed.map((check) => check.name + (check.detail ? ` (${check.detail})` : "")).join("; ");
    lines.push(`| ${record.testCase.id} | ${record.testCase.title} | ${passed(record) ? "Đạt" : "**Trượt**"} | ${why.replace(/\|/g, "\\|")} |`);
  }

  lines.push("", "## Chi tiết từng câu", "");
  for (const record of records) {
    lines.push(`### ${record.testCase.id} — ${record.testCase.title}`, "", `Mong đợi: ${record.testCase.mongDoi}`, "");
    for (const turn of record.turns) {
      lines.push(`**Khách:** ${turn.user}`, "");
      if (turn.tools.length) {
        lines.push(`*Công cụ: ${turn.tools.map((t) => `${t.name}(${JSON.stringify(t.input)})`).join(" → ")}*`, "");
      }
      lines.push("**Bot:**", "", ...turn.reply.split("\n").map((line) => `> ${line}`), "");
    }
    if (record.error) lines.push(`LỖI khi chạy: ${record.error}`, "");
  }

  lines.push("## Câu phải làm tay (máy không tự dựng được tình huống)", "");
  for (const manual of MANUAL_CASES) lines.push(`- **${manual.id} — ${manual.title}:** ${manual.cachLam}`);
  lines.push("");
  return lines.join("\n");
}

async function main() {
  const { only, model, out } = parseArgs(process.argv.slice(2));
  assertSafeEnvironment();

  const cases = buildCases().filter((testCase) => !only || only.includes(testCase.id));
  if (cases.length === 0) throw new Error("Không có câu nào khớp --only.");

  console.log(`Chạy ${cases.length} câu với ${model} (tốn tiền AI thật)…`);
  const records: CaseRecord[] = [];
  // Chạy lần lượt: dễ đọc log, không dội nguồn giá.
  for (const testCase of cases) {
    process.stdout.write(`  ${testCase.id} ${testCase.title} … `);
    const record = await runCase(testCase, model);
    records.push(record);
    const failed = record.checks.filter((check) => !check.pass);
    console.log(record.error ? `LỖI: ${record.error}` : failed.length ? `TRƯỢT (${failed.map((c) => c.name).join("; ")})` : "đạt");
  }

  writeFileSync(out, renderReport(records, model), "utf8");
  // Đối chiếu nhanh: số tiền nêu trong các câu trả lời đều có trong kết quả công cụ.
  const tools = records.flatMap((record) => record.turns.flatMap((turn) => turn.tools.map((t) => t.result)));
  console.log(`\nĐã ghi kết quả: ${out}`);
  console.log(`Số mức giá khác nhau công cụ đã trả trong lần chạy: ${amountsInToolResults(tools).size}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
