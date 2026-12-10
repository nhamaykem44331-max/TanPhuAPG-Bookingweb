// Test cho các service nhỏ đứng sau công cụ: lịch giá rẻ, đọc trang hướng dẫn, tổng cả nhà,
// và các hàm kiểm đầu vào của tools.ts. Tất cả dùng nguồn giả — không gọi mạng, không cần DB.

import assert from "node:assert/strict";
import { test, beforeEach } from "node:test";
import prismaClient from "@prisma/client";

import type { MarkupContext } from "@/lib/pricing/searchMarkup";
import type { QuoteServiceResult } from "@/lib/pricing/quoteService";
import type { FlightResult } from "@/lib/types";
import { containsSupplierLeak } from "./guardrail";
import { lowestFaresForChat, type LowestFareDeps } from "./lowestFareService";
import { clearGuideCache, dropSourceSentences, extractArticleText, readGuide } from "./guideService";
import { quoteTotalForChat } from "./quoteTotalService";
import { isRealDate } from "./tools";
import { createHandoff, normalizeVnPhone } from "./handoff";

const { Prisma } = prismaClient;
const CTX: MarkupContext = { rules: [{} as never], airports: null, channel: "web", paxType: "ADT" };

// ─── Lịch giá rẻ ─────────────────────────────────────────────────────────────

function lowestDeps(days: { d: number; net: number }[], opts: { rules?: number; markup?: number } = {}): LowestFareDeps {
  return {
    fetchLowestFare: async () => ({
      route: { origin: "HAN", destination: "PQC" },
      depart: { "2026-12": days.map(({ d, net }) => ({ day: d, month: 12, year: 2026, fareAmount: net })) },
      return: {},
      currency: "VND",
      cachedAt: "",
      ttlSeconds: 0,
    }),
    loadMarkup: async () => ({ ...CTX, rules: Array(opts.rules ?? 1).fill({}) as never }),
    markup: async (net) => net + (opts.markup ?? 50_000),
  };
}

const QUERY = { from: "han", to: "pqc", startDate: "2026-12-14", endDate: "2026-12-20", today: "2026-12-10" };

test("ngày rẻ nhất: chỉ lấy ngày trong khoảng, giá ĐÃ cộng, top 3 rẻ nhất", async () => {
  const days = [
    { d: 12, net: 500_000 }, // ngoài khoảng
    { d: 14, net: 1_400_000 },
    { d: 15, net: 900_000 },
    { d: 16, net: 1_100_000 },
    { d: 17, net: 950_000 },
    { d: 25, net: 400_000 }, // ngoài khoảng
  ];
  const result = await lowestFaresForChat(QUERY, lowestDeps(days));

  assert.equal(result.markupApplied, true);
  assert.equal(result.from, "HAN");
  assert.deepEqual(result.days.map((d) => d.date), ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"]);
  assert.deepEqual(result.cheapest, [
    { date: "2026-12-15", priceFrom: 950_000 },
    { date: "2026-12-17", priceFrom: 1_000_000 },
    { date: "2026-12-16", priceFrom: 1_150_000 },
  ]);
});

test("ngày rẻ nhất: bỏ ngày đã qua và cắt khoảng tối đa 31 ngày", async () => {
  const days = Array.from({ length: 31 }, (_, i) => ({ d: i + 1, net: 1_000_000 }));
  const result = await lowestFaresForChat(
    { ...QUERY, startDate: "2026-12-01", endDate: "2027-03-01", today: "2026-12-10" },
    lowestDeps(days),
  );
  assert.equal(result.days[0].date, "2026-12-10");
  assert.equal(result.days.at(-1)?.date, "2026-12-31");
});

test("ngày rẻ nhất: không có quy tắc cộng giá, hoặc cộng xong vẫn bằng giá vốn → không báo số nào", async () => {
  const days = [{ d: 15, net: 900_000 }];
  const noRules = await lowestFaresForChat(QUERY, lowestDeps(days, { rules: 0 }));
  assert.deepEqual([noRules.markupApplied, noRules.days.length], [false, 0]);

  const noMatch = await lowestFaresForChat(QUERY, lowestDeps(days, { markup: 0 }));
  assert.deepEqual([noMatch.markupApplied, noMatch.days.length], [false, 0]);
  assert.ok(!JSON.stringify(noMatch).includes("900000"));
});

// ─── Đọc trang hướng dẫn ─────────────────────────────────────────────────────

const PAGE = `<html><body><nav>Menu</nav>
<article class="doc"><h1>Câu hỏi thường gặp</h1>
<p class="doc-lead">Tổng hợp thắc mắc về Tân Phú APG — đại lý cấp 1 Amadeus GDS. Gọi hotline 0918.752.686 nếu cần.</p>
<div class="doc-faq"><details><summary>Có xuất hóa đơn VAT không?</summary><p>Có. Xuất hóa đơn VAT cho cá nhân &amp; doanh nghiệp.</p></details></div>
<script type="application/ld+json">{"x":"Amadeus"}</script>
<a class="btn" href="/dat-ve"><svg><use href="#i"/></svg> Tìm chuyến bay</a>
</article><footer>Chân trang</footer></body></html>`;

beforeEach(() => clearGuideCache());

test("extractArticleText: chỉ lấy chữ trong article.doc, bỏ script/svg, giải mã ký tự", () => {
  const text = extractArticleText(PAGE)!;
  assert.ok(text.startsWith("Câu hỏi thường gặp\n"));
  assert.ok(text.includes("cá nhân & doanh nghiệp"));
  assert.ok(!text.includes("Menu") && !text.includes("Chân trang") && !text.includes("ld+json"));
  assert.equal(extractArticleText("<html><body>không có article</body></html>"), null);
});

test("dropSourceSentences: bỏ đúng CÂU nhắc tên hệ thống, giữ câu còn lại", () => {
  const out = dropSourceSentences("Đại lý cấp 1 truy cập trực tiếp Amadeus GDS. Gọi hotline 0918.752.686 nếu cần.");
  assert.equal(out, "Gọi hotline 0918.752.686 nếu cần.");
});

test("readGuide: trả nội dung + link, không còn tên hệ thống; lần sau lấy từ bộ nhớ tạm", async () => {
  let fetches = 0;
  const deps = { fetchHtml: async () => (fetches++, PAGE), now: () => 1_000 };

  const first = await readGuide("cau-hoi-thuong-gap", "https://tanphuapg.com", deps);
  assert.equal(first.found, true);
  if (!first.found) return;
  assert.equal(first.url, "https://tanphuapg.com/cau-hoi-thuong-gap");
  assert.ok(first.content.includes("Xuất hóa đơn VAT"));
  assert.ok(!containsSupplierLeak(first.content), "không được còn 'Amadeus'");

  await readGuide("cau-hoi-thuong-gap", "https://tanphuapg.com", deps);
  assert.equal(fetches, 1, "trong 1 giờ không đọc lại trang");

  await readGuide("cau-hoi-thuong-gap", "https://tanphuapg.com", { ...deps, now: () => 1_000 + 61 * 60_000 });
  assert.equal(fetches, 2, "quá 1 giờ thì đọc lại để theo kịp bài mới sửa");
});

test("readGuide: chủ đề lạ hoặc trang lỗi → found=false (bot không trả lời theo trí nhớ)", async () => {
  const ok = { fetchHtml: async () => PAGE, now: () => 0 };
  assert.deepEqual(await readGuide("visa-han-quoc", "https://x.test", ok), {
    found: false, topic: "visa-han-quoc", url: null, error: "UNKNOWN_TOPIC",
  });
  const broken = { fetchHtml: async () => { throw new Error("HTTP 500"); }, now: () => 0 };
  const res = await readGuide("hoa-don-vat", "https://x.test", broken);
  assert.deepEqual([res.found, res.found ? null : res.error], [false, "PAGE_UNAVAILABLE"]);
});

// ─── Tổng tiền cả nhà ────────────────────────────────────────────────────────

const RAW = { outbound: { id: "F1", airlineCode: "VN" } as FlightResult };

function quoteResult(net: number, sell: number): QuoteServiceResult {
  const d = (n: number) => new Prisma.Decimal(n);
  return {
    currency: "VND",
    expiresAt: null,
    legs: [{ legKey: "outbound", route: "HAN-DAD", sellPrice: d(sell), netPrice: d(net) }] as never,
    totalNetPrice: d(net),
    totalMarkupAmount: d(sell - net),
    totalServiceFeeAmount: d(0),
    totalSellPrice: d(sell),
  };
}

test("tổng cả nhà: gọi báo giá với đúng số khách từng loại, chỉ trả TỔNG GIÁ BÁN", async () => {
  let seen: { tripType: string; types: string[] } | null = null;
  const res = await quoteTotalForChat(RAW, { adults: 2, children: 1, infants: 1 }, {
    quote: async (input) => {
      seen = { tripType: input.tripType, types: input.passengers.map((p) => p.type) };
      return quoteResult(5_000_000, 5_450_000);
    },
  });

  assert.deepEqual(seen, { tripType: "ONEWAY", types: ["ADT", "ADT", "CHD", "INF"] });
  assert.deepEqual(res, {
    ok: true,
    total: 5_450_000,
    legs: [{ leg: "outbound", route: "HAN-DAD", total: 5_450_000 }],
    passengers: { adults: 2, children: 1, infants: 1 },
  });
  assert.ok(!JSON.stringify(res).includes("5000000"), "tổng giá vốn không được có trong kết quả");
});

test("tổng cả nhà: khứ hồi gửi cả chiều về", async () => {
  let tripType = "";
  await quoteTotalForChat({ ...RAW, inbound: RAW.outbound }, { adults: 1, children: 0, infants: 0 }, {
    quote: async (input) => ((tripType = input.tripType), quoteResult(2_000_000, 2_200_000)),
  });
  assert.equal(tripType, "ROUNDTRIP");
});

test("tổng cả nhà: đoàn từ 9 khách, em bé nhiều hơn người lớn → không gọi báo giá", async () => {
  const never = { quote: async () => { throw new Error("không được gọi"); } };
  assert.deepEqual(await quoteTotalForChat(RAW, { adults: 6, children: 3, infants: 0 }, never), { ok: false, error: "GROUP_TOO_LARGE" });
  assert.deepEqual(await quoteTotalForChat(RAW, { adults: 1, children: 0, infants: 2 }, never), { ok: false, error: "INVALID_PARTY" });
  assert.deepEqual(await quoteTotalForChat(RAW, { adults: 0, children: 2, infants: 0 }, never), { ok: false, error: "INVALID_PARTY" });
});

test("tổng cả nhà: báo giá lỗi hoặc tổng bán không lớn hơn tổng vốn → không báo số nào", async () => {
  const counts = { adults: 2, children: 0, infants: 0 };
  const failed = await quoteTotalForChat(RAW, counts, { quote: async () => { throw new Error("QUOTE_EXPIRED"); } });
  assert.deepEqual(failed, { ok: false, error: "QUOTE_FAILED" });
  const noMarkup = await quoteTotalForChat(RAW, counts, { quote: async () => quoteResult(3_000_000, 3_000_000) });
  assert.deepEqual(noMarkup, { ok: false, error: "NO_MARKUP" });
});

// ─── Kiểm đầu vào ────────────────────────────────────────────────────────────

test("isRealDate: nhận ngày thật, chặn 30/02 và sai định dạng", () => {
  assert.equal(isRealDate("2026-12-20"), true);
  assert.equal(isRealDate("2028-02-29"), true);
  assert.equal(isRealDate("2026-02-30"), false);
  assert.equal(isRealDate("20/12/2026"), false);
  assert.equal(isRealDate(""), false);
});

test("normalizeVnPhone: đưa về 0xxxxxxxxx, chặn số thiếu/thừa", () => {
  assert.equal(normalizeVnPhone("0918.752.686"), "0918752686");
  assert.equal(normalizeVnPhone("+84 918 752 686"), "0918752686");
  assert.equal(normalizeVnPhone("84918752686"), "0918752686");
  assert.equal(normalizeVnPhone("02083 855 123"), "02083855123");
  assert.equal(normalizeVnPhone("918752686"), null);
  assert.equal(normalizeVnPhone("123456"), null);
  assert.equal(normalizeVnPhone(undefined), null);
});

// ─── Chuyển nhân viên ────────────────────────────────────────────────────────

function handoffDeps(now: string, opts: { saveFails?: boolean } = {}) {
  const saved: unknown[] = [];
  const notified: unknown[] = [];
  return {
    saved,
    notified,
    deps: {
      save: async (lead: unknown) => {
        if (opts.saveFails) throw new Error("db down");
        saved.push(lead);
      },
      notify: async (lead: unknown) => void notified.push(lead),
      now: () => new Date(now),
    },
  };
}

test("chuyển nhân viên: trong giờ làm → lưu khách + lead, báo Zalo, hẹn 30 phút", async () => {
  const h = handoffDeps("2026-12-10T10:00:00+07:00");
  const res = await createHandoff(
    { channel: "WEB" as never, conversationId: "c1", name: " Anh Nam ", phone: "+84 918 752 686", reason: "doan", topic: "HAN-CXR 15 khách" },
    h.deps,
  );
  assert.equal(res.ok, true);
  assert.match(res.ok ? res.loiHen : "", /30 phút/);
  assert.deepEqual(h.saved, [
    { channel: "WEB", conversationId: "c1", name: "Anh Nam", phone: "0918752686", topic: "[doan] HAN-CXR 15 khách", summary: undefined },
  ]);
  assert.equal(h.notified.length, 1);
});

test("chuyển nhân viên: ngoài giờ → câu hẹn sáng hôm sau kèm hotline", async () => {
  const h = handoffDeps("2026-12-10T21:00:00+07:00");
  const res = await createHandoff({ channel: "WEB" as never, phone: "0918752686", reason: "khach_yeu_cau" }, h.deps);
  assert.match(res.ok ? res.loiHen : "", /sáng mai từ 8h.*0918\.752\.686/);
});

test("chuyển nhân viên: SĐT sai → không lưu, không báo ai", async () => {
  const h = handoffDeps("2026-12-10T10:00:00+07:00");
  const res = await createHandoff({ channel: "WEB" as never, phone: "12345", reason: "khac" }, h.deps);
  assert.deepEqual(res, { ok: false, error: "INVALID_PHONE" });
  assert.deepEqual([h.saved.length, h.notified.length], [0, 0]);
});

test("chuyển nhân viên: DB lỗi vẫn phải báo được nhân viên", async () => {
  const h = handoffDeps("2026-12-10T10:00:00+07:00", { saveFails: true });
  const res = await createHandoff({ channel: "WEB" as never, phone: "0918752686", reason: "khac" }, h.deps);
  assert.equal(res.ok, true);
  assert.equal(h.notified.length, 1);
});

// ─── Thời hạn lưu chat ───────────────────────────────────────────────────────

test("retentionCutoff: lùi đúng 6 tháng theo lịch", async () => {
  const { retentionCutoff } = await import("./retention");
  assert.equal(retentionCutoff(new Date("2026-12-10T03:00:00Z")).toISOString(), "2026-06-10T03:00:00.000Z");
  assert.equal(retentionCutoff(new Date("2027-02-15T00:00:00Z")).toISOString(), "2026-08-15T00:00:00.000Z");
});
