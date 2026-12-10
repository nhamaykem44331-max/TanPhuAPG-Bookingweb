// Thời hạn lưu nội dung chat (chốt 10/12/2026): giữ 6 tháng rồi tự xoá NỘI DUNG tin nhắn.
// Dòng tin vẫn còn (ngày giờ, số token) để thống kê số cuộc chat và chi phí; chỉ chữ bị xoá.
// Tên + SĐT khách đã vào danh sách Khách hàng thì theo quản lý khách hàng của /admin, không
// xoá ở đây. Chạy trong lần quét định kỳ /api/cron/notifications.

import { prisma } from "@/lib/db";

export const CHAT_RETENTION_MONTHS = 6;

/** Mốc cắt: tin cũ hơn mốc này bị xoá nội dung. */
export function retentionCutoff(now: Date): Date {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - CHAT_RETENTION_MONTHS);
  return cutoff;
}

/** Xoá nội dung các tin chat quá hạn lưu. Trả số tin vừa xoá nội dung. */
export async function purgeExpiredChatContent(now: Date = new Date()): Promise<number> {
  const result = await prisma.chatMessage.updateMany({
    where: { createdAt: { lt: retentionCutoff(now) }, content: { not: "" } },
    data: { content: "" },
  });
  return result.count;
}
