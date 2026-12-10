// Service tìm chuyến bay cho chatbot — gọi IN-PROCESS (không qua HTTP /api/search).
//
// Vì sao in-process: /api/search giới hạn 120 req/giờ THEO IP. Bot chạy server-side
// gọi qua HTTP thì mọi khách chung 1 IP → khách này làm khách kia bị 429. Gọi thẳng
// hàm searchNamThanhFlights + markup engine tránh hoàn toàn bẫy đó; giới hạn riêng của bot
// đếm theo khách (lib/chatbot/rateLimit.ts).
//
// An toàn giá (quy tắc cứng):
//   - Không load được rule cộng giá → markupApplied=false, bot KHÔNG báo giá.
//   - Chuyến nào sau khi cộng giá mà giá vẫn bằng giá vốn (không rule nào khớp) → loại khỏi
//     kết quả đưa model. Model không bao giờ thấy một con số là giá vốn.
//   - Giá từng hạng vé (fareOptions) trong kết quả tìm là GIÁ VỐN — applyMarkupToFlights chỉ
//     cộng vào hạng đang chọn. Ở đây cộng giá riêng cho từng hạng trước khi đưa model; hạng nào
//     không cộng được thì chỉ đưa tên + hành lý, không đưa giá.

import { searchNamThanhFlights } from "@/lib/namthanh";
import { getCachedVndUsdRate } from "@/lib/exchange";
import {
  loadMarkupContext,
  applyMarkupToFlight,
  applyMarkupToPair,
  type MarkupContext,
} from "@/lib/pricing/searchMarkup";
import type { FlightResult, RoundtripPairOption, SearchPayload, SearchResponse } from "@/lib/types";
import { toSafeFlight, type SafeFlight } from "./guardrail";

// ─── Bộ lọc theo ý khách ─────────────────────────────────────────────────────

export const DAY_PERIODS = ["sang", "trua", "chieu", "toi", "dem"] as const;
export type DayPeriod = (typeof DAY_PERIODS)[number];

export interface ChatSearchFilters {
  /** Buổi cất cánh chiều đi. */
  departPeriod?: DayPeriod;
  /** Buổi cất cánh chiều về (chỉ khứ hồi). */
  returnPeriod?: DayPeriod;
  directOnly?: boolean;
  /** Mã hãng IATA 2 ký tự, vd ["VN", "VJ"]. */
  airlines?: string[];
}

/** Giờ cất cánh "HH:mm" lấy từ chuỗi thời gian của chuyến (ISO hoặc "HH:mm"). */
export function departureClock(time: string): string | null {
  const match = String(time || "").match(/T(\d{2}):(\d{2})|(?:^|\s)(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const hour = (match[1] ?? match[3] ?? "").padStart(2, "0");
  const minute = match[2] ?? match[4] ?? "";
  return `${hour}:${minute}`;
}

/** sáng 05:00–10:59 · trưa 11:00–13:59 · chiều 14:00–17:59 · tối 18:00–21:59 · đêm 22:00–04:59. */
export function periodOf(time: string): DayPeriod | null {
  const clock = departureClock(time);
  if (!clock) return null;
  const hour = Number(clock.slice(0, 2));
  if (hour >= 5 && hour < 11) return "sang";
  if (hour >= 11 && hour < 14) return "trua";
  if (hour >= 14 && hour < 18) return "chieu";
  if (hour >= 18 && hour < 22) return "toi";
  return "dem";
}

function matchesLeg(flight: FlightResult, period: DayPeriod | undefined, filters: ChatSearchFilters): boolean {
  if (period && periodOf(flight.departure?.time) !== period) return false;
  if (filters.directOnly && flight.stops > 0) return false;
  if (filters.airlines?.length) {
    const wanted = filters.airlines.map((code) => code.toUpperCase());
    if (!wanted.includes(String(flight.airlineCode || "").toUpperCase())) return false;
  }
  return true;
}

export function matchesFlight(flight: FlightResult, filters: ChatSearchFilters): boolean {
  return matchesLeg(flight, filters.departPeriod, filters);
}

export function matchesPair(pair: RoundtripPairOption, filters: ChatSearchFilters): boolean {
  return (
    matchesLeg(pair.outbound, filters.departPeriod, filters) &&
    matchesLeg(pair.inbound, filters.returnPeriod, filters)
  );
}

// ─── Dữ liệu an toàn đưa model ───────────────────────────────────────────────

/** Một hạng vé của chuyến: tên hạng + hành lý THẬT từ kết quả tra + giá bán (nếu cộng giá được). */
export interface SafeFare {
  name: string | null;
  carryOn: string | null;
  checked: string | null;
  /** GIÁ BÁN 1 người lớn. null = không tính được giá bán cho hạng này → không báo giá hạng này. */
  pricePerAdult: number | null;
  seatsLeft: number | null;
}

export interface ChatFlight extends SafeFlight {
  /** Mã tham chiếu trong lượt này (vd "C1") — dùng khi gọi tính tổng cả nhà. */
  ref: string;
  /** Hạng vé ứng với `price`. */
  fare: SafeFare;
  /** Các hạng vé khác của cùng chuyến (tối đa 3). */
  otherFares: SafeFare[];
}

export interface ChatPair {
  ref: string;
  outbound: SafeFlight & { fare: SafeFare };
  inbound: SafeFlight & { fare: SafeFare };
  /** Tổng GIÁ BÁN 2 chiều cho 1 người lớn. */
  totalPrice: number;
}

export interface ChatSearchResult {
  tripType: "oneway" | "roundtrip";
  /** false → chưa áp được quy tắc cộng giá. Bot KHÔNG báo giá khi false. */
  markupApplied: boolean;
  /** Thời điểm tra giá, giờ Việt Nam, vd "10:05 ngày 10/12/2026". */
  quotedAt: string;
  oneway: ChatFlight[];
  pairs: ChatPair[];
  /** Tổng số chuyến/cặp nguồn trả về, và số còn lại sau bộ lọc của khách. */
  totalFound: number;
  matched: number;
}

/** Chuyến gốc ứng với từng `ref` — CHỈ giữ ở máy chủ trong lượt chat, không đưa model. */
export type RawSelection = { outbound: FlightResult; inbound?: FlightResult };

export interface ChatSearchOutcome {
  result: ChatSearchResult;
  raw: Map<string, RawSelection>;
}

export interface ChatSearchDeps {
  search: (payload: SearchPayload) => Promise<SearchResponse>;
  loadMarkup: () => Promise<MarkupContext>;
  markFlight: typeof applyMarkupToFlight;
  markPair: typeof applyMarkupToPair;
  exchangeRate: () => number | null | undefined;
  now: () => Date;
}

const defaultDeps: ChatSearchDeps = {
  search: searchNamThanhFlights,
  loadMarkup: () => loadMarkupContext("web", "ADT"),
  markFlight: applyMarkupToFlight,
  markPair: applyMarkupToPair,
  exchangeRate: getCachedVndUsdRate,
  now: () => new Date(),
};

const DEFAULT_LIMIT = 6;
const MAX_OTHER_FARES = 3;

function clean(value: unknown): string | null {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text || null;
}

function netOf(flight: FlightResult): number {
  return Number(flight.fareBreakdown?.totalAmount ?? flight.price?.amount ?? 0);
}

function formatQuotedAt(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour12: false,
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("hour")}:${get("minute")} ngày ${get("day")}/${get("month")}/${get("year")}`;
}

type FareOption = NonNullable<FlightResult["fareOptions"]>[number];

function fareName(fare: { fareFamily?: string; cabinClass?: string; class?: string }): string | null {
  return clean(fare.fareFamily) ?? clean(fare.cabinClass) ?? clean(fare.class);
}

function optionNet(option: FareOption): number {
  return Number(option.fareBreakdown?.totalAmount ?? option.totalAmount ?? 0);
}

/** Hạng vé đang gắn với giá chính của chuyến (cùng fareId, hoặc cùng giá vốn). */
function selectedOption(raw: FlightResult): FareOption | undefined {
  const fareId = clean(raw.fareId ?? raw.namthanh?.fareId);
  const net = netOf(raw);
  return (raw.fareOptions ?? []).find((option) => {
    if (fareId && option.id === fareId) return true;
    const total = optionNet(option);
    return total > 0 && Math.abs(total - net) < 1;
  });
}

function selectedFare(raw: FlightResult, sellPrice: number): SafeFare {
  const option = selectedOption(raw);
  const seats = Number(option?.seatAvailable ?? raw.namthanh?.seatAvailable ?? 0);
  return {
    name: fareName(option ?? {}) ?? fareName(raw.namthanh ?? {}),
    carryOn: clean(option?.carryOnText) ?? clean(raw.namthanh?.carryOnText),
    checked: clean(option?.checkedBaggageText) ?? clean(raw.namthanh?.checkedBaggageText),
    pricePerAdult: sellPrice,
    seatsLeft: Number.isFinite(seats) && seats > 0 ? seats : null,
  };
}

/** Cộng giá cho MỘT hạng vé khác của chuyến bằng chính bộ cộng giá của trang tìm vé. */
async function otherFare(
  raw: FlightResult,
  option: FareOption,
  ctx: MarkupContext,
  tripType: "ONEWAY" | "ROUNDTRIP",
  deps: ChatSearchDeps,
): Promise<SafeFare> {
  const net = optionNet(option);
  let pricePerAdult: number | null = null;
  if (Number.isFinite(net) && net > 0) {
    // Dựng "chuyến" mang giá vốn + hạng của option này rồi cho qua cùng hàm cộng giá.
    const variant: FlightResult = {
      ...raw,
      price: { ...raw.price, amount: net },
      fareBreakdown: { baseAmount: net, taxesFees: 0, totalAmount: net, currency: "VND" },
      fareOptions: undefined,
      namthanh: { ...raw.namthanh, class: option.class, cabinClass: option.cabinClass },
    };
    const marked = await deps.markFlight(variant, ctx, tripType, deps.exchangeRate());
    const sell = Number(marked.price?.amount ?? 0);
    // Giá sau cộng phải LỚN HƠN giá vốn mới được coi là giá bán.
    if (Number.isFinite(sell) && sell > net) pricePerAdult = sell;
  }
  const seats = Number(option.seatAvailable ?? 0);
  return {
    name: fareName(option),
    carryOn: clean(option.carryOnText),
    checked: clean(option.checkedBaggageText),
    pricePerAdult,
    seatsLeft: Number.isFinite(seats) && seats > 0 ? seats : null,
  };
}

async function toChatFlight(
  ref: string,
  raw: FlightResult,
  marked: FlightResult,
  ctx: MarkupContext,
  deps: ChatSearchDeps,
): Promise<ChatFlight> {
  const chosen = selectedOption(raw);
  const others = (raw.fareOptions ?? [])
    .filter((option) => option !== chosen && optionNet(option) > 0)
    .sort((a, b) => optionNet(a) - optionNet(b))
    .slice(0, MAX_OTHER_FARES);
  return {
    ...toSafeFlight(marked),
    ref,
    fare: selectedFare(raw, marked.price.amount),
    otherFares: await Promise.all(others.map((option) => otherFare(raw, option, ctx, "ONEWAY", deps))),
  };
}

/**
 * Tìm chuyến cho bot: tìm giá vốn → lọc theo ý khách → cộng giá → loại chuyến không cộng được
 * → xếp theo giá bán → cắt top N → chỉ chép trường an toàn.
 * KHÔNG bao giờ đưa FlightResult thô (chứa namthanh/perPax/sources) vào `result`.
 */
export async function searchFlightsForChat(
  payload: SearchPayload,
  filters: ChatSearchFilters = {},
  limit = DEFAULT_LIMIT,
  deps: ChatSearchDeps = defaultDeps,
): Promise<ChatSearchOutcome> {
  const response = await deps.search(payload);
  const tripType: "oneway" | "roundtrip" = payload.tripType === "roundtrip" ? "roundtrip" : "oneway";
  const quotedAt = formatQuotedAt(deps.now());
  const raw = new Map<string, RawSelection>();

  const allFlights = response.results ?? [];
  const allPairs = response.pairOptions ?? [];
  const candidateFlights = tripType === "oneway" ? allFlights.filter((f) => matchesFlight(f, filters)) : [];
  const candidatePairs = tripType === "roundtrip" ? allPairs.filter((p) => matchesPair(p, filters)) : [];

  const base: ChatSearchResult = {
    tripType,
    markupApplied: false,
    quotedAt,
    oneway: [],
    pairs: [],
    totalFound: tripType === "oneway" ? allFlights.length : allPairs.length,
    matched: tripType === "oneway" ? candidateFlights.length : candidatePairs.length,
  };

  let ctx: MarkupContext;
  try {
    ctx = await deps.loadMarkup();
  } catch (error) {
    console.error("[chatbot/searchService] không load được quy tắc cộng giá:", error);
    return { result: base, raw };
  }
  // ctx.rules rỗng = DB lỗi (fail-open) hoặc chưa cấu hình rule nào → coi như CHƯA áp markup.
  if (ctx.rules.length === 0) return { result: base, raw };

  const rate = deps.exchangeRate();

  try {
    if (tripType === "oneway") {
      const marked = await Promise.all(
        candidateFlights.map(async (flight) => ({
          raw: flight,
          marked: await deps.markFlight(flight, ctx, "ONEWAY", rate),
        })),
      );
      const sellable = marked
        .filter(({ raw: flight, marked: m }) => m.price.amount > netOf(flight))
        .sort((a, b) => a.marked.price.amount - b.marked.price.amount)
        .slice(0, limit);
      base.oneway = await Promise.all(
        sellable.map(async ({ raw: flight, marked: m }, index) => {
          const ref = `C${index + 1}`;
          raw.set(ref, { outbound: flight });
          return toChatFlight(ref, flight, m, ctx, deps);
        }),
      );
    } else {
      const marked = await Promise.all(
        candidatePairs.map(async (pair) => ({ raw: pair, marked: await deps.markPair(pair, ctx, rate) })),
      );
      const sellable = marked
        .filter(
          ({ raw: pair, marked: m }) =>
            m.outbound.price.amount > netOf(pair.outbound) && m.inbound.price.amount > netOf(pair.inbound),
        )
        .sort((a, b) => a.marked.totalAmount - b.marked.totalAmount)
        .slice(0, limit);
      base.pairs = sellable.map(({ raw: pair, marked: m }, index) => {
        const ref = `K${index + 1}`;
        raw.set(ref, { outbound: pair.outbound, inbound: pair.inbound });
        return {
          ref,
          outbound: { ...toSafeFlight(m.outbound), fare: selectedFare(pair.outbound, m.outbound.price.amount) },
          inbound: { ...toSafeFlight(m.inbound), fare: selectedFare(pair.inbound, m.inbound.price.amount) },
          totalPrice: m.totalAmount,
        };
      });
    }
  } catch (error) {
    console.error("[chatbot/searchService] cộng giá thất bại:", error);
    return { result: { ...base, oneway: [], pairs: [] }, raw: new Map() };
  }

  // Có chuyến khớp bộ lọc nhưng KHÔNG chuyến nào cộng được giá → coi như chưa áp markup.
  const produced = base.oneway.length + base.pairs.length;
  base.markupApplied = produced > 0 || base.matched === 0;
  return { result: base, raw };
}
