# Hướng dẫn bật việc chạy định kỳ cho web đặt vé (bằng n8n)

Soạn 14/12/2026 (việc 32 trong [`TASKS.md`](TASKS.md)). Giám đốc tự làm, tự nhập mã bí mật. Không dán mã vào chat.

## Vì sao cần
Trên production hiện chưa có gì gọi địa chỉ `/api/cron/notifications`. Vì vậy:
- email nhắc khách thanh toán (2 giờ và 30 phút trước hạn giữ chỗ) không được gửi;
- nhân viên không nhận cảnh báo đơn sắp hết hạn giữ chỗ / đơn đã trả tiền mà quá 30 phút chưa xuất vé;
- đơn hết hạn không được chuyển trạng thái, trạng thái đặt chỗ không được đồng bộ với nguồn vé.

Gói Vercel Hobby chỉ chạy lịch mỗi ngày một lần, nên dùng n8n (đã có sẵn) gọi 10 phút một lần.

## Mỗi lần chạy làm gì
1. Chuyển đơn quá hạn giữ chỗ sang "hết hạn".
2. Hỏi nguồn vé trạng thái các đơn đang mở (mỗi lần chạy có gọi máy chủ giá `api.tanphuapg.com`).
3. Tạo cảnh báo cho nhân viên: đơn sắp hết hạn, đơn đã trả tiền quá 30 phút chưa xuất.
4. Gửi các tin đang chờ (email nhắc khách...). Tin nhắc của đơn không còn giữ chỗ sẽ tự bị hủy, không gửi nhầm.
5. Xóa nội dung chat của bot quá 6 tháng.

## Bước 0 — Kiểm trước một lần (chỉ đọc, không sửa gì)
Vì việc này chưa chạy lần nào trên production, lần chạy đầu có thể đẩy ra nhiều cảnh báo cho nhân viên về các đơn cũ.
Vào Supabase → dự án PROD (`scwpkgbuibexhefjzngg`) → SQL Editor, dán và bấm Run:

```sql
select status, count(*) from "NotificationJob" group by status;
select status, count(*) from "Booking" where status in ('HELD', 'PAID') group by status;
```

Nếu có nhiều đơn `PAID` cũ (đã xuất vé ngoài hệ thống nhưng chưa đổi trạng thái), nên báo nhân viên trước rằng
lần đầu sẽ có một loạt cảnh báo, hoặc nhờ Claude xem kết quả trước khi bật.

## Bước 1 — Tạo mã bí mật
Tạo một chuỗi ngẫu nhiên khoảng 40 ký tự (chữ và số, không dấu cách), ví dụ bằng trình tạo mật khẩu của điện thoại
hoặc trình quản lý mật khẩu. Lưu vào trình quản lý mật khẩu với tên `CRON_SECRET web đặt vé`.

## Bước 2 — Đặt mã trên Vercel (đụng production)
1. Vào vercel.com, tài khoản mới, dự án `tan-phu-apg-bookingweb`.
2. Settings → Environment Variables → Add New.
3. Key: `CRON_SECRET` · Value: dán mã ở bước 1 · Environment: chỉ tích **Production** → Save.
4. Deployments → bản đang chạy (Production) → nút ba chấm → **Redeploy** (biến mới chỉ có hiệu lực sau khi dựng lại).

## Bước 3 — Tạo quy trình trên n8n
1. n8n → Create Workflow, đặt tên `Web đặt vé — việc định kỳ`.
2. Thêm nút **Schedule Trigger**: Trigger Interval = Minutes, Minutes Between Triggers = `10`.
3. Thêm nút **HTTP Request** nối sau:
   - Method: `GET`
   - URL: `https://www.tanphuapg.com/api/cron/notifications`
   - Authentication: Generic Credential Type → **Header Auth** → Create New Credential:
     Name = `Authorization`, Value = `Bearer ` + mã ở bước 1 (có một dấu cách sau chữ Bearer).
     Mã nằm trong Credential của n8n, không gõ thẳng vào nút.
   - Options → Timeout: `300000`.
4. Bấm **Execute Workflow** một lần để thử (xem bước 4), đạt rồi mới bật **Active**.

## Bước 4 — Kiểm tra
- Đạt: nút HTTP Request trả về một khối có các dòng như `claimed`, `sent`, `cancelled`, `expiredOrderCount`.
- Báo `401 UNAUTHORIZED`: mã trên n8n khác mã trên Vercel, thiếu chữ `Bearer `, hoặc chưa Redeploy ở bước 2.
- Báo lỗi hết giờ: chạy lại một lần; nếu lặp lại, chụp màn hình gửi Claude.

## Tắt khi cần
Trên n8n bấm tắt **Active** của quy trình. Không cần sửa gì trên Vercel.
