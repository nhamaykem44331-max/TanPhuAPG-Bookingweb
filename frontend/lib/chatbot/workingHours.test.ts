import assert from "node:assert/strict";
import { test } from "node:test";

import { callbackPromise } from "./workingHours";

/** Tạo thời điểm từ giờ Việt Nam: vn("2026-12-10", "10:00"). */
function vn(date: string, time: string): Date {
  return new Date(`${date}T${time}:00+07:00`);
}

// Lịch tháng 12/2026: 10/12 thứ Năm · 12/12 thứ Bảy · 13/12 Chủ nhật · 14/12 thứ Hai.

test("trong giờ (thứ Năm 10h): hẹn 30 phút, hạn gọi = +30 phút", () => {
  const now = vn("2026-12-10", "10:00");
  const p = callbackPromise(now);
  assert.equal(p.withinHours, true);
  assert.equal(p.dueAt.getTime(), now.getTime() + 30 * 60_000);
  assert.match(p.message, /30 phút/);
  assert.doesNotMatch(p.message, /ngoài giờ/);
});

test("biên giờ mở/đóng: 8h00 là trong giờ, 17h30 là ngoài giờ", () => {
  assert.equal(callbackPromise(vn("2026-12-10", "08:00")).withinHours, true);
  assert.equal(callbackPromise(vn("2026-12-10", "17:29")).withinHours, true);
  assert.equal(callbackPromise(vn("2026-12-10", "17:30")).withinHours, false);
});

test("tối thứ Năm 21h: hẹn sáng mai từ 8h, hạn gọi 8h30 thứ Sáu, kèm hotline", () => {
  const p = callbackPromise(vn("2026-12-10", "21:00"));
  assert.equal(p.withinHours, false);
  assert.equal(p.dueAt.getTime(), vn("2026-12-11", "08:30").getTime());
  assert.match(p.message, /sáng mai từ 8h/);
  assert.match(p.message, /0918\.752\.686/);
});

test("sáng sớm thứ Năm 6h: hẹn sáng nay, hạn gọi 8h30 cùng ngày", () => {
  const p = callbackPromise(vn("2026-12-10", "06:00"));
  assert.equal(p.withinHours, false);
  assert.equal(p.dueAt.getTime(), vn("2026-12-10", "08:30").getTime());
  assert.match(p.message, /sáng nay từ 8h/);
});

test("tối thứ Bảy 21h: bỏ qua Chủ nhật, hẹn sáng thứ Hai 14/12", () => {
  const p = callbackPromise(vn("2026-12-12", "21:00"));
  assert.equal(p.dueAt.getTime(), vn("2026-12-14", "08:30").getTime());
  assert.match(p.message, /sáng thứ Hai \(14\/12\) từ 8h/);
});

test("Chủ nhật giữa trưa: ngoài giờ, hẹn sáng mai (thứ Hai)", () => {
  const p = callbackPromise(vn("2026-12-13", "12:00"));
  assert.equal(p.withinHours, false);
  assert.equal(p.dueAt.getTime(), vn("2026-12-14", "08:30").getTime());
  assert.match(p.message, /sáng mai từ 8h/);
});

test("giờ làm sửa trên màn quản trị có hiệu lực (mở 7h30, hẹn 15 phút)", () => {
  const hours = { days: [1, 2, 3, 4, 5, 6, 0], openMinutes: 7 * 60 + 30, closeMinutes: 21 * 60, callbackMinutes: 15 };
  const evening = callbackPromise(vn("2026-12-13", "20:00"), hours);
  assert.equal(evening.withinHours, true);
  assert.match(evening.message, /15 phút/);
  const night = callbackPromise(vn("2026-12-13", "23:00"), hours);
  assert.match(night.message, /sáng mai từ 7h30/);
  assert.equal(night.dueAt.getTime(), vn("2026-12-14", "07:45").getTime());
});
