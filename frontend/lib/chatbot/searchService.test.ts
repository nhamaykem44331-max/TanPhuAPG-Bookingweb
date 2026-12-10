import assert from "node:assert/strict";
import { test } from "node:test";

import type { FlightResult, RoundtripPairOption, SearchPayload, SearchResponse } from "@/lib/types";
import type { MarkupContext } from "@/lib/pricing/searchMarkup";
import { sanitizeToolResult, containsSupplierLeak } from "./guardrail";
import { periodOf, searchFlightsForChat, type ChatSearchDeps } from "./searchService";

const MARKUP = 100_000;

/** Chuyến "bẩn" đúng kiểu nguồn trả về: có giá vốn từng hạng, tên nguồn, id nội bộ. */
function flight(overrides: Partial<FlightResult> & { net: number; time: string }): FlightResult {
  const { net, time, ...rest } = overrides;
  return {
    id: `F-${time}-${net}`,
    searchId: "SEARCH-INTERNAL",
    fareId: "FARE-ECO",
    airline: "Vietnam Airlines",
    airlineCode: "VN",
    flightNumber: "VN213",
    departure: { airport: "HAN", airportName: "Nội Bài", city: "Hà Nội", time: `2026-12-20T${time}:00+07:00` },
    arrival: { airport: "SGN", airportName: "Tân Sơn Nhất", city: "Hồ Chí Minh", time: "2026-12-20T23:00:00+07:00" },
    duration: 130,
    stops: 0,
    price: { amount: net, currency: "VND", source: "namthanh" },
    fareBreakdown: {
      baseAmount: net,
      taxesFees: 0,
      totalAmount: net,
      currency: "VND",
      perPax: { adt: net, chd: net * 0.75, inf: 150_000 },
    },
    fareOptions: [
      { id: "FARE-ECO", fareFamily: "Economy Lite", carryOnText: "7kg", checkedBaggageText: "", totalAmount: net, seatAvailable: 4 },
      { id: "FARE-FLEX", fareFamily: "Economy Flex", carryOnText: "10kg", checkedBaggageText: "23kg", totalAmount: net + 500_000 },
      { id: "FARE-BIZ", fareFamily: "Business", cabinClass: "BUSINESS", carryOnText: "18kg", checkedBaggageText: "32kg", totalAmount: net + 3_000_000 },
    ],
    namthanh: { flightId: "NT-1", fareId: "FARE-ECO", systemName: "muadi", source: "muadi", class: "Q", fareFamily: "Economy Lite", carryOnText: "7kg" },
    priceUSD: 70,
    sources: ["namthanh", "muadi"],
    ...rest,
  };
}

const CTX: MarkupContext = { rules: [{} as never], airports: null, channel: "web", paxType: "ADT" };

/** Bộ cộng giá giả: +100k mỗi chuyến, trừ khi `noRuleFor` khớp (giả lập không rule nào khớp). */
function deps(response: Partial<SearchResponse>, opts: { rules?: number; noRuleFor?: (f: FlightResult) => boolean } = {}): ChatSearchDeps {
  const mark = (f: FlightResult): FlightResult => {
    if (opts.noRuleFor?.(f)) return f;
    const sell = f.price.amount + MARKUP;
    return { ...f, price: { ...f.price, amount: sell }, fareBreakdown: { ...f.fareBreakdown!, totalAmount: sell } };
  };
  return {
    search: async () => ({ searchId: "S", results: [], metadata: { totalResults: 0, searchTime: 1 }, ...response }) as SearchResponse,
    loadMarkup: async () => ({ ...CTX, rules: Array(opts.rules ?? 1).fill({}) as never }),
    markFlight: async (f) => mark(f),
    markPair: async (pair) => {
      const outbound = mark(pair.outbound);
      const inbound = mark(pair.inbound);
      return { ...pair, outbound, inbound, totalAmount: outbound.price.amount + inbound.price.amount };
    },
    exchangeRate: () => 26_000,
    now: () => new Date("2026-12-10T03:05:00Z"), // 10:05 giờ VN
  };
}

const PAYLOAD: SearchPayload = {
  from: "HAN", to: "SGN", date: "2026-12-20", adults: 1, children: 0, infants: 0, cabin: "economy", tripType: "oneway",
};

test("periodOf: phân buổi theo giờ cất cánh", () => {
  assert.equal(periodOf("2026-12-20T05:00:00+07:00"), "sang");
  assert.equal(periodOf("2026-12-20T10:59:00+07:00"), "sang");
  assert.equal(periodOf("2026-12-20T11:00:00+07:00"), "trua");
  assert.equal(periodOf("2026-12-20T14:30:00+07:00"), "chieu");
  assert.equal(periodOf("18:00"), "toi");
  assert.equal(periodOf("2026-12-20T22:15:00+07:00"), "dem");
  assert.equal(periodOf("2026-12-20T04:59:00+07:00"), "dem");
  assert.equal(periodOf(""), null);
});

test("tìm 1 chiều: xếp theo GIÁ BÁN, cắt top N, có giờ tra và ref", async () => {
  const flights = [1_900_000, 1_200_000, 1_500_000].map((net, i) => flight({ net, time: `0${6 + i}:00` }));
  const { result, raw } = await searchFlightsForChat(PAYLOAD, {}, 2, deps({ results: flights }));

  assert.equal(result.markupApplied, true);
  assert.equal(result.quotedAt, "10:05 ngày 10/12/2026");
  assert.deepEqual(result.oneway.map((f) => f.price), [1_300_000, 1_600_000]);
  assert.deepEqual(result.oneway.map((f) => f.ref), ["C1", "C2"]);
  assert.equal(result.totalFound, 3);
  assert.equal(raw.get("C1")?.outbound.price.amount, 1_200_000, "bản gốc giữ ở máy chủ để tính tổng cả nhà");
});

test("hạng vé: hành lý lấy từ dữ liệu thật, giá hạng khác ĐÃ cộng giá — không còn con số giá vốn nào", async () => {
  const { result } = await searchFlightsForChat(PAYLOAD, {}, 6, deps({ results: [flight({ net: 1_200_000, time: "06:00" })] }));
  const [f] = result.oneway;

  assert.deepEqual(f.fare, { name: "Economy Lite", carryOn: "7kg", checked: null, pricePerAdult: 1_300_000, seatsLeft: 4 });
  assert.deepEqual(f.otherFares, [
    { name: "Economy Flex", carryOn: "10kg", checked: "23kg", pricePerAdult: 1_800_000, seatsLeft: null },
    { name: "Business", carryOn: "18kg", checked: "32kg", pricePerAdult: 4_300_000, seatsLeft: null },
  ]);

  const blob = JSON.stringify(result);
  for (const net of ["1200000", "1700000", "4200000", "900000"]) {
    assert.ok(!blob.includes(net), `giá vốn ${net} không được có trong kết quả`);
  }
  assert.ok(!containsSupplierLeak(blob), "không còn tên nguồn");
  assert.equal(sanitizeToolResult(blob).leaked, false, "kết quả sạch: lớp lọc chung không phải cắt gì");
});

test("hạng vé không cộng được giá → chỉ có tên + hành lý, pricePerAdult=null", async () => {
  const d = deps(
    { results: [flight({ net: 1_200_000, time: "06:00" })] },
    { noRuleFor: (f) => f.namthanh?.cabinClass === "BUSINESS" },
  );
  const { result } = await searchFlightsForChat(PAYLOAD, {}, 6, d);
  const business = result.oneway[0].otherFares.find((fare) => fare.name === "Business");
  assert.equal(business?.pricePerAdult, null);
  assert.equal(business?.checked, "32kg");
});

test("chuyến không rule nào khớp (giá sau cộng = giá vốn) bị loại khỏi kết quả", async () => {
  const vn = flight({ net: 1_500_000, time: "06:00" });
  const vj = flight({ net: 900_000, time: "07:00", airlineCode: "VJ", airline: "Vietjet Air", flightNumber: "VJ123" });
  const { result } = await searchFlightsForChat(PAYLOAD, {}, 6, deps({ results: [vn, vj] }, { noRuleFor: (f) => f.airlineCode === "VJ" }));

  assert.deepEqual(result.oneway.map((f) => f.airlineCode), ["VN"]);
  assert.ok(!JSON.stringify(result).includes("900000"), "giá vốn của chuyến bị loại không được lọt");
});

test("mọi chuyến đều không cộng được giá → markupApplied=false, không có chuyến nào", async () => {
  const { result, raw } = await searchFlightsForChat(PAYLOAD, {}, 6, deps({ results: [flight({ net: 1_500_000, time: "06:00" })] }, { noRuleFor: () => true }));
  assert.equal(result.markupApplied, false);
  assert.equal(result.oneway.length, 0);
  assert.equal(raw.size, 0);
});

test("không có quy tắc cộng giá nào → markupApplied=false, không gọi cộng giá", async () => {
  const { result } = await searchFlightsForChat(PAYLOAD, {}, 6, deps({ results: [flight({ net: 1_500_000, time: "06:00" })] }, { rules: 0 }));
  assert.equal(result.markupApplied, false);
  assert.equal(result.oneway.length, 0);
});

test("lọc: buổi tối + bay thẳng + hãng", async () => {
  const flights = [
    flight({ net: 1_000_000, time: "06:00" }),
    flight({ net: 1_100_000, time: "19:00", stops: 1 }),
    flight({ net: 1_200_000, time: "19:30", airlineCode: "VJ", airline: "Vietjet Air" }),
    flight({ net: 1_300_000, time: "20:00" }),
  ];
  const { result } = await searchFlightsForChat(PAYLOAD, { departPeriod: "toi", directOnly: true, airlines: ["vn"] }, 6, deps({ results: flights }));

  assert.equal(result.totalFound, 4);
  assert.equal(result.matched, 1);
  assert.deepEqual(result.oneway.map((f) => f.price), [1_400_000]);
});

test("lọc không khớp chuyến nào → vẫn markupApplied=true (để bot nói 'không có chuyến khớp', không nói 'đang cập nhật giá')", async () => {
  const { result } = await searchFlightsForChat(PAYLOAD, { departPeriod: "dem" }, 6, deps({ results: [flight({ net: 1_000_000, time: "06:00" })] }));
  assert.equal(result.markupApplied, true);
  assert.equal(result.matched, 0);
  assert.equal(result.oneway.length, 0);
});

test("khứ hồi: tổng 2 chiều là giá bán, lọc buổi về, giữ cả 2 chặng gốc theo ref", async () => {
  const pair = (outNet: number, inTime: string): RoundtripPairOption => ({
    id: `P-${outNet}-${inTime}`,
    source: "namthanh",
    systemName: "muadi",
    outboundFlightId: "O",
    inboundFlightId: "I",
    outbound: flight({ net: outNet, time: "06:00" }),
    inbound: flight({ net: 1_000_000, time: inTime }),
    totalAmount: outNet + 1_000_000,
    currency: "VND",
    totalUSD: 100,
    airlines: ["VN"],
    stops: 0,
  });
  const d = deps({ pairOptions: [pair(1_500_000, "20:00"), pair(1_200_000, "08:00"), pair(1_300_000, "19:00")] });
  const { result, raw } = await searchFlightsForChat({ ...PAYLOAD, tripType: "roundtrip", returnDate: "2026-12-27" }, { returnPeriod: "toi" }, 6, d);

  assert.deepEqual(result.pairs.map((p) => p.totalPrice), [2_500_000, 2_700_000]);
  assert.deepEqual(result.pairs.map((p) => p.ref), ["K1", "K2"]);
  assert.equal(result.pairs[0].outbound.fare.carryOn, "7kg");
  assert.ok(raw.get("K1")?.inbound, "cặp khứ hồi phải giữ cả chiều về");
  assert.equal(sanitizeToolResult(JSON.stringify(result)).leaked, false);
});
