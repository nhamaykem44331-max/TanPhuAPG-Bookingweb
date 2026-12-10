import assert from "node:assert/strict";
import { test } from "node:test";

import { CHAT_LIMITS, checkLeadLimit, checkLookupLimit, checkMessageLimit, type CounterStore } from "./rateLimit";

/** Kho đếm giả trong bộ nhớ — ghi lại khoá để kiểm cách đặt khoá. */
function memoryStore(): CounterStore & { counts: Map<string, number> } {
  const counts = new Map<string, number>();
  return {
    counts,
    async increment(key) {
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return next;
    },
  };
}

const WEB_A = { channel: "WEB", externalId: "web_aaaaaaaaaaaaaaaa", ip: "1.1.1.1" };
// 10/12/2026 10:00 giờ VN
const T0 = new Date("2026-12-10T03:00:00Z");

async function send(n: number, subject: typeof WEB_A, now: Date, store: CounterStore) {
  let last = await checkMessageLimit(subject, now, store);
  for (let i = 1; i < n; i++) last = await checkMessageLimit(subject, now, store);
  return last;
}

test("tin nhắn: tin thứ 30 trong 10 phút qua, tin thứ 31 bị chặn kiểu 'burst'", async () => {
  const store = memoryStore();
  assert.deepEqual(await send(CHAT_LIMITS.conversationPer10Min, WEB_A, T0, store), { ok: true });
  assert.deepEqual(await checkMessageLimit(WEB_A, T0, store), { ok: false, scope: "burst" });
});

test("tin nhắn: rải đều trong ngày, tin thứ 41 bị chặn kiểu 'daily'; sang ngày mới (giờ VN) mở lại", async () => {
  const store = memoryStore();
  for (let i = 0; i < CHAT_LIMITS.customerMessagesPerDay; i++) {
    const now = new Date(T0.getTime() + i * 11 * 60_000); // mỗi tin cách 11 phút → không dính burst
    assert.deepEqual(await checkMessageLimit(WEB_A, now, store), { ok: true }, `tin ${i + 1}`);
  }
  const later = new Date(T0.getTime() + 40 * 11 * 60_000); // 17:20 giờ VN cùng ngày
  assert.deepEqual(await checkMessageLimit(WEB_A, later, store), { ok: false, scope: "daily" });

  // 00:05 ngày 11/12 giờ VN = 17:05 ngày 10/12 UTC → phải tính là ngày mới.
  const nextDayVn = new Date("2026-12-10T17:05:00Z");
  assert.deepEqual(await checkMessageLimit(WEB_A, nextDayVn, store), { ok: true });
});

test("tin nhắn: nhiều khung chat chung một IP vẫn bị chặn theo IP", async () => {
  const store = memoryStore();
  let verdict: Awaited<ReturnType<typeof checkMessageLimit>> = { ok: true };
  // 61 khách khác nhau, mỗi người 1 tin, cùng IP, cùng 10 phút.
  for (let i = 0; i <= CHAT_LIMITS.ipPer10Min; i++) {
    verdict = await checkMessageLimit({ ...WEB_A, externalId: `web_${String(i).padStart(16, "0")}` }, T0, store);
  }
  assert.deepEqual(verdict, { ok: false, scope: "burst" });
});

test("tin nhắn: kênh không có IP (qua n8n) chỉ đếm theo khách, không tạo khoá IP", async () => {
  const store = memoryStore();
  await checkMessageLimit({ channel: "ZALO", externalId: "thread-1" }, T0, store);
  assert.equal(store.counts.size, 2);
  assert.ok([...store.counts.keys()].every((key) => key.startsWith("chat:") && !key.includes("ip")));
});

test("tra vé: lượt thứ 15 qua, lượt thứ 16 bị chặn; không ảnh hưởng bộ đếm tin nhắn", async () => {
  const store = memoryStore();
  for (let i = 0; i < CHAT_LIMITS.customerLookupsPerDay; i++) {
    assert.deepEqual(await checkLookupLimit(WEB_A, T0, store), { ok: true }, `lượt ${i + 1}`);
  }
  assert.deepEqual(await checkLookupLimit(WEB_A, T0, store), { ok: false, scope: "daily" });
  assert.deepEqual(await checkMessageLimit(WEB_A, T0, store), { ok: true });
});

test("kho đếm lỗi → cho qua (không chặn khách thật vì lỗi hạ tầng)", async () => {
  const broken: CounterStore = {
    async increment() {
      throw new Error("redis down");
    },
  };
  assert.deepEqual(await checkMessageLimit(WEB_A, T0, broken), { ok: true });
  assert.deepEqual(await checkLookupLimit(WEB_A, T0, broken), { ok: true });
});

test("để lại SĐT: lần thứ 3 qua, lần thứ 4 trong ngày bị chặn", async () => {
  const store = memoryStore();
  for (let i = 0; i < CHAT_LIMITS.customerLeadsPerDay; i++) {
    assert.deepEqual(await checkLeadLimit(WEB_A, T0, store), { ok: true }, `lần ${i + 1}`);
  }
  assert.deepEqual(await checkLeadLimit(WEB_A, T0, store), { ok: false, scope: "daily" });
});
