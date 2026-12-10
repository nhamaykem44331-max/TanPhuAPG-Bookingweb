// Định nghĩa công cụ (tool) cho model + bộ thực thi công cụ.
//
// Nguyên tắc (thiết kế mục 5): mỗi công cụ là một hàm định sẵn chạy TRONG máy chủ web, chỉ trả
// dữ liệu đã lọc; lỗi thì trả {error} — không bao giờ trả số 0 hay số cũ. Mọi kết quả đi qua
// sanitizeToolResult trước khi tới model.
//
// 6 công cụ: tim_chuyen · tinh_tong_ca_nha · ngay_re_nhat · tra_huong_dan · tra_don · chuyen_nhan_vien

import type { Cabin, SearchPayload, TripType } from "@/lib/types";
import { isValidIATA } from "@/lib/utils";
import type { ChatChannel } from "@prisma/client";
import {
  DAY_PERIODS,
  searchFlightsForChat,
  type ChatSearchFilters,
  type DayPeriod,
  type RawSelection,
} from "./searchService";
import { lowestFaresForChat } from "./lowestFareService";
import { GROUP_THRESHOLD, quoteTotalForChat } from "./quoteTotalService";
import { GUIDE_TOPICS, readGuide } from "./guideService";
import { lookupBookingForChat } from "./lookupService";
import { createHandoff, HANDOFF_REASONS, toHandoffReason } from "./handoff";
import { sanitizeToolResult } from "./guardrail";
import { checkLookupLimit } from "./rateLimit";
import { sendN8nZalo } from "@/lib/notifications/channels/n8nZalo";
import type { LlmTool } from "./llm";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://tanphuapg.com").replace(/\/+$/, "");

const CABINS: Cabin[] = ["economy", "premium", "business", "first"];

function toCabin(value: unknown): Cabin {
  const v = String(value || "economy").toLowerCase();
  return (CABINS as string[]).includes(v) ? (v as Cabin) : "economy";
}

function toInt(value: unknown, fallback: number): number {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) ? n : fallback;
}

function toPeriod(value: unknown): DayPeriod | undefined {
  const v = String(value || "").toLowerCase();
  return (DAY_PERIODS as readonly string[]).includes(v) ? (v as DayPeriod) : undefined;
}

/** YYYY-MM-DD và là ngày có thật (30/02 → false). */
export function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function toSearchPayload(input: Record<string, unknown>): SearchPayload {
  const tripType: TripType = String(input.tripType || "oneway") === "roundtrip" ? "roundtrip" : "oneway";
  return {
    from: String(input.from || "").trim().toUpperCase(),
    to: String(input.to || "").trim().toUpperCase(),
    date: String(input.date || "").trim(),
    returnDate: input.returnDate ? String(input.returnDate).trim() : undefined,
    adults: Math.max(1, toInt(input.adults, 1)),
    children: Math.max(0, toInt(input.children, 0)),
    infants: Math.max(0, toInt(input.infants, 0)),
    cabin: toCabin(input.cabin),
    tripType,
  };
}

function toFilters(input: Record<string, unknown>): ChatSearchFilters {
  const airlines = Array.isArray(input.airlines)
    ? input.airlines.map((code) => String(code).trim().toUpperCase()).filter((code) => /^[A-Z0-9]{2}$/.test(code))
    : [];
  return {
    departPeriod: toPeriod(input.departPeriod),
    returnPeriod: toPeriod(input.returnPeriod),
    directOnly: input.directOnly === true,
    airlines: airlines.length > 0 ? airlines : undefined,
  };
}

/** Link /dat-ve điền sẵn tiêu chí; trang đọc tham số ở components/home/HomeSearchExperience.tsx. */
export function buildBookingUrl(p: SearchPayload): string {
  const q = new URLSearchParams({
    go: "1",
    from: p.from,
    to: p.to,
    date: p.date,
    adults: String(p.adults),
    children: String(p.children),
    infants: String(p.infants),
    cabin: p.cabin,
    tripType: p.tripType,
  });
  if (p.tripType === "roundtrip" && p.returnDate) q.set("returnDate", p.returnDate);
  return `${SITE_URL}/dat-ve?${q.toString()}`;
}

const PARTY_PROPERTIES = {
  adults: { type: "integer", description: "Số người lớn (từ 12 tuổi), ít nhất 1" },
  children: { type: "integer", description: "Số trẻ em 2–11 tuổi" },
  infants: { type: "integer", description: "Số em bé dưới 2 tuổi (ngồi cùng người lớn)" },
} as const;

export const CHAT_TOOLS: LlmTool[] = [
  {
    name: "tim_chuyen",
    description:
      "Tìm chuyến bay thật và lấy GIÁ BÁN cho 1 người lớn, kèm hạng vé và hành lý thật của từng hạng. Gọi MỖI LẦN khách hỏi giá hay chuyến bay (không dùng lại giá của lượt trước). Kết quả có `ref` cho từng chuyến để tính tổng cả nhà, `quotedAt` (giờ tra giá) và `bookingUrl`. Nếu markupApplied=false thì KHÔNG được báo giá.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        from: { type: "string", description: "Mã sân bay đi (IATA 3 ký tự, vd HAN)" },
        to: { type: "string", description: "Mã sân bay đến (IATA 3 ký tự, vd SGN)" },
        date: { type: "string", description: "Ngày đi YYYY-MM-DD" },
        returnDate: { type: "string", description: "Ngày về YYYY-MM-DD (chỉ khi khứ hồi)" },
        tripType: { type: "string", enum: ["oneway", "roundtrip"], description: "Một chiều hay khứ hồi" },
        ...PARTY_PROPERTIES,
        cabin: { type: "string", enum: CABINS, description: "Hạng ghế, mặc định economy" },
        departPeriod: {
          type: "string",
          enum: [...DAY_PERIODS],
          description: "Chỉ lấy chuyến ĐI cất cánh buổi này: sang 5–11h, trua 11–14h, chieu 14–18h, toi 18–22h, dem 22–5h",
        },
        returnPeriod: { type: "string", enum: [...DAY_PERIODS], description: "Buổi cất cánh chuyến VỀ (khứ hồi)" },
        directOnly: { type: "boolean", description: "true = chỉ lấy chuyến bay thẳng" },
        airlines: {
          type: "array",
          items: { type: "string" },
          description: "Chỉ lấy các hãng này, mã IATA 2 ký tự (VN, VJ, QH, VU...)",
        },
      },
      required: ["from", "to", "date"],
    },
  },
  {
    name: "tinh_tong_ca_nha",
    description:
      "Tính TỔNG TIỀN cho cả nhà (người lớn + trẻ em + em bé) của 1–3 chuyến vừa tìm, đúng như web tính khi giữ chỗ. BẮT BUỘC dùng khi có hơn 1 khách hoặc có trẻ em/em bé — không tự nhân hay cộng giá. `refs` lấy từ kết quả tim_chuyen TRONG CÙNG LƯỢT này.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        refs: {
          type: "array",
          items: { type: "string" },
          description: "1–3 mã ref của chuyến (vd C1) hoặc cặp khứ hồi (vd K1) từ tim_chuyen",
        },
        ...PARTY_PROPERTIES,
      },
      required: ["refs", "adults"],
    },
  },
  {
    name: "ngay_re_nhat",
    description:
      "Lịch giá rẻ theo ngày của một tuyến, 1 chiều, 1 người lớn — dùng khi khách hỏi ngày nào rẻ. Đây là GIÁ THAM KHẢO: chỉ được nói 'khoảng từ …', rồi gọi tim_chuyen cho ngày khách chọn để có giá chốt. Hỏi ngày về rẻ thì đổi chỗ from/to.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        from: { type: "string", description: "Mã sân bay đi (IATA)" },
        to: { type: "string", description: "Mã sân bay đến (IATA)" },
        startDate: { type: "string", description: "Ngày đầu khoảng cần xem, YYYY-MM-DD" },
        endDate: { type: "string", description: "Ngày cuối khoảng cần xem, YYYY-MM-DD (tối đa 31 ngày)" },
      },
      required: ["from", "to", "startDate", "endDate"],
    },
  },
  {
    name: "tra_huong_dan",
    description:
      "Đọc nội dung chính thức trên website Tân Phú APG để trả lời câu hỏi chung. Chủ đề: dat-ve-thanh-toan (quy trình đặt, giữ chỗ, thanh toán), hoa-don-vat, cau-hoi-thuong-gap (đại lý, các cơ sở, vé đoàn, thanh toán), hanh-ly (quy định chung — hành lý của một chuyến cụ thể thì lấy từ tim_chuyen), hoan-doi-huy (chỉ phần chung), san-ve-gia-re, thuyen-vien. Trả lời theo nội dung nhận được và gửi kèm `url`.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        topic: { type: "string", enum: Object.keys(GUIDE_TOPICS), description: "Chủ đề cần đọc" },
      },
      required: ["topic"],
    },
  },
  {
    name: "tra_don",
    description:
      "Tra trạng thái đơn đã đặt bằng mã đơn và số điện thoại: tình trạng thanh toán, hạn giữ chỗ, hành trình. Cần cả mã đơn và SĐT; không khớp trả found=false.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        orderCode: { type: "string", description: "Mã đơn, vd APG-260512-A1B2C3" },
        phone: { type: "string", description: "Số điện thoại khách đã dùng khi đặt" },
      },
      required: ["orderCode", "phone"],
    },
  },
  {
    name: "chuyen_nhan_vien",
    description:
      "Chuyển khách cho nhân viên gọi lại. Dùng khi: đoàn từ 9 khách, khách doanh nghiệp, thuyền viên, khách viết tiếng Anh, hành trình nhiều chặng, đổi/hoàn/hủy sau khi mua, hỏi điều kiện đổi/hoàn của hạng vé, không báo được giá, khách muốn gặp người. Xin tên và SĐT trước khi gọi. Kết quả có `loiHen`: đọc lại ĐÚNG câu đó cho khách, không tự hứa thời gian khác.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        name: { type: "string", description: "Tên khách" },
        phone: { type: "string", description: "SĐT khách để gọi lại" },
        reason: { type: "string", enum: [...HANDOFF_REASONS], description: "Lý do chuyển" },
        topic: { type: "string", description: "Nhu cầu ngắn gọn: tuyến, ngày, số khách" },
        summary: { type: "string", description: "Tóm tắt hội thoại cho nhân viên" },
      },
      required: ["phone", "reason"],
    },
  },
];

export interface ToolContext {
  conversationId?: string;
  channel: ChatChannel;
  /** Định danh khách + IP — để đếm lượt tra vé theo ngày (thiếu externalId thì không đếm). */
  externalId?: string;
  ip?: string;
  /** Hôm nay YYYY-MM-DD giờ Việt Nam. */
  today?: string;
  /** Chuyến gốc ứng với các `ref` đã trả trong LƯỢT này — giữ ở máy chủ, model không thấy. */
  selections?: Map<string, RawSelection>;
}

const LOOKUP_LIMIT_RESULT = JSON.stringify({
  error: "LOOKUP_LIMIT",
  note: "Khách đã tra vé quá số lượt cho phép trong hôm nay. KHÔNG tra thêm và KHÔNG báo giá. Lịch sự mời khách để lại tên + SĐT để nhân viên tư vấn tiếp (chuyen_nhan_vien) hoặc gọi hotline.",
});

/** Đếm 1 lượt tra vé; true = đã vượt trần trong ngày, công cụ phải dừng. */
async function lookupLimitReached(ctx: ToolContext): Promise<boolean> {
  if (!ctx.externalId) return false;
  const verdict = await checkLookupLimit({ channel: ctx.channel, externalId: ctx.externalId, ip: ctx.ip });
  return !verdict.ok;
}

function fail(error: string, note: string): string {
  return JSON.stringify({ error, note });
}

/**
 * Thực thi 1 tool call, trả về chuỗi JSON để đưa lại cho model. Không bao giờ throw.
 * MỌI kết quả đi qua sanitizeToolResult trước khi tới model; công cụ nào trả thứ bị cấm
 * (tên nguồn, giá vốn, id nội bộ) thì bị cắt và báo nội bộ để sửa công cụ đó.
 */
export async function executeTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<string> {
  const { text, leaked } = sanitizeToolResult(await runTool(name, input, ctx));
  if (leaked) {
    console.error(`[chatbot/tools] công cụ ${name} trả dữ liệu bị cấm — đã cắt trước khi đưa model.`);
    sendN8nZalo({
      content: `⚠️ CHATBOT: công cụ ${name} trả dữ liệu nguồn/giá vốn (đã cắt, model không thấy). Cần sửa công cụ.`,
    }).catch(() => {});
  }
  return text;
}

async function runTool(name: string, input: Record<string, unknown>, ctx: ToolContext): Promise<string> {
  try {
    if (name === "tim_chuyen") return await runSearch(input, ctx);
    if (name === "tinh_tong_ca_nha") return await runTotal(input, ctx);
    if (name === "ngay_re_nhat") return await runCheapestDays(input, ctx);
    if (name === "tra_huong_dan") return JSON.stringify(await readGuide(String(input.topic || ""), SITE_URL));
    if (name === "tra_don") {
      return JSON.stringify(
        await lookupBookingForChat(String(input.orderCode || ""), String(input.phone || "")),
      );
    }
    if (name === "chuyen_nhan_vien") return await runHandoff(input, ctx);
    return JSON.stringify({ error: `Unknown tool: ${name}` });
  } catch (error) {
    console.error(`[chatbot/tools] executeTool(${name}) lỗi:`, error);
    return fail("TOOL_FAILED", "Công cụ lỗi. KHÔNG báo giá hay thông tin nào từ công cụ này; xin lỗi khách và mời để lại SĐT hoặc gọi hotline.");
  }
}

async function runSearch(input: Record<string, unknown>, ctx: ToolContext): Promise<string> {
  const payload = toSearchPayload(input);
  if (!isValidIATA(payload.from) || !isValidIATA(payload.to)) {
    return fail("INVALID_AIRPORT", "Mã sân bay phải là mã IATA 3 chữ cái. Hỏi lại khách điểm đi/điểm đến.");
  }
  if (!isRealDate(payload.date) || (payload.returnDate && !isRealDate(payload.returnDate))) {
    return fail("INVALID_DATE", "Ngày không có thật hoặc sai định dạng. Hỏi lại khách ngày bay.");
  }
  if (ctx.today && payload.date < ctx.today) {
    return fail("PAST_DATE", "Ngày đi đã qua. Hỏi lại khách ngày bay.");
  }
  if (payload.tripType === "roundtrip" && (!payload.returnDate || payload.returnDate < payload.date)) {
    return fail("INVALID_RETURN_DATE", "Khứ hồi cần ngày về không sớm hơn ngày đi. Hỏi lại khách.");
  }
  if (payload.adults + payload.children + payload.infants >= GROUP_THRESHOLD) {
    return fail(
      "GROUP_TOO_LARGE",
      "Đoàn từ 9 khách có giá đoàn riêng. KHÔNG báo giá lẻ; hỏi tuyến, ngày, số khách, tên, SĐT rồi dùng chuyen_nhan_vien (reason=doan).",
    );
  }
  if (await lookupLimitReached(ctx)) return LOOKUP_LIMIT_RESULT;

  const { result, raw } = await searchFlightsForChat(payload, toFilters(input));
  ctx.selections ??= new Map();
  for (const [ref, selection] of raw) ctx.selections.set(ref, selection);

  const manyPassengers = payload.adults + payload.children + payload.infants > 1;
  let note: string;
  if (!result.markupApplied) {
    note = "markupApplied=false: KHÔNG báo giá cho khách. Nói hệ thống đang cập nhật giá, xin SĐT và dùng chuyen_nhan_vien (reason=khong_bao_gia_duoc).";
  } else if (result.matched === 0) {
    note = result.totalFound > 0
      ? "Không có chuyến nào khớp điều kiện lọc của khách. Nói rõ điều đó và hỏi khách có muốn nới điều kiện không."
      : "Nguồn không trả chuyến nào cho ngày/tuyến này. Gợi ý khách thử ngày khác.";
  } else {
    note =
      `Giá là GIÁ BÁN cho 1 người lớn, tra lúc ${result.quotedAt} — khi báo giá luôn kèm giờ tra và "giá có thể thay đổi". ` +
      (manyPassengers
        ? "Khách đi nhiều người: gọi tinh_tong_ca_nha với ref của 1–3 chuyến phù hợp nhất để báo TỔNG cả nhà. "
        : "") +
      "Hạng vé nào pricePerAdult=null thì không báo giá hạng đó. Hành lý nào null thì nói chưa có thông tin, không đoán.";
  }
  return JSON.stringify({ ...result, bookingUrl: buildBookingUrl(payload), note });
}

async function runTotal(input: Record<string, unknown>, ctx: ToolContext): Promise<string> {
  const refs = Array.isArray(input.refs) ? input.refs.map((ref) => String(ref).trim().toUpperCase()) : [];
  if (refs.length === 0 || refs.length > 3) {
    return fail("INVALID_REFS", "Cần 1–3 mã ref lấy từ kết quả tim_chuyen trong lượt này.");
  }
  const counts = {
    adults: Math.max(0, toInt(input.adults, 1)),
    children: Math.max(0, toInt(input.children, 0)),
    infants: Math.max(0, toInt(input.infants, 0)),
  };

  const totals = await Promise.all(
    refs.map(async (ref) => {
      const selection = ctx.selections?.get(ref);
      if (!selection) return { ref, ok: false as const, error: "REF_NOT_FOUND" };
      return { ref, ...(await quoteTotalForChat(selection, counts)) };
    }),
  );

  return JSON.stringify({
    totals,
    note:
      "total là TỔNG GIÁ BÁN cho cả nhà. Chuyến nào ok=false thì KHÔNG báo tổng cho chuyến đó: REF_NOT_FOUND → gọi tim_chuyen lại rồi tính; GROUP_TOO_LARGE → chuyển nhân viên; INVALID_PARTY → mỗi em bé cần đi kèm 1 người lớn, hỏi lại khách; còn lại → báo 'giá từ X/người lớn' theo tim_chuyen và mời khách bấm link để web tính đúng tổng.",
  });
}

async function runCheapestDays(input: Record<string, unknown>, ctx: ToolContext): Promise<string> {
  const from = String(input.from || "").trim().toUpperCase();
  const to = String(input.to || "").trim().toUpperCase();
  const startDate = String(input.startDate || "").trim();
  const endDate = String(input.endDate || "").trim();
  if (!isValidIATA(from) || !isValidIATA(to)) {
    return fail("INVALID_AIRPORT", "Mã sân bay phải là mã IATA 3 chữ cái. Hỏi lại khách điểm đi/điểm đến.");
  }
  if (!isRealDate(startDate) || !isRealDate(endDate) || endDate < startDate) {
    return fail("INVALID_DATE", "Khoảng ngày không hợp lệ. Hỏi lại khách khoảng thời gian muốn xem.");
  }
  if (await lookupLimitReached(ctx)) return LOOKUP_LIMIT_RESULT;

  const result = await lowestFaresForChat({ from, to, startDate, endDate, today: ctx.today ?? startDate });
  const note = !result.markupApplied
    ? "markupApplied=false: KHÔNG báo số nào. Xin SĐT và dùng chuyen_nhan_vien (reason=khong_bao_gia_duoc)."
    : result.days.length === 0
      ? "Chưa có dữ liệu lịch giá cho khoảng này. Đề nghị khách chọn một ngày cụ thể để tìm chuyến."
      : "GIÁ THAM KHẢO 1 chiều, 1 người lớn: chỉ nói 'khoảng từ …'. Trước khi báo giá chốt phải gọi tim_chuyen cho ngày khách chọn.";
  return JSON.stringify({ ...result, note });
}

async function runHandoff(input: Record<string, unknown>, ctx: ToolContext): Promise<string> {
  const result = await createHandoff({
    channel: ctx.channel,
    conversationId: ctx.conversationId,
    name: input.name ? String(input.name) : undefined,
    phone: input.phone,
    reason: toHandoffReason(input.reason),
    topic: input.topic ? String(input.topic) : undefined,
    summary: input.summary ? String(input.summary) : undefined,
  });
  if (!result.ok) {
    return fail("INVALID_PHONE", "Số điện thoại chưa đúng. Xin lại khách số di động 10 số, rồi gọi lại công cụ.");
  }
  return JSON.stringify(result);
}
