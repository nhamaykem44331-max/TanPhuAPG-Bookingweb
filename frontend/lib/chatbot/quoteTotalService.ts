// Tính TỔNG TIỀN CẢ NHÀ (người lớn + trẻ em + em bé) cho một chuyến khách đang cân nhắc.
//
// Dùng đúng hàm quoteBooking mà /api/booking/hold dùng lúc giữ chỗ → con số bot báo trùng số
// web tính khi khách bấm giữ chỗ (gồm vé em bé, markup theo số khách, phí dịch vụ nếu có).
// quoteBooking chỉ đọc tripType / outbound / inbound / passengers[].type nên ở đây dựng hành
// khách giả theo loại — KHÔNG có tên, ngày sinh, giấy tờ của ai.
//
// Model chỉ nhận tổng GIÁ BÁN. Giá vốn, markup, quy tắc cộng giá ở lại máy chủ.

import type { HoldInput } from "@/lib/bookings/schemas";
import { quoteBooking, type QuoteServiceResult } from "@/lib/pricing/quoteService";
import type { RawSelection } from "./searchService";

export interface PartyCounts {
  adults: number;
  children: number;
  infants: number;
}

/** Đoàn từ 9 khách trở lên → không tự báo giá, chuyển nhân viên (chốt 10/12/2026). */
export const GROUP_THRESHOLD = 9;

export type ChatTotalResult =
  | {
      ok: true;
      /** Tổng GIÁ BÁN cho cả nhà, VND. */
      total: number;
      /** Tổng từng chiều (khứ hồi có 2 dòng). */
      legs: { leg: "outbound" | "inbound"; route: string; total: number }[];
      passengers: PartyCounts;
    }
  | { ok: false; error: "GROUP_TOO_LARGE" | "INVALID_PARTY" | "QUOTE_FAILED" | "NO_MARKUP" };

export interface QuoteTotalDeps {
  quote: (input: HoldInput, channel: "web") => Promise<QuoteServiceResult>;
}

const defaultDeps: QuoteTotalDeps = { quote: quoteBooking };

function pseudoPassengers(counts: PartyCounts): { type: "ADT" | "CHD" | "INF" }[] {
  return [
    ...Array.from({ length: counts.adults }, () => ({ type: "ADT" as const })),
    ...Array.from({ length: counts.children }, () => ({ type: "CHD" as const })),
    ...Array.from({ length: counts.infants }, () => ({ type: "INF" as const })),
  ];
}

export async function quoteTotalForChat(
  selection: RawSelection,
  counts: PartyCounts,
  deps: QuoteTotalDeps = defaultDeps,
): Promise<ChatTotalResult> {
  const { adults, children, infants } = counts;
  // Mỗi em bé phải đi kèm một người lớn (quy định chung của các hãng).
  if (adults < 1 || children < 0 || infants < 0 || infants > adults) {
    return { ok: false, error: "INVALID_PARTY" };
  }
  if (adults + children + infants >= GROUP_THRESHOLD) return { ok: false, error: "GROUP_TOO_LARGE" };

  const input = {
    tripType: selection.inbound ? "ROUNDTRIP" : "ONEWAY",
    outbound: selection.outbound,
    inbound: selection.inbound,
    passengers: pseudoPassengers(counts),
  } as unknown as HoldInput;

  let quote: QuoteServiceResult;
  try {
    quote = await deps.quote(input, "web");
  } catch (error) {
    // Giá hết hạn, hết chỗ, nguồn lỗi... → không có tổng thật thì không báo tổng.
    console.error("[chatbot/quoteTotalService] báo giá thất bại:", error);
    return { ok: false, error: "QUOTE_FAILED" };
  }

  const net = Number(quote.totalNetPrice.toFixed(0));
  const total = Number(quote.totalSellPrice.toFixed(0));
  // Tổng bán phải lớn hơn tổng vốn — nếu không là chưa cộng được giá, không được báo.
  if (!Number.isFinite(total) || total <= 0 || total <= net) return { ok: false, error: "NO_MARKUP" };

  return {
    ok: true,
    total,
    legs: quote.legs.map((leg) => ({
      leg: leg.legKey,
      route: leg.route,
      total: Number(leg.sellPrice.toFixed(0)),
    })),
    passengers: { adults, children, infants },
  };
}
