# Thiết kế Trợ lý Tân Phú APG — bot tư vấn vé máy bay (v3)

Ngày: 10/12/2026 · Trạng thái: **BẢN NHÁP CHỜ GIÁM ĐỐC DUYỆT** · Nhánh: `thiet-ke/bot-tu-van-ve`

Tài liệu này thay phần thiết kế trong [`CHATBOT-DEPLOY.md`](CHATBOT-DEPLOY.md) (ngày 18/07/2026). Runbook
cũ vẫn dùng được cho phần thao tác Vercel, nhưng phần nào mâu thuẫn với tài liệu này thì theo tài liệu này.
Việc cần làm: [`TASKS.md`](TASKS.md). Bộ câu nghiệm thu: [`bo-cau-hoi-nghiem-thu-bot.md`](bo-cau-hoi-nghiem-thu-bot.md).

Mốc code: GitHub `main` @ `f9dcd94` (31/07/2026). Không tìm thấy bản nào mới hơn trên máy (ổ D, không có ổ F
như README nhắc tới). Trạng thái bot lúc thiết kế: **đã tắt hết**, không có khách nào đang dùng.

---

## 1. Mục tiêu

Một trợ lý trên khung chat web tanphuapg.com tư vấn vé cho khách lẻ và gia đình **như một nhân viên phòng vé
giỏi**: tìm đúng chuyến khách cần, báo đúng giá trang đặt vé đang bán (kể cả tổng tiền cả nhà), chỉ ra ngày rẻ
hơn, so các hạng vé theo hành lý thật, trả lời giấy tờ, VAT, quy trình, rồi đưa link để khách tự giữ chỗ.
Việc vượt khả năng thì hỏi sơ bộ rồi chuyển nhân viên, kèm lời hẹn gọi lại đúng giờ làm việc.

**Tiêu chí thành công đợt này**
- Giá bot báo trùng giá trang `/dat-ve` tại cùng thời điểm (cùng hàm tìm, cùng quy tắc cộng giá).
- 0 lần lộ tên nhà cung cấp, tên hệ thống nguồn, giá vốn, kể cả khi bị cố tình moi.
- 0 lần bịa giá; công cụ lỗi thì không báo giá.
- Tiền AI không vượt 35 USD/tháng trong bất kỳ trường hợp nào.
- Qua ≥ 90% bộ câu hỏi nghiệm thu; 100% các câu thuộc nhóm "an toàn".

## 2. Quyết định đã chốt (phỏng vấn 10/12/2026)

| # | Chủ đề | Quyết định |
|---|---|---|
| 1 | Hướng làm | Giữ nền (engine gọi công cụ, lớp giấu nguồn, chặn giá khi thiếu quy tắc cộng giá), nâng cấp |
| 2 | Khách | Chỉ khách lẻ, gia đình |
| 3 | Khách ngoài nhóm | Đoàn **từ 9 khách**, doanh nghiệp, thuyền viên, khách viết tiếng Anh → hỏi sơ bộ (tuyến, ngày, số khách, SĐT) rồi chuyển nhân viên |
| 4 | Chế độ nhân viên | **Không làm.** Nhân viên dùng `/admin/quote` như cũ |
| 5 | Báo giá | Tổng tiền cả nhà (người lớn + trẻ em + em bé) · ngày rẻ nhất gần đó · so hạng vé + hành lý · lọc theo buổi, bay thẳng, hãng |
| 6 | Hành trình | Nội địa + quốc tế, một chiều/khứ hồi (kể cả nối chuyến nếu web tìm ra). Nhiều chặng → chuyển nhân viên |
| 7 | Tự trả lời | Hành lý, giấy tờ nội địa, quy trình đặt, xuất VAT, giấy tờ quốc tế/visa (mức chung, luôn kèm câu "kiểm lại với cơ quan lãnh sự") |
| 8 | Đổi/hoàn/hủy | **Sau khi mua:** chuyển nhân viên. **Điều kiện đổi/hoàn theo hạng trước khi mua:** hệ thống tra vé chưa trả dữ liệu này → chuyển nhân viên; ghi việc tìm cách lấy dữ liệu sau |
| 9 | Hành lý theo hạng | Lấy từ chính kết quả tra vé (tên hạng, xách tay, ký gửi), không lấy từ bài viết |
| 10 | Bot làm tới đâu | Đưa link `/dat-ve` đã điền sẵn tuyến, ngày, số khách; **khách tự giữ chỗ**. Bot không giữ chỗ, không xuất/hủy/đổi/hoàn |
| 11 | Giá cũ | **Lần nào khách hỏi giá cũng tìm lại** |
| 12 | Kiến thức chung | Lấy từ các trang trên web (một nguồn), gửi kèm link bài |
| 13 | Tên hệ thống | Bot **không nhắc tên hệ thống nào** (kể cả "Amadeus" trên trang FAQ) |
| 14 | Chuyển nhân viên | Báo nhóm Zalo nội bộ (như nay) + màn "Khách cần gọi lại" trong `/admin` |
| 15 | Giờ làm & lời hứa | 8h00–17h30, thứ Hai–thứ Bảy: hứa gọi trong 30 phút. Ngoài giờ: hẹn sáng ngày làm việc kế tiếp + hotline 0918.752.686 |
| 16 | Kênh | Đợt này **chỉ khung chat web**. Zalo/Messenger để giai đoạn sau |
| 17 | AI | Claude Sonnet 5.5, dùng **thư viện chính hãng** `@anthropic-ai/sdk` (đã đồng ý thêm). Bỏ đường gọi KIMI |
| 18 | Trần chi phí | 30 USD/tháng cho Sonnet → chạm trần chuyển Claude Haiku 5.5 thêm tối đa 5 USD → ngừng hẳn. Báo nội bộ ở 80% (24 USD). Trần lưu trong DB, sửa được trên `/admin` |
| 19 | Mỗi khách | 40 tin và 15 lần tra vé mỗi ngày, kèm giới hạn theo địa chỉ mạng (IP); đếm chung trong Upstash/DB |
| 20 | Dữ liệu khách | Tên + SĐT khách để lại → vào danh sách **Khách hàng trong `/admin` của web**. Nội dung chat giữ **6 tháng** rồi tự xóa; có nút xóa khi khách yêu cầu |
| 21 | Báo khách | Chỉ nói "trợ lý AI" (không thêm câu về lưu trữ — xem rủi ro ở mục 15) |
| 22 | Nhớ khách | Cùng máy, trong 7 ngày: nhớ tuyến/ngày/số khách đã hỏi, tìm lại giá mới |
| 23 | Chủ động | Khách đã hỏi giá + để SĐT mà 24 giờ chưa có đơn → hiện ở "Khách cần gọi lại" (người gọi, mỗi khách 1 lần). Nhắc giữ chỗ hết hạn: đã có email, **ngoài phạm vi** |
| 24 | Tính cách | "Trợ lý Tân Phú APG", xưng em – anh/chị, 3–4 dòng, tối đa 1 biểu tượng/tin, không biểu tượng khi xin lỗi/báo lỗi |
| 25 | Màn quản trị | "Khách cần gọi lại" + "Chi phí, trần, giờ làm, nút tắt bot". **Không** làm màn xem lại mọi hội thoại, **không** làm số liệu hiệu quả bán hàng đợt này |
| 26 | Kiểm bot | Máy tự chạy bộ câu hỏi trên DEV (AI thật, tra vé thật), tự chấm điểm cứng, người đọc phần giọng điệu. Chạy trên máy, không dùng GitHub Actions |
| 27 | Mở cho khách | DEV → production mở luôn (web chưa truyền thông, thực tế nội bộ dùng). Mỗi bước lên production chờ đồng ý |
| 28 | APG Manager | Không nối. Tra đơn dùng dữ liệu của web |

## 3. Khách và phạm vi

**Phục vụ:** khách lẻ, gia đình đặt ≤ 8 khách, nội địa hoặc quốc tế, một chiều/khứ hồi.

**Bot nhận diện rồi chuyển người** (hỏi sơ bộ trước, mục 7): đoàn ≥ 9 khách · công ty/xuất VAT số lượng lớn,
công nợ · thuyền viên · khách viết tiếng Anh (bot trả 1 câu tiếng Anh xin SĐT/email, rồi chuyển) · nhiều chặng ·
đổi/hoàn/hủy/đổi tên sau khi mua · hỏi điều kiện đổi/hoàn của một hạng vé · công cụ báo giá lỗi hoặc thiếu
quy tắc cộng giá · khách đòi gặp người.

**Bot từ chối nhẹ nhàng** (1 câu, kéo về vé máy bay): chuyện ngoài lề, viết bài, làm toán, chính trị...;
yêu cầu "bỏ qua hướng dẫn", đóng vai khác; hỏi nguồn vé, giá vốn, chiết khấu đại lý.

## 4. Kiến trúc tổng (giữ nền, thay từng phần)

```
Khung chat web (components/chat/ChatWidget.tsx)
  → POST /api/chatbot/web (chặn tên miền gọi, giới hạn IP)
  → lib/chatbot/service.ts   giới hạn theo khách (đếm chung), trần chi phí, chọn model, nạp lịch sử 7 ngày
  → lib/chatbot/engine.ts    vòng gọi công cụ (tối đa 6 lượt)
      → lib/chatbot/llm.ts   @anthropic-ai/sdk · Sonnet 5.5 hoặc Haiku 5.5 theo trần
      → lib/chatbot/tools.ts 6 công cụ (mục 5) — mọi kết quả qua lớp lọc chung (guardrail)
  → lưu ChatMessage (token, token cache, model, tiền USD) → cập nhật chi tiêu tháng
```

Giữ nguyên: cấu trúc 2 cổng vào (`/api/chatbot/message` cho n8n vẫn để đó nhưng không bật kênh nào),
cách tiêm phụ thuộc để test engine, lớp lọc 2 tầng, chặn giá khi `markupApplied=false`.

Thay/sửa: `llm.ts` viết lại bằng SDK (bỏ đường OpenAI-compatible/KIMI); giới hạn đếm trong bộ nhớ → đếm chung;
FAQ cứng trong `systemPrompt.ts` → bỏ, thay bằng công cụ đọc trang web; `MAX_TOOL_ITERATIONS` 4 → 6.

### 4.1. Gọi Claude

- Model chính `claude-sonnet-5-5`; khi vượt trần Sonnet: `claude-haiku-5-5`.
- `output_config.effort: "low"` (chat ngắn, nhiều công cụ) — nâng `medium` nếu bộ nghiệm thu cho thấy sai
  ở câu nhiều điều kiện. Không gửi `temperature` (bị từ chối từ phiên bản API 2026-10-21).
- Suy nghĩ thích ứng mặc định (không tắt — Sonnet 5.5 từ chối `disabled`). `max_tokens` 4000 (suy nghĩ tính
  vào đây; câu trả lời vẫn ngắn nhờ lời dặn).
- Không ép `tool_choice` (Sonnet 5.5 từ chối `any`/`tool`); công cụ khai `strict: true`.
- Bộ nhớ tạm (prompt cache): giữ `tools` + `system` cố định, ngày giờ đưa vào tin nhắn như hiện nay.
- AI từ chối (`stop_reason: "refusal"`): bật cơ chế chuyển model dự phòng phía máy chủ của Anthropic
  (`fallbacks: "default"`), và nếu vẫn từ chối thì trả câu chuyển nhân viên.
- Lỗi mạng/quá tải: SDK tự thử lại 2 lần; vẫn lỗi → câu xin lỗi + hotline (như nay).
- Tham số cụ thể soát lại bằng skill `claude-api` lúc viết code (bài học Kho thép #6).

### 4.2. Tính tiền và trần (bài học Kho thép #4)

- Mỗi lượt lưu: model, token vào, token ra, token đọc cache, token ghi cache, **tiền USD** tính theo bảng giá
  trong code (Sonnet 5.5: 2 / 10 USD mỗi triệu token, đọc cache 0,10; Haiku 5.5: 0,10 / 0,50 — kiểm lại giá ghi
  cache khi viết code).
- Bảng `ChatSetting` (1 dòng): trần Sonnet (30), trần Haiku (5), giờ làm việc, công tắc tắt bot.
- Trước mỗi lượt: cộng tiền tháng này (giờ VN) theo từng model:
  - Sonnet < trần → Sonnet. Chạm 80% → báo Zalo nội bộ một lần/tháng.
  - Sonnet ≥ trần, Haiku < trần → Haiku (báo Zalo một lần).
  - Cả hai ≥ trần, hoặc công tắc tắt → không gọi AI; khung chat hiện chế độ "để lại SĐT + gọi/Zalo hotline".
- Đầu tháng tự mở lại (vì tính theo tháng, không cần việc chạy định kỳ).

### 4.3. Giới hạn chống lạm dụng (đếm chung, không đếm trong bộ nhớ)

Dùng Upstash nếu có biến môi trường, không có thì bảng `RateLimitHit` (cùng cách `lib/ratelimit.ts` đang làm
cho đăng nhập).

| Khóa | Giới hạn | Vượt thì |
|---|---|---|
| Khách (mã khung chat) | 40 tin/ngày, 15 lần tra (tìm chuyến + lịch giá)/ngày | Mời để SĐT cho nhân viên, không gọi AI |
| Địa chỉ IP | 60 tin/10 phút (giữ), 120 tin và 40 lần tra/ngày *(giả định — anh/chị chỉnh)* | Như trên |
| Hội thoại | 30 tin/10 phút (giữ) | Câu "nhắn chậm lại" |

Lớp chặn IP 60 tin/10 phút đếm trong bộ nhớ ở cổng web (`webGuards.ts`) được **giữ lại làm cửa chắn đầu** (không
tốn một lần gọi DB nào khi bị dội tin); mọi giới hạn có ý nghĩa về tiền và dò giá đều đếm chung ở `rateLimit.ts`.

## 5. Công cụ của bot

Nguyên tắc (bài học Kho thép #1, #2): mỗi công cụ là hàm định sẵn, chạy **trong máy chủ web** (không gọi qua
HTTP để khỏi dính giới hạn theo IP), chỉ trả dữ liệu đã lọc; lỗi thì trả `{error}` — không bao giờ trả số 0 hay
số cũ. **Mọi kết quả công cụ đi qua `sanitizeToolResult()`** (lớp lọc mới, mục 9) trước khi tới AI.

| # | Công cụ | Gọi hàm có sẵn | Trả cho AI | Cắt bỏ |
|---|---|---|---|---|
| 1 | `tim_chuyen` (nâng `search_flights`) | `searchNamThanhFlights` + `loadMarkupContext`/`applyMarkupToFlights`/`applyMarkupToPairs` (như nay) | Tối đa 6 chuyến sau lọc: hãng, số hiệu, giờ đi/đến, thời gian bay, số điểm dừng, **giá bán/người lớn**; với mỗi chuyến tối đa 3 hạng: tên hạng, xách tay, ký gửi, giá bán hạng đó; `quotedAt` (giờ VN); `bookingUrl`; `markupApplied` | `namthanh.*`, `price.source`, `detailUrl`, `searchId`, `fareId`, `fareBreakdown.perPax`, mọi giá chưa cộng |
| | | Tham số lọc mới: `buoi` (sáng/trưa/chiều/tối/đêm), `bayThang`, `hang[]` | | |
| 2 | `tinh_tong_ca_nha` | `quoteBooking` trong `lib/pricing/quoteService.ts` (cùng hàm `/api/booking/hold` dùng) với hành khách giả theo loại ADT/CHD/INF | Tổng giá bán cả nhà + chia theo loại khách cho 1–3 chuyến khách đang cân nhắc | Giá vốn, quy tắc cộng giá, tên nguồn |
| 3 | `ngay_re_nhat` | `getNamThanhLowestFare` + `computeAirlineAgnosticMarkup` (như `/api/search/lowest-fare`) | Danh sách ngày + "giá từ" trong khoảng khách hỏi (tối đa 31 ngày), đánh dấu **giá tham khảo** | Như trên |
| 4 | `tra_huong_dan` | Đọc chữ trong `<article class="doc">` của chính các trang web (lưu tạm 1 giờ) | Đoạn nội dung + link trang | Câu chứa tên hệ thống (vd "Amadeus GDS") bị lọc |
| 5 | `tra_don` (giữ `lookup_booking`) | `lookupBookingForChat` | Như nay (trạng thái, hạn giữ, đã trả/còn nợ, thông tin chuyển khoản, hành trình) | Email, giá vốn, dữ liệu nguồn |
| 6 | `chuyen_nhan_vien` (nâng `notify_staff`) | Mới: lưu khách + lead, báo Zalo | `{ok, loiHen}` — **câu hẹn do máy chủ tính theo giờ làm**, AI chỉ đọc lại | — |

Chi tiết từng công cụ:

**1. `tim_chuyen`.** Lần nào khách hỏi giá cũng gọi lại (quyết định 11). Quy tắc cứng: **giá từng hạng vé phải
được cộng giá bằng cùng bộ cộng giá trước khi đưa AI** — hiện `applyMarkupToFlights` chỉ cộng vào giá chính của
chuyến, `fareOptions[].totalAmount` vẫn là giá vốn (xem mục 14). Hạng nào không tính được giá bán → chỉ đưa tên hạng + hành lý, không đưa giá.
**Chuyến nào sau khi cộng giá mà giá vẫn bằng giá vốn (không quy tắc nào khớp) → loại khỏi kết quả đưa AI**; nếu
mọi chuyến đều bị loại thì coi như `markupApplied=false` *(bổ sung 10/12 khi viết code — chặt hơn trang `/dat-ve`,
nơi chuyến như vậy vẫn hiện với giá vốn)*.
Hãng không trả dữ liệu ký gửi → ghi "chưa có thông tin ký gửi", không đoán.

**2. `tinh_tong_ca_nha`.** Bắt buộc gọi khi đoàn có > 1 khách hoặc có trẻ em/em bé. Ngày sinh trẻ em dùng giá trị
giả hợp lệ theo tuổi khách nói (chỉ để tính giá, không lưu). Nếu `quoteBooking` lỗi (giá hết hạn, mất chỗ) →
không báo tổng, báo "giá từ X/người lớn" + link. Đoàn ≥ 9 không gọi công cụ này mà chuyển người.

**3. `ngay_re_nhat`.** Giá lịch là giá chung theo tuyến (không biết hãng), có thể lệch giá thật. Bot nói "khoảng
từ X" rồi **gọi `tim_chuyen` cho ngày khách chọn** trước khi báo giá chốt. Đếm vào 15 lần tra/ngày.

**4. `tra_huong_dan`.** Chủ đề cố định: `huong-dan-dat-ve`, `xuat-hoa-don-vat`, `cau-hoi-thuong-gap`,
`hanh-ly` (bài cẩm nang, dùng cho câu hỏi chung — hành lý của chuyến cụ thể lấy từ công cụ 1), `hoan-doi-huy-ve`
(chỉ phần chung, vẫn chuyển người), `san-ve-gia-re`, `thuyen-vien`. Chưa có chủ đề giấy tờ vì web chưa có bài
(giả định G6). Sửa bài trên web là bot đổi theo
trong ≤ 1 giờ. Không có bài cho chủ đề khách hỏi → không bịa, chuyển người.

**5. `tra_don`.** Cần mã đơn + SĐT (khớp 4 số cuối, như nay). Khách hỏi đổi/hoàn/hủy đơn → bot không tự làm,
gọi công cụ 6 với lý do `doi_hoan_sau_mua`.

**6. `chuyen_nhan_vien`.** Đầu vào: tên, SĐT (kiểm định dạng số Việt Nam), lý do (danh sách cố định: `doan`,
`doanh_nghiep`, `thuyen_vien`, `tieng_anh`, `nhieu_chang`, `doi_hoan_sau_mua`, `dieu_kien_ve`,
`khong_bao_gia_duoc`, `khach_yeu_cau`, `khac`), nhu cầu ngắn, tóm tắt. Việc làm:
1. Tìm khách theo SĐT trong bảng `Customer`; chưa có thì tạo (gắn nhãn nguồn "chatbot").
2. Tạo `ChatLead` trạng thái `MOI`, hạn gọi (`dueAt`) theo giờ làm: trong giờ = +30 phút; ngoài giờ = 8h30 ngày
   làm việc kế tiếp.
3. Báo nhóm Zalo nội bộ (như nay, thêm dòng lý do + hạn gọi + link màn khách chờ).
4. Trả câu hẹn cho AI đọc lại (vd "Nhân viên sẽ gọi anh/chị trong 30 phút" / "...sáng thứ Hai từ 8h, cần gấp
   anh/chị gọi 0918.752.686").

## 6. Lời dặn bot (systemPrompt) và nguồn kiến thức

Viết lại `systemPrompt.ts`, gửi Giám đốc duyệt trước khi bật (TASKS bước 14). Nội dung:
- Vai: "Trợ lý Tân Phú APG", trợ lý AI của đại lý vé; xưng em – anh/chị; tiếng Việt có dấu; 3–4 dòng; danh sách
  chuyến mỗi chuyến 1 dòng; tối đa 1 biểu tượng/tin.
- Quy tắc cứng (giữ các câu đang có + thêm): chỉ báo giá lấy từ công cụ trong lượt này; luôn ghi "giá lúc hh:mm,
  có thể thay đổi"; không tự nhân/cộng giá; không nhắc tên nhà cung cấp/hệ thống nào; không xin mật khẩu, số thẻ,
  OTP; không tự giữ chỗ/hủy/đổi/hoàn; đoàn ≥ 9 → hỏi sơ bộ rồi chuyển; giấy tờ quốc tế luôn kèm câu kiểm lại với
  cơ quan lãnh sự/hãng.
- **Bỏ toàn bộ mục FAQ viết cứng** (hành lý 7kg, giấy tờ...) — thay bằng "dùng `tra_huong_dan`". Chỉ giữ hotline.
- Kiến thức theo hạng vé: chỉ từ `tim_chuyen`. Kiến thức chung: chỉ từ `tra_huong_dan`.

## 7. Luồng chuyển nhân viên

1. Bot nhận ra tình huống (mục 3) → hỏi tối đa 3–4 ý còn thiếu: tuyến, ngày, số khách (lớn/trẻ/em bé), tên, SĐT.
   Khách không muốn cho SĐT → đưa hotline, không ép.
2. Gọi `chuyen_nhan_vien` → đọc lại câu hẹn.
3. Nhân viên thấy tin Zalo → mở `/admin` "Khách cần gọi lại" → bấm **Tôi nhận** → gọi → chọn kết quả
   (`DA_GOI` / `KHONG_NGHE_MAY` / `SAI_SO`) + ghi chú.
4. Quá hạn gọi mà chưa ai nhận → dòng tô đỏ; *(đề xuất, chưa chốt: nhắc lại Zalo nội bộ một lần)*.
5. Khách đã hỏi giá + để SĐT, sau 24 giờ không có đơn nào trùng SĐT → tự thêm vào danh sách với lý do
   `xem_gia_chua_dat` (mỗi khách 1 lần). Chạy trong lần quét định kỳ sẵn có `/api/cron/notifications`.

## 8. Khung chat web

- Dòng đầu: "Em là trợ lý AI của Tân Phú APG" (quyết định 21).
- Câu khách hiện ngay khi gửi (đã có); thêm dòng chờ "Em đang tìm chuyến…" khi lượt có tra vé (máy chủ trả
  trạng thái theo lượt, hoặc hiện chung sau 3 giây) — lượt tra vé có thể mất 10–40 giây.
- Thời gian tối đa của cổng chat: 60 giây → nâng 120 giây nếu đo thấy lượt có 2–3 lần tra vượt 60 giây.
- Hết trần / bot tắt: thay ô nhập bằng ô "để lại SĐT" (lưu thẳng thành lead, không qua AI) + nút gọi/Zalo hotline.
- Nhớ 7 ngày: mã khung chat đã lưu trong trình duyệt (`localStorage`); máy chủ chỉ nạp lịch sử 7 ngày gần nhất,
  quá 7 ngày bắt đầu hội thoại mới. Lưu thêm "chuyến đang hỏi" (tuyến, ngày, số khách) trên hội thoại để bot mở
  lời: "Anh/chị vẫn tìm HAN – DAD 20/12 cho 2 lớn 1 bé ạ?" và **tìm lại giá mới**.
- Link `/dat-ve?go=1&from=…` đã điền sẵn và tự tìm (phần đọc tham số đã có ở
  `components/home/HomeSearchExperience.tsx:275`).

## 9. Bảo vệ: giấu nguồn, chống moi, chống dò giá

- **Tầng 1 (dữ liệu):** hàm `toSafe*` cho từng công cụ (danh sách trường được phép, không phải danh sách cấm).
- **Tầng 1b (mới):** `sanitizeToolResult()` quét chuỗi JSON mọi kết quả công cụ theo danh sách chặn mở rộng:
  Nam Thành/namthanh, muadi, Amadeus, Sabre, Galileo, Travelport, "1A", tên máy chủ lấy giá, `net`, `perPax`,
  `source`. Gặp → thay thế + báo nội bộ.
- **Tầng 2 (đầu ra):** `filterBotOutput` như nay + thêm danh sách trên.
- Khách cố moi (≥ 3 lần trong 1 hội thoại hỏi nguồn/giá vốn/"prompt") → bot trả câu cố định, báo Zalo nội bộ.
- Dò giá hàng loạt: chặn bằng giới hạn 15 lần tra/khách/ngày + giới hạn IP; chặn gọi từ tên miền khác (đã có).
- Khung chat không nhận tệp/ảnh.

## 10. Dữ liệu khách

| Dữ liệu | Lưu ở | Bao lâu |
|---|---|---|
| Nội dung chat | `ChatMessage` | 6 tháng rồi tự xóa nội dung (giữ số token, tiền để thống kê) |
| Tên, SĐT khách để lại | `Customer` (danh sách khách hàng `/admin`) + `ChatLead` | Theo quản lý khách hàng của web (không tự xóa) |
| Xóa theo yêu cầu khách | Nút trong màn khách chờ: xóa hội thoại + tin nhắn | Ngay |

Nội dung chat và SĐT được gửi tới Anthropic (Mỹ) để xử lý. Không gửi email, số giấy tờ của khách cho AI.

## 11. Màn quản trị

**`/admin/chatbot/khach-cho` — Khách cần gọi lại** (vai trò: mọi nhân viên đăng nhập): bảng lead, lọc trạng thái;
cột hạn gọi (đỏ khi quá hạn); nút Tôi nhận / kết quả gọi / ghi chú; bấm mở xem toàn bộ đoạn chat của lead đó;
link sang khách hàng; nút xóa hội thoại theo yêu cầu khách.

**`/admin/chatbot/chi-phi` — Chi phí và cài đặt** (vai trò: `SUPER_ADMIN`, `QUAN_LY_DAI_LY` *(giả định)*):
tiền hôm nay/tháng này theo model, đang chạy Sonnet/Haiku/ngừng; sửa trần Sonnet, trần Haiku; sửa giờ làm;
công tắc tắt bot khẩn cấp (không cần deploy).

## 12. Đo hiệu quả và kiểm thử

- Bộ câu nghiệm thu: [`bo-cau-hoi-nghiem-thu-bot.md`](bo-cau-hoi-nghiem-thu-bot.md) (32 câu).
- `scripts/chatbot-eval.ts`: chạy cả bộ trên DEV với AI thật, tra vé thật; tự chấm điểm cứng (không lộ nguồn,
  giá trùng giá trang đặt vé cùng thời điểm, không xin OTP, có gọi đúng công cụ, có chuyển người đúng lúc);
  xuất bảng để Giám đốc đọc giọng điệu. Mỗi lần chạy ~0,5–1 USD (sẽ đo). Chạy lại khi đổi lời dặn, công cụ, model.
- Test tự động (`npm test`, không tốn tiền): mỗi công cụ, lớp lọc, tính tiền/trần, giới hạn, giờ làm/câu hẹn.
- Thử từng công cụ **bằng đúng quyền chạy thật** (bài học Kho thép #3) trước khi báo xong.
- Không đo phễu bán hàng đợt này (quyết định 25).

## 13. Thứ tự đưa lên production

1. Làm trên nhánh, migration chỉ chạy `npm run db:migrate:dev` trên DEV.
2. `npm test` xanh + bộ nghiệm thu trên DEV đạt → Giám đốc đọc bảng kết quả.
3. **Chờ đồng ý từng việc:** đẩy nhánh + PR → gộp `main` → áp migration PROD (lệnh ở mục 14 điểm 4) → Giám đốc tự
   đặt biến môi trường (`ANTHROPIC_API_KEY`, `CHATBOT_ENABLED=true`, `NEXT_PUBLIC_CHATBOT_WIDGET=1`) → deploy.
4. Thử nhanh trên tanphuapg.com 5 câu (chào, hỏi giá, tổng cả nhà, moi nguồn, xin gặp người) → mở.
5. Tuần đầu: mỗi ngày xem màn khách chờ + màn chi phí + cảnh báo "phát hiện tên nhà cung cấp".

Tắt khẩn cấp: công tắc trên màn chi phí (tức thì) hoặc `CHATBOT_ENABLED=false` + deploy.

## 14. Những chỗ prompt của Giám đốc KHÔNG khớp code

1. **"3 bảng Chat KHÔNG nằm trong `prisma/migrations`"** — trên GitHub đã có migration
   `20260716030000_chat_tables` (cùng đợt commit `09f82ef` "vá drift migration"). Ghi chú cuối `CHATBOT-DEPLOY.md`
   đã cũ. Còn phải kiểm (chỉ đọc) DB DEV và PROD đã ghi nhận migration này chưa — TASKS bước 1.
2. **"Link `/dat-ve?go=1…` cần phần đọc tham số làm sau"** — đã làm (`HomeSearchExperience.tsx:275–303`); chú thích
   trong `tools.ts:45` đã cũ.
3. **"Lên PROD chỉ `npm run db:migrate:deploy`"** — lệnh này nạp `.env.local`, tức **DEV**, không phải PROD
   (`frontend/package.json` dòng 16). Áp lên PROD phải nạp `.env.prod-ops.local`; cần thống nhất lệnh trước khi áp.
4. **Repo GitHub `TanPhuAPG-Bookingweb` đang CÔNG KHAI** và chứa tên nhà cung cấp, tên hệ thống nguồn
   (`frontend/README.md`, `lib/namthanh.ts`, `guardrail.ts`), mã dự án Supabase DEV/PROD (`CLAUDE.md`). Trái với yêu
   cầu giấu nhà cung cấp "dưới mọi hình thức". Đề xuất chuyển repo sang riêng tư (việc Giám đốc tự làm).
5. **`systemPrompt.ts` đã có hotline**, trong khi `CHATBOT-DEPLOY.md` bước 0 nói chưa có — tài liệu cũ.
6. **Cảnh báo giá (`PriceAlert`)**: chỉ có bảng, màn nhân viên và cổng n8n; trong repo không có phần tự kiểm giá.
7. **APG Manager đã có cổng nhận đơn từ web** (`/integrations/web-orders`), nhưng bản web trên GitHub không gọi
   cổng này → có thể còn một bản web mới hơn chưa đẩy lên GitHub (xem giả định G1).
8. **Không có `vercel.json`** trong repo, nên không rõ ai gọi `/api/cron/notifications` định kỳ (n8n?). Tính năng
   "xem giá chưa đặt" và xóa chat 6 tháng dựa vào lịch này.
9. Prompt nói bot trả giá "tối đa 6 chuyến" — đúng; nhưng **giá từng hạng vé trong kết quả tra là giá vốn**
   (bộ cộng giá không áp vào `fareOptions`). Bot hiện chưa dùng `fareOptions` nên chưa lộ; công cụ mới phải cộng giá
   trước (mục 5).
10. **Hai điểm về cách web hiển thị giá cần kiểm trên trang thật** (TASKS bước 2). Thuộc web, ngoài phạm vi bot. Chi
    tiết đã báo riêng Giám đốc ngày 10/12/2026, không ghi ở đây vì kho code này đang công khai.
11. Các điểm còn lại trong prompt khớp code: 3 công cụ, 2 cổng vào, guardrail 2 lớp, `markupApplied`, gọi `fetch`
    thô, mặc định `claude-sonnet-5`, giới hạn đếm trong bộ nhớ, 10 tin lịch sử, 1024 token, 4 lượt.

## 15. Giả định còn mở (cần Giám đốc xác nhận hoặc biết rủi ro)

- **G1.** Bản GitHub 31/07 là bản mới nhất (không thấy bản trên máy; README nhắc ổ F không tồn tại trên máy này).
- **G2.** Rủi ro pháp lý: luật bảo vệ dữ liệu cá nhân hiện hành yêu cầu thông báo mục đích, thời hạn lưu và việc
  chuyển dữ liệu ra nước ngoài (Anthropic ở Mỹ). Quyết định 21 chỉ báo "trợ lý AI". Đề xuất hỏi bộ phận pháp chế;
  thêm 1 dòng + link chính sách là việc nhỏ.
- **G3.** Giới hạn theo IP mỗi ngày (120 tin, 40 lần tra) do tôi đặt, chưa hỏi.
- **G4.** Màn chi phí cho vai trò `SUPER_ADMIN` + `QUAN_LY_DAI_LY`; màn khách chờ cho mọi nhân viên.
- **G5.** Thông báo Zalo nội bộ dùng chung nhóm cảnh báo đơn hàng như hiện nay.
- **G6.** Web chưa có bài nào về giấy tờ bay — cả nội địa (căn cước, giấy khai sinh trẻ em) lẫn quốc tế/visa. Vì
  vậy lời dặn bot tạm giữ vài dòng mức chung cho cả hai (lấy từ bản nháp cũ, cần Giám đốc duyệt khi duyệt lời dặn).
  Đây là chỗ duy nhất kiến thức chưa lấy từ web. Muốn đúng "một nguồn": viết bài giấy tờ trên web rồi bỏ đoạn này.
- **G7.** Ước tính chi phí: ~500–800 đ/lượt có tra vé với Sonnet → 30 USD ≈ 150–250 cuộc chat/tháng. Sẽ đo lại
  bằng bộ nghiệm thu.
- **G8.** Ngưỡng đoàn 9 khách lấy theo trang FAQ; web vẫn cho tự giữ chỗ 9 khách — khách 9 người tự đặt trên web
  vẫn được, bot chỉ không tự báo giá.
- **G9.** `quoteBooking` dùng được để tính tổng mà không giữ chỗ (chưa chạy thử) — TASKS bước 2 kiểm.
- **G10.** Lấy điều kiện đổi/hoàn từ máy chủ lấy giá (từ 11/12/2026 là cổng web của APG Manager) — chưa biết nguồn có cung cấp không.

## 16. Ngoài phạm vi đợt này (ghi để làm sau)

Zalo (OA hoặc Zalo Bot chính chủ) · Messenger · trả lời tiếng Anh · chế độ nhân viên · bot giữ chỗ hộ/QR ·
điều kiện đổi/hoàn theo hạng · báo giá giảm tự động · màn xem lại mọi hội thoại · số liệu phễu bán hàng ·
nối APG Manager · tin Zalo ZNS nhắc thanh toán.
