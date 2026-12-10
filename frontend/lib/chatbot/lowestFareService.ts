// Lịch giá rẻ theo ngày cho chatbot — gọi IN-PROCESS cùng nguồn với /api/search/lowest-fare
// (getNamThanhLowestFare + cộng giá chung theo tuyến), không qua HTTP để khỏi dính giới hạn IP.
//
// Giá ở đây là GIÁ THAM KHẢO: lịch giá không biết hãng nên chỉ áp được quy tắc cộng giá chung
// (không theo hãng). Bot phải nói "khoảng từ …" và gọi tìm chuyến cho ngày khách chọn trước khi
// báo giá chốt.
//
// An toàn giá: ngày nào sau khi cộng giá vẫn bằng giá vốn (không có quy tắc chung nào khớp) thì
// bỏ; không còn ngày nào → markupApplied=false và bot không báo số nào.

import { getNamThanhLowestFare, type NamThanhLowestFareResponse } from "@/lib/namthanh";
import {
  computeAirlineAgnosticMarkup,
  loadMarkupContext,
  type MarkupContext,
} from "@/lib/pricing/searchMarkup";

export interface CheapDay {
  /** YYYY-MM-DD */
  date: string;
  /** Giá bán tham khảo thấp nhất của ngày, 1 người lớn, 1 chiều. */
  priceFrom: number;
}

export interface ChatLowestFareResult {
  from: string;
  to: string;
  markupApplied: boolean;
  /** Các ngày trong khoảng khách hỏi, xếp theo ngày. */
  days: CheapDay[];
  /** Tối đa 3 ngày rẻ nhất trong khoảng. */
  cheapest: CheapDay[];
}

export interface LowestFareQuery {
  from: string;
  to: string;
  /** YYYY-MM-DD, tính cả hai đầu. Khoảng dài hơn 31 ngày sẽ bị cắt còn 31 ngày. */
  startDate: string;
  endDate: string;
  /** Hôm nay YYYY-MM-DD giờ VN — bỏ các ngày đã qua. */
  today: string;
}

export interface LowestFareDeps {
  fetchLowestFare: (params: { origin: string; destination: string }) => Promise<NamThanhLowestFareResponse>;
  loadMarkup: () => Promise<MarkupContext>;
  markup: typeof computeAirlineAgnosticMarkup;
}

const defaultDeps: LowestFareDeps = {
  fetchLowestFare: getNamThanhLowestFare,
  loadMarkup: () => loadMarkupContext("web", "ADT"),
  markup: computeAirlineAgnosticMarkup,
};

const MAX_RANGE_DAYS = 31;
const DAY_MS = 24 * 60 * 60 * 1000;

function ymd(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export async function lowestFaresForChat(
  query: LowestFareQuery,
  deps: LowestFareDeps = defaultDeps,
): Promise<ChatLowestFareResult> {
  const from = query.from.toUpperCase();
  const to = query.to.toUpperCase();
  const start = query.startDate < query.today ? query.today : query.startDate;
  const maxEnd = addDays(start, MAX_RANGE_DAYS - 1);
  const end = query.endDate > maxEnd ? maxEnd : query.endDate;
  const empty: ChatLowestFareResult = { from, to, markupApplied: false, days: [], cheapest: [] };

  const data = await deps.fetchLowestFare({ origin: from, destination: to });
  const inRange = Object.values(data.depart ?? {})
    .flat()
    .map((day) => ({ date: ymd(day.year, day.month, day.day), net: Number(day.fareAmount) }))
    .filter((day) => day.date >= start && day.date <= end && Number.isFinite(day.net) && day.net > 0);

  let ctx: MarkupContext;
  try {
    ctx = await deps.loadMarkup();
  } catch (error) {
    console.error("[chatbot/lowestFareService] không load được quy tắc cộng giá:", error);
    return empty;
  }
  if (ctx.rules.length === 0) return empty;

  const priced = await Promise.all(
    inRange.map(async (day) => ({ ...day, sell: await deps.markup(day.net, from, to, ctx) })),
  );
  const days: CheapDay[] = priced
    .filter((day) => Number.isFinite(day.sell) && day.sell > day.net)
    .map((day) => ({ date: day.date, priceFrom: day.sell }))
    .sort((a, b) => a.date.localeCompare(b.date));

  // Nguồn có ngày trong khoảng nhưng không ngày nào cộng được giá → không báo số nào.
  if (days.length === 0 && inRange.length > 0) return empty;

  const cheapest = [...days].sort((a, b) => a.priceFrom - b.priceFrom || a.date.localeCompare(b.date)).slice(0, 3);
  return { from, to, markupApplied: true, days, cheapest };
}
