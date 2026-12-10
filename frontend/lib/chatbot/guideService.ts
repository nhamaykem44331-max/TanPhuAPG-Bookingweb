// Kiến thức chung cho chatbot — đọc THẲNG các trang đã công bố trên web (một nguồn duy nhất).
//
// Bot không có FAQ viết cứng: khi khách hỏi VAT, quy trình đặt, hành lý chung, các cơ sở...
// công cụ tra_huong_dan lấy chữ trong <article class="doc"> của đúng trang đó. Sửa bài trên
// web là bot đổi theo (lưu tạm 1 giờ). Trang không đọc được → trả lỗi, bot chuyển nhân viên,
// KHÔNG trả lời theo trí nhớ của model.
//
// Câu nào chứa tên hệ thống/nhà cung cấp (vd "Amadeus GDS" trên trang FAQ) bị bỏ trước khi
// đưa model: bot không nhắc tên hệ thống nào.

import { containsSupplierLeak } from "./guardrail";

export const GUIDE_TOPICS = {
  "dat-ve-thanh-toan": "/huong-dan-dat-ve",
  "hoa-don-vat": "/xuat-hoa-don-vat",
  "cau-hoi-thuong-gap": "/cau-hoi-thuong-gap",
  "hanh-ly": "/cam-nang/hanh-ly-ky-gui-xach-tay-2026",
  "hoan-doi-huy": "/hoan-doi-huy-ve",
  "san-ve-gia-re": "/cam-nang/san-ve-may-bay-gia-re-cong-tac",
  "thuyen-vien": "/cam-nang/ve-may-bay-thuyen-vien",
} as const;

export type GuideTopic = keyof typeof GUIDE_TOPICS;

export function isGuideTopic(value: string): value is GuideTopic {
  return Object.prototype.hasOwnProperty.call(GUIDE_TOPICS, value);
}

export type GuideResult =
  | { found: true; topic: GuideTopic; url: string; content: string }
  | { found: false; topic: string; url: string | null; error: "UNKNOWN_TOPIC" | "PAGE_UNAVAILABLE" };

export interface GuideDeps {
  fetchHtml: (url: string) => Promise<string>;
  now: () => number;
}

const CACHE_TTL_MS = 60 * 60 * 1000;
const MAX_CONTENT_CHARS = 6000;
const FETCH_TIMEOUT_MS = 8000;

const cache = new Map<string, { content: string; expiresAt: number }>();

async function defaultFetchHtml(url: string): Promise<string> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { accept: "text/html" },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

const defaultDeps: GuideDeps = { fetchHtml: defaultFetchHtml, now: () => Date.now() };

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#x27;": "'",
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
};

/** Lấy chữ thuần của <article class="doc"> trong HTML trang; null nếu không thấy. */
export function extractArticleText(html: string): string | null {
  const match = html.match(/<article[^>]*class="[^"]*\bdoc\b[^"]*"[^>]*>([\s\S]*?)<\/article>/i);
  if (!match) return null;
  const text = match[1]
    .replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, " ")
    // Hết một khối (đoạn, tiêu đề, mục danh sách, câu hỏi FAQ) → xuống dòng.
    .replace(/<\/(p|h[1-6]|li|summary|details|div|tr)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#x27|#39);/g, (entity) => ENTITIES[entity] ?? entity)
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  return text || null;
}

/** Bỏ từng CÂU có nhắc tên hệ thống/nhà cung cấp (giữ phần còn lại của đoạn). */
export function dropSourceSentences(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      line
        .split(/(?<=[.!?…])\s+/)
        .filter((sentence) => !containsSupplierLeak(sentence))
        .join(" "),
    )
    .filter(Boolean)
    .join("\n");
}

export async function readGuide(
  topic: string,
  siteUrl: string,
  deps: GuideDeps = defaultDeps,
): Promise<GuideResult> {
  if (!isGuideTopic(topic)) return { found: false, topic, url: null, error: "UNKNOWN_TOPIC" };
  const url = `${siteUrl}${GUIDE_TOPICS[topic]}`;

  const cached = cache.get(url);
  if (cached && cached.expiresAt > deps.now()) {
    return { found: true, topic, url, content: cached.content };
  }

  let content: string | null;
  try {
    content = extractArticleText(await deps.fetchHtml(url));
  } catch (error) {
    console.error(`[chatbot/guideService] không đọc được ${url}:`, error);
    return { found: false, topic, url, error: "PAGE_UNAVAILABLE" };
  }
  if (!content) return { found: false, topic, url, error: "PAGE_UNAVAILABLE" };

  const clean = dropSourceSentences(content).slice(0, MAX_CONTENT_CHARS);
  cache.set(url, { content: clean, expiresAt: deps.now() + CACHE_TTL_MS });
  return { found: true, topic, url, content: clean };
}

/** Chỉ dùng trong test. */
export function clearGuideCache(): void {
  cache.clear();
}
