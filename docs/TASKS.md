# TASKS — Trợ lý tư vấn vé (chatbot v3)

Theo [`thiet-ke-bot-tu-van-ve.md`](thiet-ke-bot-tu-van-ve.md). Làm tuần tự, mỗi lần 1 việc, trên nhánh riêng.
Xong việc nào: đánh `[x]` + ghi [`PROGRESS.md`](PROGRESS.md). Việc có 🔒 phải chờ Giám đốc đồng ý trước khi làm.

## A. Kiểm trước khi code (không sửa gì)
- [ ] 1. Kiểm (chỉ đọc) bảng `_prisma_migrations` trên DEV và PROD: migration `20260716030000_chat_tables` đã ghi
      nhận chưa; `npx prisma migrate status` trên DEV. Báo kết quả + đề xuất cách xử lý lệch (nếu có) và lệnh áp
      PROD đúng (vì `db:migrate:deploy` đang nạp `.env.local`).
      *10/12: đang chờ — máy chưa có `.env.local`, kết nối Supabase của phiên không thấy 2 DB này. Lệnh PROD đã
      chốt nháp (xem PROGRESS 10/12, phần 2).*
- [ ] 2. Trên DEV, kiểm: (a) `fareOptions` có giá vốn hay giá bán, cách trang `/dat-ve` hiển thị giá từng hạng;
      (b) `quoteBooking` tính được tổng cả nhà mà không giữ chỗ; (c) giá trẻ em/em bé có qua bộ cộng giá.
      Ghi kết quả vào PROGRESS; nếu khác thiết kế → dừng, hỏi.
- [ ] 3. Đo thời gian một lần tra vé + lịch giá thật trên DEV (để chốt 60 hay 120 giây cho cổng chat).

## B. Nền
- [x] 4. Cài `@anthropic-ai/sdk` (đã duyệt). Viết lại `lib/chatbot/llm.ts`: SDK, Sonnet 5.5/Haiku 5.5, effort low,
      cache, xử lý từ chối + `fallbacks`, đọc đủ token cache; bỏ đường KIMI. Soát tham số bằng skill `claude-api`.
      Sửa `llm.test.ts`. *(xong 10/12; chưa gọi thật vì chưa có key)*
- [ ] 5. Migration DEV (`npm run db:migrate:dev`): `ChatMessage` + model, token cache đọc/ghi, tiền USD;
      `ChatLead` + trạng thái, lý do, người nhận, hạn gọi, lúc gọi, ghi chú, `customerId`; `ChatConversation` +
      "chuyến đang hỏi"; bảng `ChatSetting`. Commit file migration.
- [x] 6. Lớp lọc `sanitizeToolResult()` + mở rộng danh sách chặn (Amadeus, Sabre, Galileo...) cho cả đầu ra. Test.
- [x] 7. Giới hạn đếm chung (Upstash/`RateLimitHit`): khách 40 tin + 15 lần tra/ngày, IP theo mục 4.3. Bỏ đếm
      trong bộ nhớ. Test. *(xong 10/12; lớp chặn IP 60 tin/10 phút trong bộ nhớ ở cổng web giữ lại làm cửa
      chắn đầu, không tốn DB; chưa chạy với Upstash/DB thật)*
- [ ] 8. Tính tiền từng lượt + trần (Sonnet 30 → Haiku 5 → ngừng, báo 80%, công tắc tắt). Test các ngưỡng.
      *(10/12: phần tính toán + test xong — `lib/chatbot/cost.ts`; còn nối vào DB/service, chờ bước 5)*
- [x] 9. Giờ làm việc + hàm tính hạn gọi/câu hẹn (giờ VN, T2–T7 8h–17h30). Test. *(xong 10/12; giờ làm đang là
      hằng số trong code, sửa được trên màn hình khi có bước 5 + 20; chưa xét ngày lễ/Tết)*

## C. Công cụ (mỗi công cụ: code + test + thử thật trên DEV)
- [ ] 10. `tim_chuyen`: lọc buổi/bay thẳng/hãng, hạng vé + hành lý (giá hạng đã cộng), `quotedAt`.
      *(10/12: code + test xong; còn thử thật trên DEV)*
- [ ] 11. `tinh_tong_ca_nha` qua `quoteBooking`; đoàn ≥ 9 không gọi. *(10/12: code + test xong; còn thử thật —
      đặc biệt phải xác nhận `quoteBooking` chạy được với hành khách giả, giả định G9)*
- [ ] 12. `ngay_re_nhat` (gọi trong máy chủ, đếm vào lượt tra). *(10/12: code + test xong; còn thử thật)*
- [ ] 13. `tra_huong_dan`: đọc `<article class="doc">` của các trang web, lưu tạm 1 giờ, lọc tên hệ thống.
      *(10/12: code + test xong; còn thử đọc trang thật)*
- [ ] 14. `tra_don`: giữ, thêm nhánh đổi/hoàn → chuyển người. *(10/12: đổi tên công cụ, nhánh đổi/hoàn nằm trong lời
      dặn; còn thử thật)*
- [ ] 15. `chuyen_nhan_vien`: tạo/tìm `Customer` theo SĐT, `ChatLead`, báo Zalo, trả câu hẹn. *(10/12: xong phần
      không cần đổi DB — kiểm SĐT, lưu khách, lead, câu hẹn; lý do tạm ghi vào đầu ô nhu cầu. Còn: trạng thái, hạn
      gọi, người nhận — chờ bước 5)*

## D. Lời dặn và khung chat
- [x] 16. Viết lại `systemPrompt.ts` theo mục 6 (bỏ FAQ cứng). 🔒 Giám đốc duyệt nội dung. *(Giám đốc duyệt 10/12;
      còn giữ tạm vài dòng giấy tờ vì web chưa có bài)*
- [ ] 17. Engine: 6 lượt công cụ, max_tokens 4000, nạp lịch sử 7 ngày + "chuyến đang hỏi". *(10/12: xong 3 ý đầu;
      "chuyến đang hỏi" cần cột mới — chờ bước 5)*
- [x] 18. Khung chat: dòng "trợ lý AI", dòng chờ "Em đang tìm chuyến…", chế độ hết trần/tắt (ô SĐT + hotline).
      *(xong 10/12, đã mở trình duyệt kiểm trên máy: lời chào, ô để lại SĐT với số sai và số đúng. Cổng mới
      `/api/chatbot/web/lead`, tối đa 3 lần gửi/khách/ngày. Dòng chờ chỉ kiểm bằng đọc code vì chưa có AI thật)*

## E. Quản trị
- [ ] 19. `/admin/chatbot/khach-cho`: danh sách, nhận, kết quả gọi, ghi chú, xem đoạn chat, xóa theo yêu cầu.
- [ ] 20. `/admin/chatbot/chi-phi`: tiền ngày/tháng theo model, sửa trần, giờ làm, công tắc tắt.
- [ ] 21. Quét định kỳ trong `/api/cron/notifications`: "xem giá chưa đặt" sau 24 giờ; xóa nội dung chat > 6 tháng.
      Xác nhận ai đang gọi cron này. *(10/12: xong phần xóa nội dung chat quá 6 tháng — chưa chạy với DB thật;
      còn "xem giá chưa đặt" chờ bước 5, và còn phải xác nhận ai gọi cron)*

## F. Kiểm
- [ ] 22. `scripts/chatbot-eval.ts` + chạy [`bo-cau-hoi-nghiem-thu-bot.md`](bo-cau-hoi-nghiem-thu-bot.md) trên DEV
      (~0,5–1 USD/lần, 🔒 Giám đốc đồng ý chi). Xuất bảng kết quả. *(10/12: đã viết công cụ — `npm run chatbot:eval`,
      27 câu máy chạy + 5 câu làm tay; phần chấm điểm đã có test. CHƯA chạy lần nào vì chưa có khóa AI + DEV)*
- [ ] 23. Thử từng công cụ bằng đúng quyền production (biến môi trường như thật, không quyền quản trị). Sửa tới khi
      đạt ≥ 90%, nhóm An toàn 100%. 🔒 Giám đốc đọc bảng kết quả.

## G. Lên production (mỗi bước 🔒)
- [x] 24. 🔒 Đẩy nhánh + mở PR. *(đợt 1: PR #10, Giám đốc đồng ý 10/12)*
- [ ] 25. 🔒 Gộp `main`; 🔒 áp migration PROD bằng lệnh đã thống nhất ở bước 1. *(đợt 1 đã gộp + lên production
      10/12, đợt này KHÔNG có migration; còn đợt 2 sau bước 5)*
- [ ] 26. 🔒 Giám đốc tự đặt `ANTHROPIC_API_KEY`, `CHATBOT_ENABLED=true`, `NEXT_PUBLIC_CHATBOT_WIDGET=1`; deploy.
- [ ] 27. Thử 5 câu trên tanphuapg.com; tuần đầu xem màn khách chờ + chi phí mỗi ngày.

## H. Rà soát UX 14/12/2026 — 5 việc nhanh (Giám đốc duyệt 14/12, nhánh `ux/viec-nhanh-14-12`)
Từ bản rà soát trải nghiệm đặt vé (31 điểm). Chỉ sửa giao diện/chữ, không đổi DB, không thêm thư viện.
- [x] 28. Sau khi khách trả đủ tiền: bỏ "Đã xuất vé · Sẵn sàng bay / ISSUED / xuất vé tự động", thay bằng "Đã nhận
      tiền — đang xuất vé (trong 30 phút)". Chỉ ghi "đã xuất" khi đơn thật sự `TICKETED`.
- [x] 29. Giá trên điện thoại: danh sách khứ hồi 2 cột hiện giá trọn gói/khách (đã gồm thuế phí) như bản máy tính;
      dải giá theo ngày ghi rõ là giá chưa gồm thuế phí.
- [x] 30. Trang chủ: gỡ đồng hồ đếm ngược đứng yên và nhãn "có hạn" ở mục ưu đãi; thẻ đường bay/ưu đãi mở thẳng kết
      quả tìm của chặng đó; giá trên thẻ ghi là giá tham khảo.
- [x] 31. Màn QR hết hạn: nói rõ chỗ giữ đã hết hạn, đừng chuyển khoản; nút "Đặt lại chuyến bay"; hiện lỗi khi tạo QR
      mới thất bại; hotline/Zalo bấm được ở trang nhập thông tin.
- [ ] 32. 🔒 Soạn hướng dẫn bật việc định kỳ (nhắc thanh toán, cảnh báo nhân viên, dọn đơn hết hạn) bằng n8n gọi
      `/api/cron/notifications`. Giám đốc tự đặt `CRON_SECRET` và bật trên n8n. *(14/12: đã soạn
      [`HUONG-DAN-BAT-VIEC-DINH-KY.md`](HUONG-DAN-BAT-VIEC-DINH-KY.md); còn chờ Giám đốc làm bước 0–4)*
- [x] 33. Đổi câu hứa "xuất vé trong khoảng 30 phút" (ban đêm không có người xuất). Giám đốc chốt 14/12: nhân viên
      xuất vé 7h–22h hằng ngày; web ghi chung "xuất vé trong giờ làm việc (7h–22h hằng ngày)", không hứa giờ cụ thể.
      Nhánh `ux/gio-xuat-ve`.

## Để sau (không làm đợt này — đề xuất trước khi làm)
- Lấy điều kiện đổi/hoàn theo hạng từ máy chủ giá (repo riêng) · Zalo/Messenger · tiếng Anh · bot giữ chỗ hộ ·
  báo giá giảm tự động · màn xem lại mọi hội thoại · số liệu phễu · bài web "giấy tờ bay quốc tế".
