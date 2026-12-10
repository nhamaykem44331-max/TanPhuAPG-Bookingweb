// Guardrail bảo mật cho chatbot AI.
//
// Nguyên tắc: model AI và khách hàng CHỈ được thấy dữ liệu an toàn. Mọi thông tin
// nhà cung cấp cấp 1 (đại lý "Nam Thành" / hệ thống "muadi"), giá vốn (net / perPax),
// nguồn dữ liệu (sources) TUYỆT ĐỐI không được rò ra ngoài.
//
// Hai lớp chặn:
//   1. toSafeFlight/toSafePair — cắt dữ liệu ở tầng dữ liệu TRƯỚC khi đưa vào model
//      (guard chính, không phụ thuộc model có "ngoan" hay không).
//   2. filterBotOutput — quét văn bản model sinh ra trước khi gửi khách (backstop).

import type { FlightResult, RoundtripPairOption } from "@/lib/types";

/**
 * Chuyến bay đã lọc — chỉ chứa thông tin an toàn để đưa cho model và hiển thị cho khách.
 * `price` là GIÁ BÁN (đã cộng markup) cho 1 người lớn. Không có perPax/net/namthanh.
 */
export interface SafeFlight {
  airline: string;
  airlineCode: string;
  flightNumber: string;
  from: { airport: string; city: string; time: string };
  to: { airport: string; city: string; time: string };
  durationMinutes: number;
  stops: number;
  price: number;
}

/** Cặp khứ hồi đã lọc — totalPrice là tổng giá BÁN cả 2 chiều cho 1 người lớn. */
export interface SafeRoundtripPair {
  outbound: SafeFlight;
  inbound: SafeFlight;
  totalPrice: number;
  airlines: string[];
}

export function toSafeFlight(flight: FlightResult): SafeFlight {
  return {
    airline: flight.airline,
    airlineCode: flight.airlineCode,
    flightNumber: flight.flightNumber,
    from: {
      airport: flight.departure.airport,
      city: flight.departure.city,
      time: flight.departure.time,
    },
    to: {
      airport: flight.arrival.airport,
      city: flight.arrival.city,
      time: flight.arrival.time,
    },
    durationMinutes: flight.duration,
    stops: flight.stops,
    price: flight.price.amount,
  };
}

export function toSafePair(pair: RoundtripPairOption): SafeRoundtripPair {
  return {
    outbound: toSafeFlight(pair.outbound),
    inbound: toSafeFlight(pair.inbound),
    totalPrice: pair.totalAmount,
    airlines: pair.airlines,
  };
}

// ─── Backstop: quét văn bản model sinh ra ────────────────────────────────────

// Các mẫu tên nhà cung cấp cần chặn. Input-side stripping là bảo đảm chính;
// đây là lớp phòng hờ nếu tên lọt vào qua ngả khác (khách tự nhắc, v.v.).
// Lưu ý: chỉ chặn token hệ thống "muadi" liền (không dấu cách) — KHÔNG chặn
// "mua đi"/"mua di" có dấu cách vì đó là tiếng Việt thường ("hãy mua"), bot dùng hợp lệ.
const SUPPLIER_REDACT_PATTERNS: RegExp[] = [
  /nam\s*th[àáảãạăâ]nh/gi, // "Nam Thành", "Nam Thánh"...
  /nam\s*thanh/gi, // "Nam Thanh", "namthanh" (có/không dấu cách)
  /namthanh/gi,
  /\bmuadi\b/gi, // id hệ thống nhà cung cấp
  // Tên hệ thống đặt chỗ: bot không nhắc tên hệ thống nào (quyết định 13, 10/12/2026),
  // kể cả tên đã xuất hiện trên trang FAQ công khai.
  /\bamadeus(\s+gds)?\b/gi,
  /\bsabre\b/gi,
  /\bgalileo\b/gi,
  /\btravelport\b/gi,
  /\bworldspan\b/gi,
];

const SUPPLIER_REPLACEMENT = "đối tác";

/** Chuẩn hóa bỏ dấu tiếng Việt để dò khớp không phụ thuộc dấu. */
function stripDiacritics(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");
}

/** Có xuất hiện tên nhà cung cấp trong văn bản không (dò cả bản bỏ dấu). */
export function containsSupplierLeak(text: string): boolean {
  const ascii = stripDiacritics(text).toLowerCase();
  if (/nam\s*thanh/.test(ascii)) return true;
  if (/\bmuadi\b/.test(ascii)) return true;
  if (/\b(amadeus|sabre|galileo|travelport|worldspan)\b/.test(ascii)) return true;
  return SUPPLIER_REDACT_PATTERNS.some((re) => {
    re.lastIndex = 0;
    return re.test(text);
  });
}

/**
 * Lọc văn bản bot trước khi gửi khách: thay tên nhà cung cấp bằng "đối tác".
 * Trả về text đã lọc + cờ leaked để tầng gọi ghi log / cảnh báo nội bộ.
 */
export function filterBotOutput(text: string): { text: string; leaked: boolean } {
  let leaked = false;
  let out = text;
  for (const re of SUPPLIER_REDACT_PATTERNS) {
    re.lastIndex = 0;
    if (re.test(out)) {
      leaked = true;
      re.lastIndex = 0;
      out = out.replace(re, SUPPLIER_REPLACEMENT);
    }
  }
  return { text: out, leaked };
}

// ─── Lớp lọc chung cho MỌI kết quả công cụ (tầng 1b) ─────────────────────────
//
// Guard chính vẫn là các hàm toSafe* (chỉ chép trường được phép). Lớp này là chốt chặn
// thứ hai để một công cụ mới viết ẩu cũng không đưa được dữ liệu nguồn/giá vốn cho model:
//   1. Xoá mọi khoá thuộc danh sách cấm ở bất kỳ độ sâu nào.
//   2. Che tên nhà cung cấp/hệ thống trong mọi chuỗi còn lại.
// Bất kỳ lần xoá/che nào cũng bật cờ leaked để tầng gọi cảnh báo nội bộ (lỗi của công cụ).

// So khớp sau khi đưa về chữ thường, bỏ "_" và "-".
const FORBIDDEN_TOOL_KEYS = new Set([
  "namthanh",
  "namthanhrawjson",
  "net",
  "netamount",
  "netprice",
  "costamount",
  "perpax",
  "farebreakdown",
  "source",
  "sources",
  "systemname",
  "searchid",
  "flightid",
  "fareid",
  "farebasis",
  "detailurl",
  "markup",
  "markupamount",
  "markuprule",
  "markuprules",
  "rules",
]);

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[_-]/g, "");
}

function sanitizeValue(value: unknown, state: { leaked: boolean }): unknown {
  if (typeof value === "string") {
    const { text, leaked } = filterBotOutput(value);
    if (leaked) state.leaked = true;
    return text;
  }
  if (Array.isArray(value)) return value.map((item) => sanitizeValue(item, state));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_TOOL_KEYS.has(normalizeKey(key))) {
        state.leaked = true;
        continue;
      }
      out[key] = sanitizeValue(inner, state);
    }
    return out;
  }
  return value;
}

/**
 * Lọc chuỗi kết quả công cụ trước khi đưa cho model. Chuỗi là JSON → lọc theo khoá + giá trị;
 * không phải JSON → lọc như văn bản. `leaked=true` nghĩa là công cụ đã trả thứ không được phép.
 */
export function sanitizeToolResult(raw: string): { text: string; leaked: boolean } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return filterBotOutput(raw);
  }
  const state = { leaked: false };
  const clean = sanitizeValue(parsed, state);
  return { text: JSON.stringify(clean), leaked: state.leaked };
}
