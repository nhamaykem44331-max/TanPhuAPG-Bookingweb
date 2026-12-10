# ARCHITECTURE — Web đặt vé Tân Phú APG

Tạo 10/12/2026. Tóm tắt + dẫn link; quy tắc DB chi tiết nằm trong [`../CLAUDE.md`](../CLAUDE.md) mục Database.

## Tech stack
- `frontend/`: Next.js 14 App Router, Prisma 6, NextAuth, chạy trên Vercel (tanphuapg.com).
- Máy chủ lấy giá: repo riêng, chạy trên Render (bản sao cũ ở `backend/`).
- DB: Supabase Postgres, tách DEV và PROD (xem `CLAUDE.md`).
- Thông báo: email, n8n → Zalo nội bộ, ZNS, Telegram, Slack (`frontend/lib/notifications/`).
- Giới hạn tần suất: Upstash Redis hoặc bảng `RateLimitHit` (`frontend/lib/ratelimit.ts`).
- AI cho chatbot: Claude qua `@anthropic-ai/sdk` (đổi từ `fetch` thô — đã duyệt 10/12/2026).

## Cấu trúc thư mục chính
- `frontend/app/` — trang khách (`dat-ve`, `tra-cuu`, `cam-nang`...), `admin/`, `api/`.
- `frontend/lib/` — nghiệp vụ: `namthanh.ts` (gọi máy chủ giá), `pricing/` (cộng giá, báo giá), `bookings/`,
  `payments/`, `notifications/`, `chatbot/`.
- `frontend/prisma/` — schema + migrations.
- `docs/` — tài liệu dự án (file này, thiết kế chatbot, runbook chatbot cũ).

## Luồng dữ liệu
- Tìm vé: trang → `/api/search` → `lib/namthanh` → máy chủ giá → cộng giá (`lib/pricing/searchMarkup`) → khách.
- Giữ chỗ: `/api/booking/hold` → `quoteBooking` → máy chủ giá → `Booking` + QR SePay → thông báo.
- Chatbot: xem [`thiet-ke-bot-tu-van-ve.md`](thiet-ke-bot-tu-van-ve.md) mục 4–5.

## Database/API chính
`Booking`, `Customer`, `MarkupRule`, `PaymentIntent`, `NotificationJob`, `PriceAlert`, `ChatConversation`,
`ChatMessage`, `ChatLead`, `RateLimitHit` (xem `frontend/prisma/schema.prisma`).
Chatbot v3 thêm `ChatSetting` và vài cột — mục 4.2, 5, 10 của tài liệu thiết kế.

## Deploy & biến môi trường
- Vercel build không chạy migration; áp tay (lưu ý: `npm run db:migrate:deploy` hiện nạp `.env.local` = DEV —
  xem thiết kế chatbot mục 14 điểm 3).
- Chatbot: [`CHATBOT-DEPLOY.md`](CHATBOT-DEPLOY.md) (thao tác Vercel) + thiết kế mục 13.
- Web: `frontend/docs/deploy-production.md`.
