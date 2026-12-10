# DESIGN — Web đặt vé Tân Phú APG

Tạo 10/12/2026. Repo chưa có tài liệu giao diện riêng; nguồn thật là mã CSS, file này chỉ chỉ đường.

## Bảng màu
Biến `--apg-*` trong `frontend/app/globals.css` (vd `--apg-aviation-navy` cho đầu khung chat,
`--apg-link #0a74c0`, `--apg-text-primary #1d1d1f`, `--apg-success #248a3d`). Admin dùng `--apg-admin-*`
(skin APG Manager, `frontend/app/admin/openfly.css`).

## Typography / Component dùng chung
- Trang nội dung dùng `components/landing/LandingShell` + `<article class="doc">` (chatbot đọc phần này).
- Khung chat: `components/chat/ChatWidget.tsx` (380×560, góc phải dưới, nạp lười khi bấm).
- CSS trang chủ gói trong `.lp`; đầu trang dùng mẫu `.apgx-topnav` (xem `CLAUDE.md`).

## Nguyên tắc UI cho chatbot (đã chốt 10/12/2026)
- Dòng đầu "Em là trợ lý AI của Tân Phú APG".
- Câu khách hiện ngay; dòng chờ "Em đang tìm chuyến…" khi tra vé.
- Trả lời 3–4 dòng, mỗi chuyến 1 dòng, tối đa 1 biểu tượng, không markdown rườm rà.
- Bot tắt/hết trần: ô để lại SĐT + nút gọi/Zalo hotline 0918.752.686, không để trang chết.
- Màn admin mới theo skin admin hiện có (bảng, nút, màu `--apg-admin-*`), không thêm thư viện giao diện.
