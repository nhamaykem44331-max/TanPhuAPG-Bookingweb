// Chuyển khách cho nhân viên — dùng chung cho 2 đường:
//   - công cụ chuyen_nhan_vien (bot gọi trong lúc trò chuyện), và
//   - ô "để lại số điện thoại" của khung chat khi bot tắt / hết trần chi phí (không qua AI).
//
// Việc làm: kiểm SĐT → lưu khách vào danh sách Khách hàng của /admin (nếu chưa có) → tạo lead →
// báo nhóm Zalo nội bộ → trả câu hẹn gọi lại do máy chủ tính theo giờ làm việc.
// Lưu DB là best-effort: DB lỗi vẫn phải báo được nhân viên.

import type { ChatChannel } from "@prisma/client";

import { prisma } from "@/lib/db";
import { notifyChatbotLead } from "./leadNotify";
import { callbackPromise } from "./workingHours";

/** Lý do chuyển nhân viên — danh sách cố định để màn "Khách cần gọi lại" lọc được. */
export const HANDOFF_REASONS = [
  "doan",
  "doanh_nghiep",
  "thuyen_vien",
  "tieng_anh",
  "nhieu_chang",
  "doi_hoan_sau_mua",
  "dieu_kien_ve",
  "khong_bao_gia_duoc",
  "khach_yeu_cau",
  "khac",
] as const;

export type HandoffReason = (typeof HANDOFF_REASONS)[number];

export function toHandoffReason(value: unknown): HandoffReason {
  const v = String(value || "");
  return (HANDOFF_REASONS as readonly string[]).includes(v) ? (v as HandoffReason) : "khac";
}

/** Chuẩn hoá SĐT Việt Nam về dạng 0xxxxxxxxx; null nếu không hợp lệ. */
export function normalizeVnPhone(value: unknown): string | null {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (digits.startsWith("84")) digits = `0${digits.slice(2)}`;
  return /^0\d{9,10}$/.test(digits) ? digits : null;
}

export interface HandoffInput {
  channel: ChatChannel;
  conversationId?: string | null;
  name?: string;
  /** SĐT khách nhập — sẽ được chuẩn hoá và kiểm. */
  phone: unknown;
  reason: HandoffReason;
  topic?: string;
  summary?: string;
}

export type HandoffResult =
  | { ok: true; loiHen: string }
  | { ok: false; error: "INVALID_PHONE" };

export interface HandoffDeps {
  /** Lưu khách + lead vào DB. */
  save: (lead: {
    channel: ChatChannel;
    conversationId: string | null;
    name?: string;
    phone: string;
    topic: string;
    summary?: string;
  }) => Promise<void>;
  notify: typeof notifyChatbotLead;
  now: () => Date;
}

async function saveToDb(lead: Parameters<HandoffDeps["save"]>[0]): Promise<void> {
  const existing = await prisma.customer.findFirst({
    where: { phone: lead.phone },
    orderBy: { createdAt: "asc" },
  });
  if (!existing) {
    await prisma.customer.create({
      data: { fullName: lead.name || "Khách từ trợ lý AI", phone: lead.phone, tags: ["chatbot"] },
    });
  }
  await prisma.chatLead.create({
    data: {
      conversationId: lead.conversationId,
      channel: lead.channel,
      name: lead.name,
      phone: lead.phone,
      topic: lead.topic,
      summary: lead.summary,
    },
  });
  if (lead.conversationId) {
    await prisma.chatConversation.update({
      where: { id: lead.conversationId },
      data: { customerName: lead.name, customerPhone: lead.phone },
    });
  }
}

const defaultDeps: HandoffDeps = { save: saveToDb, notify: notifyChatbotLead, now: () => new Date() };

export async function createHandoff(
  input: HandoffInput,
  deps: HandoffDeps = defaultDeps,
): Promise<HandoffResult> {
  const phone = normalizeVnPhone(input.phone);
  if (!phone) return { ok: false, error: "INVALID_PHONE" };

  const name = input.name?.trim() || undefined;
  const topicText = input.topic?.trim() ?? "";
  // Chưa có cột "lý do" riêng (chờ migration) → tạm ghi lý do ở đầu ô nhu cầu.
  const topic = `[${input.reason}]${topicText ? ` ${topicText}` : ""}`;
  const summary = input.summary?.trim() || undefined;

  try {
    await deps.save({ channel: input.channel, conversationId: input.conversationId ?? null, name, phone, topic, summary });
  } catch (dbError) {
    console.error("[chatbot/handoff] lưu khách/lead thất bại:", dbError);
  }

  await deps.notify({ name, phone, topic, summary, channel: input.channel.toLowerCase() });
  return { ok: true, loiHen: callbackPromise(deps.now()).message };
}
