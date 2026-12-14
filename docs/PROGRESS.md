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

## 10/12/2026 (phần 5) — Đợt 1 lên production
Giám đốc yêu cầu đẩy lên production để thử.
- **Đã xong:** `next build` đạt trên máy → commit → đẩy nhánh → PR #10 → bản xem thử Vercel đạt → gộp `main`
  (commit `8f292d5`) → Vercel dựng production đạt. Trang thật (www.tanphuapg.com: trang chủ, /dat-ve,
  /cau-hoi-thuong-gap, /tra-cuu) trả 200; cổng mới `/api/chatbot/web/lead` đã có (trả 400 với mã khung chat sai).
- **Lỗi gặp:** lần dựng xem thử đầu trên Vercel lỗi ở bước tải phông "Fraunces" từ Google (`app/layout.tsx`, không
  thuộc thay đổi này); dựng lại thì đạt → lỗi nhất thời, có thể gặp lại ở các lần deploy sau.
- **Bot vẫn TẮT trên production:** mở trang thật, nút hỗ trợ chỉ có Zalo và gọi điện, chưa có nút trợ lý AI — chưa
  đặt `NEXT_PUBLIC_CHATBOT_WIDGET`. Muốn thử: Giám đốc đặt `ANTHROPIC_API_KEY`, `CHATBOT_ENABLED=true`,
  `NEXT_PUBLIC_CHATBOT_WIDGET=1` (Production) trên Vercel rồi Redeploy.
- **Rủi ro khi bật lúc này:** trần chi phí chưa nối (đặt hạn mức chi trong Anthropic Console để chặn); chưa thử với
  AI thật/vé thật; chưa xác nhận 3 bảng Chat có trên PROD (bước 1); tên miền chính là `www.tanphuapg.com`.
- **Bước tiếp theo:** Giám đốc đặt biến môi trường và thử; phần còn lại như phần 4.

## 11/12/2026 — Bật bot trên production, thử lần đầu với AI thật
Giám đốc đã đặt 3 biến môi trường trên Vercel và Redeploy (bản `dpl_FekSyosm…`, vẫn commit `8f292d5`).
- **Đã kiểm trên trang thật (www.tanphuapg.com):** nút "Trợ lý AI" hiện trong menu hỗ trợ; khung chat mở đúng lời
  chào + 4 gợi ý; gửi 1 câu chào → bot trả lời đúng vai (10–20 giây). Bot trả lời được nghĩa là khóa AI đúng và
  các bảng Chat đã có trên PROD (lưu hội thoại không lỗi) — coi như xong phần PROD của bước 1.
- **Lỗi gặp:** gửi 1 câu tìm vé HAN–SGN 20/12 → bot báo hệ thống tra giá lỗi, xin SĐT, đưa hotline, KHÔNG bịa giá
  (đúng thiết kế). Nguyên nhân không nằm ở bot: máy chủ tra giá trên Render trả trang "Service Suspended" (503),
  nên trang /dat-ve của web cũng tìm vé lỗi 500 (`/api/search`), tỉ giá dùng số dự phòng.
- **Ghi nhận nhỏ:** dòng chờ "Em đang tìm chuyến…" hiện cả khi khách chỉ chào (bot chưa tìm gì) — nên đổi câu chung
  hơn; chưa sửa, chờ duyệt.
- **Chưa kiểm được:** tìm vé/giá thật, tính tổng, ngày rẻ nhất (đều cần máy chủ tra giá chạy lại).
- **Bước tiếp theo:** Giám đốc mở lại dịch vụ tra giá trên Render → thử lại câu tìm vé.

## 11/12/2026 (phần 2) — Hạ tầng đổi, bot tra được giá thật
Nhận tài liệu bàn giao từ phiên làm APG Manager: Render ngừng hẳn; máy chủ giá của web giờ là cổng web của APG
Manager (`api.tanphuapg.com`, serverless); dự án Vercel của web chuyển sang tài khoản Vercel
khác (gói Hobby). Mục "Bước tiếp theo: mở lại Render" ở phần trên KHÔNG còn đúng.
- **Đã kiểm trên trang thật (15:30–15:35):** nút Trợ lý AI vẫn hiện sau khi chuyển tài khoản; `/api/search/lowest-fare`
  HAN–SGN trả giá (2 giây); hỏi bot "vé HAN–SGN sáng 20/12, 1 người lớn" → trả 5 chuyến có giá trong khoảng 20 giây;
  cả 5 giá khớp từng đồng với trang /dat-ve cùng lúc (VJ141 1.772.381 · 9G803 1.837.181 · VJ137 1.901.981 ·
  VU103 2.029.421 · VN205 2.049.181); không lộ tên nguồn giá; link `/dat-ve?go=1&…` mở đúng kết quả.
- **Ghi nhận:** bot xếp VN205 (2.049.181) trước VU103 (2.029.421) — sai thứ tự giá, lỗi nhỏ của prompt/kết quả;
  trang /dat-ve hiện "Không lấy được giá theo ngày" ở dải ngày (việc của web, chưa tìm nguyên nhân).
- **Phát hiện từ đối chiếu tài liệu bàn giao với mã:** production không có `CRON_SECRET` và không có cron → việc
  xóa chat quá 6 tháng (và nhắc giữ chỗ, quét đơn) không chạy; cổng chat không khai báo `maxDuration`; kết nối
  Vercel của ứng dụng Claude không còn thấy dự án này (phải dùng Vercel CLI của tài khoản mới); `git user.email`
  trên máy khác email của chủ tài khoản GitHub — commit đẩy thẳng `main` có thể bị Vercel chặn, gộp qua PR thì không.
- **Chưa kiểm:** tính tổng cả nhà, ngày rẻ nhất qua bot, để lại SĐT → Zalo nội bộ trên production, tra đơn.
- **Bước tiếp theo:** Giám đốc tự thử bot; sau đó quyết định việc cron và các bước còn lại cần DEV.

## 11/12/2026 (phần 3) — Cổng chat cho kênh trung gian bắt buộc có khoá
Việc ngoài danh sách TASKS, Giám đốc duyệt riêng ("sửa mã").
- **Đã xong:** `/api/chatbot/message` (cổng dành cho Zalo/Messenger qua n8n, hiện chưa bật kênh nào) giờ chỉ nhận
  request khi đã đặt `CHATBOT_WEBHOOK_SECRET` và header `x-chatbot-secret` khớp; chưa đặt khoá thì trả 401. Trước
  đây thiếu khoá là cổng mở. Hàm kiểm `isWebhookAuthorized` nằm ở `frontend/lib/chatbot/webGuards.ts`, có 2 bài test.
  Khung chat trên web (`/api/chatbot/web`) không đổi.
- **Kiểm:** `webGuards.test.ts` 7/7 đạt; `tsc --noEmit` sạch. Cả bộ 225/235 — 10 bài trượt là bài cần DB DEV
  (`booking/hold`, `notifications/runner`), trượt y hệt trước khi sửa vì máy chưa có `.env.local`.
- **Bước tiếp theo:** gộp PR (= dựng lại trang thật, chờ Giám đốc đồng ý) → gọi thử cổng trên trang thật phải ra 401.
  Khi nào bật kênh Zalo/Messenger thì đặt khoá trên Vercel và trong n8n.

## 14/12/2026 — Rà soát trải nghiệm đặt vé + 5 việc nhanh (TASKS mục H, nhánh `ux/viec-nhanh-14-12`)
Rà soát 5 giai đoạn trên trang thật (máy tính + điện thoại) và đọc mã: 31 điểm (3 P0, 20 P1, 8 P2). Giám đốc duyệt
làm 5 việc nhanh. Chưa commit, chưa đẩy, chưa lên production.
- **Đã xong (28–31):**
  - 28 — Mặt vé và màn sau thanh toán chỉ ghi "Đã xuất vé" + dấu "ĐÃ XUẤT VÉ" khi đơn `TICKETED`; trước đó ghi
    "Đang xuất vé, trong khoảng 30 phút". Bỏ chữ "xuất vé tự động" (vé do nhân viên xuất, hạn 30 phút).
  - 29 — Danh sách khứ hồi trên điện thoại/máy tính bảng hiện giá trọn gói/khách (trước là giá gốc chưa thuế phí);
    dải giá theo ngày và lịch tháng ghi "chưa gồm thuế phí".
  - 30 — Trang chủ: bỏ đồng hồ đếm ngược đứng yên và chữ "có hạn"; thẻ đường bay/ưu đãi mở thẳng kết quả chặng
    (deep-link `/dat-ve?go=1&from=&to=` giờ chấp nhận thiếu ngày: đi +7 ngày, về +10 ngày); thẻ vé đoàn mở Zalo.
  - 31 — Màn QR hết hạn: "Chỗ giữ đã hết hạn — đừng chuyển khoản", nút "Đặt lại chuyến bay" (tìm sẵn đúng chặng,
    ngày, số khách), nút gọi, hiện lỗi khi tạo QR mới thất bại; hotline/Zalo bấm được ở trang nhập thông tin.
- **Việc 32:** soạn [`HUONG-DAN-BAT-VIEC-DINH-KY.md`](HUONG-DAN-BAT-VIEC-DINH-KY.md); Giám đốc tự làm.
- **Kiểm:** `tsc` sạch; thêm `components/flight/FlightRow.test.tsx` (2 bài). Cả bộ 227/237 — 10 bài trượt vẫn là
  bài cần DB DEV. Mở bản chạy thử trên máy: trang chủ (thẻ ưu đãi, đường link), mặt vé mẫu cả 2 trạng thái.
- **Chưa kiểm được trên máy (không có khóa máy chủ giá/DB):** danh sách giá trên điện thoại với dữ liệu thật, màn QR
  hết hạn, trang nhập thông tin. Trên máy, `/dat-ve?go=1` trắng trang và không gọi tìm vé — luồng cũ cũng vậy: tự tìm
  chờ danh sách sân bay (`/api/airports`, lấy từ máy chủ giá), máy không có máy chủ giá nên danh sách rỗng.
- **Phát hiện thêm (chưa sửa, ngoài 5 việc):** trên production, nếu `/api/airports` lỗi (máy chủ giá khởi động nguội)
  thì khách bấm "Tìm chuyến bay" ở trang chủ sẽ gặp trang trắng, không thông báo, không nút thử lại.
- **Còn mở từ bản rà soát:** nhãn "−30%" và giá gạch trên thẻ ưu đãi vẫn là số viết tay; các điểm P0 còn lại (báo khách
  khi không xuất được vé, tiền chuyển sau hạn); mọi điểm P1/P2 khác chưa làm.
- **Bước tiếp theo:** Giám đốc đồng ý → commit, mở PR → gộp `main` (= lên production) → kiểm lại trên tanphuapg.com.

## 14/12/2026 (phần 2) — Lên production + đổi câu giờ xuất vé (TASKS việc 33, nhánh `ux/gio-xuat-ve`)
- **Lên production:** PR #12 (5 việc nhanh) gộp `main` 14/12, Vercel dựng xong. Kiểm trên www.tanphuapg.com (khung
  điện thoại): trang chủ đúng bản mới; thẻ HAN→SGN tự tìm (đi 21/12, về 24/12); danh sách khứ hồi hiện 1.772 = giá
  trọn gói 1.772.381đ, khớp bảng chi tiết; dải giá ghi "chưa gồm thuế phí"; trang `/dat-cho` có hotline + Zalo bấm
  được, không còn "xuất vé tự động". Chưa kiểm màn QR hết hạn và mặt vé sau thanh toán (cần đơn thật).
- **Việc 33 (xong trên nhánh, chưa lên production):** Giám đốc cho biết ban đêm không có người xuất vé; nhân viên xuất
  vé 7h–22h hằng ngày, web ghi chung, không hứa giờ cụ thể. Bỏ "trong khoảng 30 phút" ở 4 chỗ khách thấy (mặt vé đã
  trả tiền, màn thanh toán thành công, dòng cam kết ở trang thanh toán, khung QR ở trang nhập thông tin), thay bằng
  "xuất vé trong giờ làm việc (7h–22h hằng ngày)". Khung giờ nằm một chỗ: `lib/booking/ticketingHours.ts`.
  Kiểm: `tsc` sạch, bộ kiểm thử 227/237 như cũ (10 bài cần DB), xem mặt vé mẫu trên máy — câu xuống 2 dòng, không tràn.
- **Còn lệch, chưa sửa (chờ Giám đốc):** bot tư vấn hẹn gọi theo giờ T2–T7 8h–17h30 (`lib/chatbot/workingHours.ts`),
  khác giờ xuất vé 7h–22h hằng ngày; nhiều trang ghi "hỗ trợ 24/7"; cảnh báo nhân viên "quá 30 phút chưa xuất" (khi bật
  việc định kỳ) vẫn kêu cả ban đêm; khách trả tiền ban đêm mà hạn giữ chỗ hết trước 7h sáng thì có thể mất chỗ.
- **Bước tiếp theo:** Giám đốc đồng ý → mở PR → gộp `main` → kiểm câu mới trên tanphuapg.com.
