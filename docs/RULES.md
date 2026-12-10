# RULES — Web đặt vé Tân Phú APG

Tạo 10/12/2026. Quy ước viết code chung đã có trong [`../CLAUDE.md`](../CLAUDE.md) (mục 1–4 và Database) — không
chép lại ở đây. File này thêm các điều cấm tuyệt đối và quy tắc riêng cho chatbot.

## Tuyệt đối KHÔNG
- Xóa/ghi đè dữ liệu production. Không `migrate dev`, `db push`, `migrate reset` trỏ PROD; không đặt `ALLOW_PROD_DB=1`.
- Đổi schema DB khi chưa có migration sinh bằng `npm run db:migrate:dev` trên DEV.
- Áp migration PROD, push `main`, deploy, đổi biến môi trường production khi Giám đốc chưa đồng ý **cho từng lần**.
- Commit secrets; dán token/key vào chat, log, code (repo từng lộ 2 key — `CHATBOT-DEPLOY.md` bước 1). Key do
  Giám đốc tự đặt vào biến môi trường.
- Thêm thư viện khi chưa hỏi (đã duyệt riêng: `@anthropic-ai/sdk`, 10/12/2026). Thêm GitHub Actions (phút chạy
  dùng chung mọi dự án).
- Dọn dẹp code không liên quan việc đang làm.

## Quy tắc riêng chatbot
1. Không để lộ tên nhà cung cấp, hệ thống nguồn (kể cả "Amadeus"), giá vốn cho AI và cho khách dưới mọi hình thức.
   Mọi công cụ mới trả dữ liệu theo danh sách trường được phép + đi qua `sanitizeToolResult()` và `filterBotOutput()`.
2. Giá chỉ lấy từ công cụ trong lượt hiện tại, đã qua bộ cộng giá; `markupApplied=false` hoặc lỗi → không báo giá.
   Không đưa số 0, số cũ cho AI. Giá từng hạng vé phải cộng giá trước khi đưa AI.
3. Bot không xin mật khẩu, số thẻ, OTP; không tự giữ chỗ, xuất, hủy, đổi, hoàn vé.
4. Công cụ gọi hàm trong máy chủ (không qua HTTP nội bộ), không SQL tự do.
5. Tiền AI tính cả token cache; trần trong DB; chạm trần tự đổi model/ngừng. Đếm giới hạn trong Upstash/DB, không
   trong bộ nhớ.
6. Tham số gọi Claude soát bằng skill `claude-api` lúc viết code.
7. Thử từng công cụ bằng đúng quyền chạy thật trước khi báo xong; chạy bộ nghiệm thu khi đổi lời dặn/công cụ/model.
