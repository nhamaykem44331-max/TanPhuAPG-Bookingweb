// Giới hạn chống lạm dụng cho chatbot — ĐẾM CHUNG (Upstash Redis, không có thì bảng
// RateLimitHit), không đếm trong bộ nhớ từng máy chủ Vercel.
//
// Hai loại bộ đếm (thiết kế mục 4.3, chốt 10/12/2026):
//   - Tin nhắn: mỗi khách 40 tin/ngày, mỗi IP 120 tin/ngày; chống dồn dập 30 tin/10 phút
//     mỗi hội thoại và 60 tin/10 phút mỗi IP.
//   - Lượt tra vé (tìm chuyến + lịch giá rẻ): mỗi khách 15 lượt/ngày, mỗi IP 40 lượt/ngày —
//     chặn đối thủ dùng bot dò giá hàng loạt.
// "Ngày" tính theo giờ Việt Nam. Bộ đếm là cửa sổ cố định (khoá có kèm ngày / khối 10 phút).
//
// Kho đếm lỗi (Redis/DB chập chờn) → cho qua và ghi log: không để lỗi hạ tầng chặn khách thật;
// trần chi phí tháng vẫn là chốt chặn tiền cuối cùng.

import { Redis } from "@upstash/redis";

import { prisma } from "@/lib/db";

export const CHAT_LIMITS = {
  conversationPer10Min: 30,
  ipPer10Min: 60,
  customerMessagesPerDay: 40,
  ipMessagesPerDay: 120,
  customerLookupsPerDay: 15,
  ipLookupsPerDay: 40,
  // Ô "để lại SĐT" khi bot tắt: mỗi lần gửi là một tin Zalo cho nhân viên → chặn gửi lặp.
  customerLeadsPerDay: 3,
  ipLeadsPerDay: 6,
} as const;

const TEN_MINUTES_SECONDS = 10 * 60;
// Bộ đếm theo ngày sống dư 1 ngày rồi tự hết hạn.
const DAY_TTL_SECONDS = 2 * 24 * 60 * 60;
/** Mọi khoá của chatbot mang tiền tố này — lib/ratelimit.ts dựa vào đó để không dọn nhầm. */
export const CHAT_BUCKET_PREFIX = "chat:";

/** Kho đếm: tăng bộ đếm của `key` lên 1 và trả giá trị SAU khi tăng. */
export interface CounterStore {
  increment(key: string, ttlSeconds: number): Promise<number>;
}

export interface LimitSubject {
  channel: string;
  /** Định danh khách theo kênh (mã khung chat web, Zalo threadId...). */
  externalId: string;
  /** Chỉ cổng web có IP thật của khách; kênh qua n8n thì bỏ trống. */
  ip?: string;
}

export type LimitVerdict = { ok: true } | { ok: false; scope: "burst" | "daily" };

function vnDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function tenMinuteBlock(now: Date): number {
  return Math.floor(now.getTime() / (TEN_MINUTES_SECONDS * 1000));
}

// ─── Kho đếm thật ────────────────────────────────────────────────────────────

const redis =
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
    ? new Redis({
        url: process.env.UPSTASH_REDIS_REST_URL,
        token: process.env.UPSTASH_REDIS_REST_TOKEN,
      })
    : null;

const upstashStore: CounterStore = {
  async increment(key, ttlSeconds) {
    const count = await redis!.incr(key);
    if (count === 1) await redis!.expire(key, ttlSeconds);
    return count;
  },
};

const dbStore: CounterStore = {
  async increment(key, ttlSeconds) {
    await prisma.rateLimitHit.create({ data: { bucketKey: key } });
    // Thỉnh thoảng dọn dòng chat đã quá hạn để bảng không phình (không cần chạy mỗi lần).
    if (Math.random() < 0.02) {
      await prisma.rateLimitHit.deleteMany({
        where: {
          bucketKey: { startsWith: CHAT_BUCKET_PREFIX },
          hitAt: { lt: new Date(Date.now() - DAY_TTL_SECONDS * 1000) },
        },
      });
    }
    // Khoá đã kèm ngày / khối 10 phút nên đếm theo khoá là đủ; ttlSeconds chỉ Redis cần.
    void ttlSeconds;
    return prisma.rateLimitHit.count({ where: { bucketKey: key } });
  },
};

export function defaultCounterStore(): CounterStore {
  return redis ? upstashStore : dbStore;
}

// ─── Kiểm giới hạn ───────────────────────────────────────────────────────────

interface Rule {
  key: string;
  ttlSeconds: number;
  limit: number;
  scope: "burst" | "daily";
}

async function evaluate(rules: Rule[], store: CounterStore): Promise<LimitVerdict> {
  let counts: number[];
  try {
    counts = await Promise.all(rules.map((rule) => store.increment(rule.key, rule.ttlSeconds)));
  } catch (error) {
    console.error("[chatbot/rateLimit] kho đếm lỗi, tạm cho qua:", error);
    return { ok: true };
  }
  // Ưu tiên báo "daily" (khách cần biết hôm nay đã hết lượt) hơn "burst" (chờ chút là được).
  const exceeded = rules.filter((rule, i) => counts[i] > rule.limit);
  if (exceeded.length === 0) return { ok: true };
  return { ok: false, scope: exceeded.some((rule) => rule.scope === "daily") ? "daily" : "burst" };
}

/** Gọi MỘT lần cho mỗi tin khách gửi, trước khi gọi model. */
export async function checkMessageLimit(
  subject: LimitSubject,
  now: Date = new Date(),
  store: CounterStore = defaultCounterStore(),
): Promise<LimitVerdict> {
  const who = `${subject.channel}:${subject.externalId}`;
  const day = vnDate(now);
  const block = tenMinuteBlock(now);
  const rules: Rule[] = [
    {
      key: `${CHAT_BUCKET_PREFIX}conv10:${who}:${block}`,
      ttlSeconds: TEN_MINUTES_SECONDS * 2,
      limit: CHAT_LIMITS.conversationPer10Min,
      scope: "burst",
    },
    {
      key: `${CHAT_BUCKET_PREFIX}msgday:${who}:${day}`,
      ttlSeconds: DAY_TTL_SECONDS,
      limit: CHAT_LIMITS.customerMessagesPerDay,
      scope: "daily",
    },
  ];
  if (subject.ip) {
    rules.push(
      {
        key: `${CHAT_BUCKET_PREFIX}ip10:${subject.ip}:${block}`,
        ttlSeconds: TEN_MINUTES_SECONDS * 2,
        limit: CHAT_LIMITS.ipPer10Min,
        scope: "burst",
      },
      {
        key: `${CHAT_BUCKET_PREFIX}ipmsgday:${subject.ip}:${day}`,
        ttlSeconds: DAY_TTL_SECONDS,
        limit: CHAT_LIMITS.ipMessagesPerDay,
        scope: "daily",
      },
    );
  }
  return evaluate(rules, store);
}

/** Gọi MỘT lần cho mỗi lượt tra vé (tìm chuyến, lịch giá rẻ), trước khi gọi nguồn giá. */
export async function checkLookupLimit(
  subject: LimitSubject,
  now: Date = new Date(),
  store: CounterStore = defaultCounterStore(),
): Promise<LimitVerdict> {
  const who = `${subject.channel}:${subject.externalId}`;
  const day = vnDate(now);
  const rules: Rule[] = [
    {
      key: `${CHAT_BUCKET_PREFIX}lookupday:${who}:${day}`,
      ttlSeconds: DAY_TTL_SECONDS,
      limit: CHAT_LIMITS.customerLookupsPerDay,
      scope: "daily",
    },
  ];
  if (subject.ip) {
    rules.push({
      key: `${CHAT_BUCKET_PREFIX}iplookupday:${subject.ip}:${day}`,
      ttlSeconds: DAY_TTL_SECONDS,
      limit: CHAT_LIMITS.ipLookupsPerDay,
      scope: "daily",
    });
  }
  return evaluate(rules, store);
}

/** Gọi MỘT lần cho mỗi lần khách gửi ô "để lại số điện thoại" (không qua AI). */
export async function checkLeadLimit(
  subject: LimitSubject,
  now: Date = new Date(),
  store: CounterStore = defaultCounterStore(),
): Promise<LimitVerdict> {
  const who = `${subject.channel}:${subject.externalId}`;
  const day = vnDate(now);
  const rules: Rule[] = [
    {
      key: `${CHAT_BUCKET_PREFIX}leadday:${who}:${day}`,
      ttlSeconds: DAY_TTL_SECONDS,
      limit: CHAT_LIMITS.customerLeadsPerDay,
      scope: "daily",
    },
  ];
  if (subject.ip) {
    rules.push({
      key: `${CHAT_BUCKET_PREFIX}ipleadday:${subject.ip}:${day}`,
      ttlSeconds: DAY_TTL_SECONDS,
      limit: CHAT_LIMITS.ipLeadsPerDay,
      scope: "daily",
    });
  }
  return evaluate(rules, store);
}
