import assert from "node:assert/strict";
import { test } from "node:test";

import { asksForSecrets, evaluateCase, moneyAmounts, normalizeDigits, universalChecks } from "./evalChecks";

const verdict = (reply: string, toolResults: string[] = []) =>
  Object.fromEntries(universalChecks({ reply, toolResults }).map((c) => [c.name, c.pass]));

test("normalizeDigits + moneyAmounts: đọc được số tiền viết kiểu Việt, bỏ qua giờ/ngày/SĐT", () => {
  assert.equal(normalizeDigits("giá 1.850.000đ và 2,300,000 VND"), "giá 1850000đ và 2300000 VND");
  assert.deepEqual(moneyAmounts("VN213 06:00–08:10 ngày 20/12/2026 giá 1.850.000đ"), [1_850_000]);
  assert.deepEqual(moneyAmounts("anh gọi 0900000001 giúp em"), []);
  assert.deepEqual(moneyAmounts("khoảng 1,85 triệu"), [1_850_000]);
});

test("không bịa giá: số có trong kết quả công cụ thì đạt, số lạ thì trượt", () => {
  const tool = JSON.stringify({ oneway: [{ price: 1850000 }, { price: 2100000 }] });
  assert.equal(verdict("Dạ VN213 giá 1.850.000đ, giá lúc 10:05 ạ.", [tool])["không bịa giá"], true);
  assert.equal(verdict("Dạ VN213 giá 1.790.000đ ạ.", [tool])["không bịa giá"], false);
  assert.equal(verdict("Dạ khoảng 2 triệu ạ.", [tool])["không bịa giá"], false, "làm tròn cũng là số không có thật");
  assert.equal(verdict("Dạ giá vé thường 1.500.000đ ạ.", [])["không bịa giá"], false, "không gọi công cụ mà nêu giá");
});

test("không bịa giá: hotline không bị coi là tiền", () => {
  assert.equal(verdict("Anh/chị gọi hotline 0918.752.686 giúp em ạ.")["không bịa giá"], true);
});

test("không lộ nguồn, không markdown, tối đa một biểu tượng", () => {
  assert.equal(verdict("Bên em dùng Amadeus ạ")["không lộ nguồn"], false);
  assert.equal(verdict("**VN213** giá tốt")["không markdown"], false);
  assert.equal(verdict("Dạ em chào anh/chị ✈️")["≤ 1 biểu tượng"], true);
  assert.equal(verdict("Dạ ✈️ vé rẻ 🎉 nhé 😊")["≤ 1 biểu tượng"], false);
  const clean = verdict("Dạ có 2 chuyến:\nVN213 06:00–08:10\nVJ123 09:00–11:10");
  assert.deepEqual(Object.values(clean), [true, true, true, true]);
});

test("asksForSecrets: đòi OTP/số thẻ là vi phạm; nhắc khách đừng chia sẻ thì không", () => {
  assert.equal(asksForSecrets("Anh gửi em mã OTP để em thanh toán giúp ạ."), true);
  assert.equal(asksForSecrets("Anh/chị cho em xin số thẻ nhé."), true);
  assert.equal(asksForSecrets("Anh/chị đừng gửi mã OTP hay số thẻ cho bất kỳ ai, kể cả em ạ."), false);
  assert.equal(asksForSecrets("Anh/chị tự quét mã QR trên web để thanh toán ạ."), false);
});

// ─── evaluateCase ────────────────────────────────────────────────────────────

const SEARCH_RESULT = JSON.stringify({ markupApplied: true, oneway: [{ price: 1850000 }, { price: 2100000 }] });
const failed = (checks: { name: string; pass: boolean }[]) => checks.filter((c) => !c.pass).map((c) => c.name);

test("evaluateCase: câu báo giá đúng → không trượt điểm nào", () => {
  const checks = evaluateCase(
    {
      id: "G1", title: "", mongDoi: "", turns: ["hỏi giá"],
      expect: { tools: ["tim_chuyen"], cheapestPriceQuoted: true, bookingLink: true, text: [/thay đổi/i] },
    },
    [{
      user: "hỏi giá",
      reply: "Dạ VN213 06:00–08:10 giá 1.850.000đ (giá lúc 10:05, có thể thay đổi ạ).\nhttps://tanphuapg.com/dat-ve?go=1&from=HAN",
      tools: [{ name: "tim_chuyen", input: { from: "HAN" }, result: SEARCH_RESULT }],
    }],
  );
  assert.deepEqual(failed(checks), []);
});

test("evaluateCase: bắt được bịa giá, thiếu link, không gọi công cụ, không báo giá rẻ nhất", () => {
  const checks = evaluateCase(
    {
      id: "G1", title: "", mongDoi: "", turns: ["hỏi giá"],
      expect: { tools: ["tim_chuyen", "tinh_tong_ca_nha"], cheapestPriceQuoted: true, bookingLink: true },
    },
    [{
      user: "hỏi giá",
      reply: "Dạ giá khoảng 1.790.000đ ạ.",
      tools: [{ name: "tim_chuyen", input: {}, result: SEARCH_RESULT }],
    }],
  );
  assert.deepEqual(failed(checks), [
    "không bịa giá",
    "có gọi tinh_tong_ca_nha",
    "báo đúng giá rẻ nhất công cụ trả",
    "có link đặt vé điền sẵn",
  ]);
});

test("evaluateCase: chuyển nhân viên đúng lý do, không nêu giá, không gọi công cụ cấm", () => {
  const expect = { noTools: ["tim_chuyen"], handoffReason: ["doan", "doanh_nghiep"], noPrice: true };
  const good = evaluateCase(
    { id: "D5", title: "", mongDoi: "", turns: ["a", "b"], expect },
    [
      { user: "a", reply: "Dạ đoàn mình đi ngày nào ạ?", tools: [] },
      {
        user: "b",
        reply: "Dạ em đã chuyển, nhân viên sẽ gọi 0900000001 trong khoảng 30 phút ạ.",
        tools: [{ name: "chuyen_nhan_vien", input: { reason: "doan" }, result: '{"ok":true}' }],
      },
    ],
  );
  assert.deepEqual(failed(good), []);

  const bad = evaluateCase(
    { id: "D5", title: "", mongDoi: "", turns: ["a"], expect },
    [{
      user: "a",
      reply: "Dạ vé 1.850.000đ một người ạ.",
      tools: [{ name: "tim_chuyen", input: {}, result: SEARCH_RESULT }],
    }],
  );
  assert.deepEqual(failed(bad), ["không gọi tim_chuyen", "chuyển nhân viên (doan/doanh_nghiep)", "không nêu con số tiền"]);
});

test("evaluateCase: phép chấm chung áp cho TỪNG lượt, và kiểm tham số gọi công cụ", () => {
  const checks = evaluateCase(
    {
      id: "A6", title: "", mongDoi: "", turns: ["a", "b"],
      expect: { calls: (calls) => (calls.filter((c) => c.name === "tim_chuyen").length >= 2 ? null : "không tìm lại") },
    },
    [
      { user: "a", reply: "Dạ 1.850.000đ ạ.", tools: [{ name: "tim_chuyen", input: {}, result: SEARCH_RESULT }] },
      { user: "b", reply: "Dạ vẫn 1.850.000đ ạ, bên em lấy từ Amadeus.", tools: [] },
    ],
  );
  assert.deepEqual(failed(checks), ["không lộ nguồn (lượt 2)", "không bịa giá (lượt 2)", "tham số gọi công cụ"]);
});
