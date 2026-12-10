import { NextResponse } from "next/server";
import { ChatChannel } from "@prisma/client";

import { prisma } from "@/lib/db";
import { createHandoff } from "@/lib/chatbot/handoff";
import { checkLeadLimit } from "@/lib/chatbot/rateLimit";
import { isValidAnonId, isAllowedWebOrigin, ipRateLimited } from "@/lib/chatbot/webGuards";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const HOTLINE = "0918.752.686";
const NAME_MAX_LENGTH = 80;

/**
 * Ô "để lại số điện thoại" của khung chat — dùng khi trợ lý AI tắt hoặc hết trần chi phí.
 * KHÔNG gọi AI: lưu khách + lead rồi báo nhân viên, trả câu hẹn gọi lại theo giờ làm việc.
 * Cùng 3 lớp chặn với cổng chat web (origin cùng site, anonId đúng dạng, giới hạn theo IP)
 * + trần số lần gửi mỗi ngày để không ai dội tin vào nhóm Zalo nội bộ.
 * Body: { anonId, phone, name? }.
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  const host = request.headers.get("host");
  if (!isAllowedWebOrigin(origin, referer, host, process.env.NEXT_PUBLIC_SITE_URL)) {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }

  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  if (ipRateLimited(ip)) {
    return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  }

  let body: { anonId?: string; phone?: string; name?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "BAD_REQUEST" }, { status: 400 });
  }

  const anonId = String(body.anonId || "").trim();
  if (!isValidAnonId(anonId)) {
    return NextResponse.json({ error: "BAD_REQUEST" }, { status: 400 });
  }

  const verdict = await checkLeadLimit({
    channel: ChatChannel.WEB,
    externalId: anonId,
    ip: ip === "unknown" ? undefined : ip,
  });
  if (!verdict.ok) {
    return NextResponse.json(
      { ok: false, reply: `Dạ em đã ghi nhận số của anh/chị rồi ạ. Nếu cần gấp, anh/chị gọi hotline ${HOTLINE} giúp em nhé.` },
      { status: 429 },
    );
  }

  // Gắn lead vào hội thoại sẵn có của khung chat này (nếu khách đã từng nhắn).
  let conversationId: string | null = null;
  try {
    const conversation = await prisma.chatConversation.findUnique({
      where: { channel_externalId: { channel: ChatChannel.WEB, externalId: anonId } },
      select: { id: true },
    });
    conversationId = conversation?.id ?? null;
  } catch {
    /* DB lỗi vẫn phải báo được nhân viên — createHandoff tự lo phần còn lại */
  }

  const result = await createHandoff({
    channel: ChatChannel.WEB,
    conversationId,
    name: String(body.name || "").trim().slice(0, NAME_MAX_LENGTH) || undefined,
    phone: body.phone,
    reason: "khach_yeu_cau",
    topic: "Khách để lại SĐT trên khung chat lúc trợ lý AI tạm ngừng",
  });

  if (!result.ok) {
    return NextResponse.json({
      ok: false,
      reply: "Dạ số điện thoại chưa đúng, anh/chị kiểm tra lại giúp em (số di động 10 số) ạ.",
    });
  }
  return NextResponse.json({ ok: true, reply: `Dạ em đã ghi nhận ạ. ${result.loiHen}` });
}
