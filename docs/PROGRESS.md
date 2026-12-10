# PROGRESS

## 10/12/2026 — Thiết kế Trợ lý tư vấn vé (chatbot v3)
- **Đã xong:** tải repo GitHub (`main` @ `f9dcd94`, 31/07/2026) vào thư mục làm việc, nhánh
  `thiet-ke/bot-tu-van-ve`; phỏng vấn Giám đốc, chốt 28 quyết định; viết
  [`thiet-ke-bot-tu-van-ve.md`](thiet-ke-bot-tu-van-ve.md), [`bo-cau-hoi-nghiem-thu-bot.md`](bo-cau-hoi-nghiem-thu-bot.md),
  [`TASKS.md`](TASKS.md) và bổ sung 6 file nền tảng (PRD, ARCHITECTURE, DESIGN, RULES, TASKS, PROGRESS). Chưa viết code.
- **Lỗi/vướng:** repo GitHub đang công khai và chứa tên nhà cung cấp; `db:migrate:deploy` nạp DEV chứ không phải
  PROD; hệ thống tra vé không trả điều kiện đổi/hoàn; giá từng hạng vé chưa qua bộ cộng giá (thiết kế mục 14).
- **Bước tiếp theo:** Giám đốc duyệt thiết kế → TASKS bước 1.

## 10/12/2026 (phần 2) — TASKS bước 1 (đang làm dở)
- **Đã xong:** chốt nháp lệnh áp migration lên PROD. `npm run db:migrate:deploy` nạp `.env.local` (DEV), và
  `scripts/db-guarded.js` cũng chỉ nạp `.env.local`. Lệnh đúng cho PROD, chạy trong `frontend/`, cửa sổ lệnh mới
  (không có sẵn biến `DATABASE_URL`/`DIRECT_URL`):
  `npx dotenv -e .env.prod-ops.local -o -- npx prisma migrate deploy` (`-o`: ghi đè biến đang có, tránh trỏ nhầm).
  Chưa sửa `package.json` — đề xuất thêm script `db:migrate:deploy:prod` khi tới bước 25.
- **Vướng:** máy chưa có `frontend/.env.local` (repo vừa tải từ GitHub); kết nối Supabase của phiên chỉ thấy dự án
  Kho thép, OpenFly, APG Manager — không thấy DB DEV `whqustexrkcecogbhuqu` và PROD `scwpkgbuibexhefjzngg`.
- **Câu đọc cần chạy** (chỉ đọc, chạy ở cả DEV và PROD):
  ```sql
  select migration_name, finished_at, rolled_back_at
  from "_prisma_migrations" order by started_at;
  select table_name from information_schema.tables
  where table_schema = 'public' and table_name in ('ChatConversation','ChatMessage','ChatLead');
  ```
- **Bước tiếp theo:** Giám đốc tự đặt `frontend/.env.local` (DEV) hoặc chạy câu đọc trên SQL editor của Supabase
  và gửi kết quả → hoàn tất bước 1.

## 10/12/2026 (phần 3) — Code đợt 1: các việc không cần cơ sở dữ liệu
Giám đốc bảo tạm gác bước 1 (chưa ở máy tính) và làm các việc tự triển khai được. Chưa commit, chưa đẩy.
- **Đã xong (đủ test):** bước 4 (gọi Claude bằng `@anthropic-ai/sdk`, Sonnet 5.5/Haiku 5.5, bỏ KIMI), 6 (lớp lọc
  `sanitizeToolResult` + chặn tên hệ thống), 7 (giới hạn đếm chung), 9 (giờ làm + câu hẹn).
- **Xong phần code + test, còn thử thật trên DEV:** bước 8 (tính tiền, trần — chưa nối DB), 10–15 (6 công cụ:
  `tim_chuyen`, `tinh_tong_ca_nha`, `ngay_re_nhat`, `tra_huong_dan`, `tra_don`, `chuyen_nhan_vien`), 17 (engine 6
  lượt, nhớ 7 ngày).
- **Chờ duyệt:** bước 16 — bản nháp lời dặn bot ở `frontend/lib/chatbot/systemPrompt.ts`.
- **Kiểm tra:** `npx tsc --noEmit` sạch. Test phần bot 73/73 đạt (trước: 19). Cả dự án 218 test: 208 đạt, 10 trượt —
  đúng 10 bài đã trượt từ trước khi sửa (cần `DATABASE_URL`: giữ chỗ, thông báo). Dự án chưa cấu hình ESLint nên
  không chạy được lint.
- **Chưa kiểm được (cần máy có `.env.local` DEV + `ANTHROPIC_API_KEY`):** chưa gọi Claude thật, chưa tra vé thật,
  chưa chạy giới hạn với Upstash/DB thật, chưa chạy bộ câu nghiệm thu. Mọi con số chi phí vẫn là ước tính.
- **Phát hiện khi viết code:** (1) hai điểm về cách web hiển thị giá cần kiểm trên trang thật (thiết kế mục 14
  điểm 10 — chi tiết báo riêng); (2) web chưa có bài giấy tờ nội địa → lời dặn tạm giữ vài dòng (G6); (3) bot loại hẳn chuyến không
  cộng được giá — chặt hơn web.
- **Đổi so với thiết kế:** biến môi trường chỉ còn `ANTHROPIC_API_KEY` + `CHATBOT_ENABLED` (bỏ `CHATBOT_PROVIDER`,
  `CHATBOT_MODEL`, `CHATBOT_BASE_URL`, `CHATBOT_TEMPERATURE`, `CHATBOT_API_KEY`) — các dòng env trong
  `CHATBOT-DEPLOY.md` bước 2 đã cũ. Tên công cụ đổi sang tiếng Việt theo thiết kế.
- **Bước tiếp theo:** Giám đốc (a) duyệt lời dặn bot; (b) khi ở máy tính: đặt `frontend/.env.local` DEV → làm bước
  1, 2, 3 rồi bước 5 (migration DEV) → nối trần chi phí, màn quản trị, khung chat (18–21) → bộ nghiệm thu (22–23).

## 10/12/2026 (phần 4) — Code đợt 2: khung chat, ô để lại SĐT, xóa chat cũ, công cụ nghiệm thu
Giám đốc duyệt lời dặn bot (bước 16) và bảo làm tiếp. Vẫn chưa có `.env.local`. Chưa commit, chưa đẩy.
- **Đã xong:** bước 16 (đã duyệt); bước 18 khung chat — lời chào "trợ lý AI", dòng "Em đang tìm chuyến…" khi chờ
  quá 3 giây, và khi bot tắt/hết trần thì thay ô nhập bằng ô để lại tên + SĐT (cổng `/api/chatbot/web/lead`, không
  qua AI, tối đa 3 lần/khách/ngày). Gom phần chuyển nhân viên về một chỗ (`lib/chatbot/handoff.ts`) cho cả bot và ô SĐT.
- **Xong một phần:** bước 21 — xóa nội dung chat quá 6 tháng trong lần quét định kỳ (`lib/chatbot/retention.ts`);
  bước 22 — công cụ chạy bộ nghiệm thu `npm run chatbot:eval` (từ chối chạy nếu trỏ DB production; chuyển nhân viên
  chạy "khô", không nhắn Zalo thật), kết quả ghi ra `docs/ket-qua-nghiem-thu-bot.md`.
- **Kiểm tra:** `tsc` sạch; test phần bot 88/88; cả dự án 233 test: 223 đạt, 10 trượt (vẫn đúng 10 bài cần DB từ đầu).
  **Mở trình duyệt kiểm thật trên máy (không DB, không khóa AI):** khung chat hiện đúng lời chào mới; gửi tin →
  chuyển sang chế độ bot tắt với ô SĐT; số sai bị báo lại; số đúng nhận câu hẹn "sáng mai từ 8h" (lúc thử là ngoài
  giờ). Công cụ đọc trang hướng dẫn đọc được cả 7 trang thật và đã bỏ câu có "Amadeus".
- **Chưa kiểm được:** dòng "Em đang tìm chuyến…" (cần AI thật trả chậm); lưu khách/lead vào DB (lúc thử DB không
  có — đúng thiết kế là vẫn báo được nhân viên); xóa chat cũ trên DB thật; chạy bộ nghiệm thu.
- **Còn lại, đều cần DEV:** bước 1–3, 5 (migration), nối trần chi phí (8), "chuyến đang hỏi" (17), hai màn quản trị
  (19–20), "xem giá chưa đặt" (21), chạy nghiệm thu (22–23).
- **Bước tiếp theo:** Giám đốc đặt `frontend/.env.local` (DEV) + `ANTHROPIC_API_KEY` khi ở máy tính.
