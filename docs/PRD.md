# PRD — Web đặt vé Tân Phú APG

Tạo 10/12/2026 theo quy tắc 6 file nền tảng. Repo trước đó chưa có PRD; file này chỉ tóm tắt và dẫn link,
không viết lại tài liệu đã có.

## Mục tiêu
Web tanphuapg.com cho khách tự tìm, giữ chỗ và thanh toán vé máy bay của đại lý Tân Phú APG (HTX Vận tải ô tô
Tân Phú); nhân viên quản lý đơn, khách, cộng giá trong `/admin`.

## Người dùng
- Khách lẻ, gia đình đặt vé trên web (chưa truyền thông rộng — hiện chủ yếu nội bộ dùng, 12/2026).
- Nhân viên phòng vé, quản lý đại lý, kế toán (vai trò `SUPER_ADMIN`, `QUAN_LY_DAI_LY`, `NHAN_VIEN_BAN`, `KE_TOAN`).

## Tính năng chính (đã có)
Tìm vé một chiều/khứ hồi, lịch giá rẻ theo ngày, giữ chỗ, thanh toán QR (SePay), mua thêm hành lý, tra cứu đơn,
trang cẩm nang/FAQ, `/admin` (đơn, khách hàng, cộng giá, báo giá, cảnh báo giá, phễu, thông báo).
Chi tiết từng phần: `frontend/docs/` (admin, SePay, hiệu năng, triển khai).

## Đang làm: Trợ lý tư vấn vé (chatbot v3)
Xem [`thiet-ke-bot-tu-van-ve.md`](thiet-ke-bot-tu-van-ve.md) mục 1–3 (mục tiêu, khách, phạm vi, tiêu chí thành công).

## Ngoài phạm vi (chatbot)
Xem [`thiet-ke-bot-tu-van-ve.md`](thiet-ke-bot-tu-van-ve.md) mục 16.

## Tiêu chí hoàn thành (chatbot)
Qua bộ [`bo-cau-hoi-nghiem-thu-bot.md`](bo-cau-hoi-nghiem-thu-bot.md) (≥ 90%, nhóm An toàn 100%), tiền AI không vượt
35 USD/tháng, 0 lần lộ nguồn.
