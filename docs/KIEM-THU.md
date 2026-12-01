# Danh sách kiểm thử

Ký hiệu cột **Đã thử**:
- ✅ **GL**: đã chạy tự động trên Sheet **giả lập** (`node tests/run-tests.js` và server `tests/dev-server.js`) ngày 01/12/2026.
- ⬜ **Thật**: **chưa** thử trên Google Sheet và Apps Script thật, hay trên điện thoại thật. Bạn cần tự làm và đánh dấu.

> Giả lập kiểm tra được **logic** (quy tắc ưu tiên, trùng, sửa, hủy, gửi lại). Giả lập **không** kiểm tra được: camera điện thoại, tốc độ và độ ổn định của Apps Script thật, nhiều máy gửi **đồng thời** thật, quyền truy cập của bản deploy.

## A. Bảng ghép từ PDF

| # | Trường hợp | Cách làm | Kết quả mong đợi | Đã thử |
|---|---|---|---|---|
| A1 | Đọc 8 phiếu mẫu | `tao-bang-ghep.html` + `TEST.pdf` + Excel | Đọc 8 QR, seri 0033–0040. Mã QR = mã in. 0 trùng, 0 thiếu, 0 seri lạ | ✅ GL (trình duyệt trên máy tính) |
| A2 | Ghép đúng seri khi phiếu xếp 2 cột | như A1 | 3 cách kiểm tra (vị trí QR, vị trí mã in, thứ tự chữ PDF) cùng khớp | ✅ GL |
| A3 | PDF đầy đủ 2.000 phiếu | Chọn tất cả PDF + Excel | Đếm đủ, xem danh sách "seri thiếu" | ⬜ Thật (chưa có file) |
| A4 | Nạp CSV có mã trùng / xung đột | Tab Quản lý → Nạp bảng ghép | Báo dòng lỗi, không ghi đè mã cũ | ✅ GL · ⬜ Thật |

## B. Quét phiếu (mỗi trường hợp thử trên điện thoại thật)

| # | Trường hợp | Cách làm | Kết quả mong đợi | Đã thử |
|---|---|---|---|---|
| B1 | Phiếu hợp lệ | Chọn "Bao đồng 3", quét phiếu 0034 | 🟩 ĐÃ GHI. Sheet: Đã dùng, giờ `HH:mm dd/MM/yyyy`, Bình chọn cho = ⭐️Mái Ấm Belem⭐️, Nguồn Offline, Người quét | ✅ GL · ⬜ Thật |
| B2 | Quét trùng | Máy khác quét lại 0034 cho lớp khác | 🟨 ĐÃ QUÉT TRƯỚC ĐÓ: lớp, người, giờ cũ. Sheet không đổi | ✅ GL · ⬜ Thật |
| B3 | Camera không đọc lặp | Giữ yên phiếu trước camera 10 giây | Chỉ 1 kết quả, không bíp liên tục | ⬜ Thật |
| B4 | Mã sai | Gõ tay `ZZZZZ` | 🟥 MÃ KHÔNG TỒN TẠI. Lịch sử có dòng "Mã không tồn tại" | ✅ GL · ⬜ Thật |
| B5 | Nhập tay | Gõ mã chữ thường, có khoảng trắng | Vẫn nhận đúng | ✅ GL · ⬜ Thật |
| B6 | Mất mạng | Bật chế độ máy bay, quét 2 phiếu | 🟪 CHƯA LƯU, danh sách "Chưa lưu (2)", Sheet không có | ✅ GL · ⬜ Thật |
| B7 | Gửi lại | Tắt chế độ máy bay → Gửi lại tất cả | 🟩 cho cả 2. Lịch sử chỉ 1 dòng "Quét giấy" cho mỗi phiếu | ✅ GL · ⬜ Thật |
| B8 | Mất mạng **sau khi** server đã ghi | Quét rồi tắt mạng thật nhanh (khó tạo); hoặc tin vào test tự động | Gửi lại báo "đã ghi từ lần gửi trước", không tính trùng | ✅ GL (test `retry`) · ⬜ Thật |
| B9 | Âm báo / rung | Quét OK, trùng, sai | 3 kiểu âm khác nhau. Android rung, iPhone chỉ có âm | ⬜ Thật |
| B10 | Đổi lớp | Bấm Đổi lớp → Rước lễ 1, quét | Banner đổi, phiếu ghi cho Rước lễ 1 | ⬜ Thật |

## C. Ưu tiên giấy

| # | Trường hợp | Kết quả mong đợi | Đã thử |
|---|---|---|---|
| C1 | Phiếu đã vote online, sau đó quét giấy | Ghi theo giấy, cảnh báo "đã vote online cho …", cột "Online - …" lưu lựa chọn cũ, Lịch sử ghi rõ | ✅ GL · ⬜ Thật |
| C2 | Quét giấy rồi nhập file online (online chọn lớp khác) | Giữ giấy, "Giữ kết quả giấy: n" trong báo cáo | ✅ GL · ⬜ Thật |
| C3 | Hủy phiếu giấy ở C1 | Khôi phục online: Nguồn Online, lớp và giờ online cũ | ✅ GL · ⬜ Thật |

## D. Sửa và hủy

| # | Trường hợp | Kết quả mong đợi | Đã thử |
|---|---|---|---|
| D1 | Sửa lớp phiếu giấy | Lớp và hang đá đổi. Lịch sử có người sửa, giờ, giá trị cũ và mới | ✅ GL · ⬜ Thật |
| D2 | Sửa phiếu chưa quét / phiếu online | Báo lỗi, không đổi | ✅ GL |
| D3 | Hủy phiếu giấy thường | Về "Chưa dùng". Sau đó quét lại được | ✅ GL · ⬜ Thật |

## E. Nhập/xuất

| # | Trường hợp | Kết quả mong đợi | Đã thử |
|---|---|---|---|
| E1 | Nhập file online lần đầu (2.000 phiếu) | Thêm 2000, cập nhật 51 (theo file 01/12). Không có tên lạ | ✅ GL (dữ liệu giả cùng định dạng) · ⬜ Thật với file thật |
| E2 | Nhập lại cùng file | Không đổi gì | ✅ GL |
| E3 | Xuất Excel | 3 sheet. Seri giữ số 0. Không có cột Mã vote | ✅ GL · ⬜ Thật (mở bằng Excel) |
| E4 | Bảng đếm | Tổng các lớp = tổng Đã dùng | ✅ GL · ⬜ Thật |

## F. Bảo mật

| # | Trường hợp | Kết quả mong đợi | Đã thử |
|---|---|---|---|
| F1 | Sai PIN | "Sai mã PIN", không vào được | ✅ GL · ⬜ Thật |
| F2 | Đổi PIN trong Script Properties khi đang dùng | Máy đang mở bị đăng xuất ở lần gửi kế tiếp | ⬜ Thật |
| F3 | Kiểm tra Git trước khi push | `git status` không có .xlsx/.pdf/.csv | ⬜ |

## G. Thử tải: 5 điện thoại quét cùng lúc trong 5 phút

**Nên làm trên BẢN SHEET THỬ** để không lẫn vào dữ liệu thật:
1. Trong Google Drive: chuột phải Sheet → **Tạo bản sao** (Apps Script được sao chép theo). Trong bản sao: chạy `setup`, đặt PIN, **Deploy** để có URL riêng.
2. Tạo một bản trang web thử trỏ tới URL đó. Ví dụ: một site Netlify thứ hai có `config.js` khác, hoặc tạm sửa `config.js` rồi trả lại sau khi thử.
3. Nạp danh sách phiếu: tab Quản lý → Nhập file online (dùng file Excel thật, chỉ là dữ liệu seri).
4. Mở `tests/qr-gia.html` trên máy tính, tạo QR giả seri 1–200, **Tải CSV mã giả**, rồi nạp CSV đó vào **bản thử**. In ra hoặc hiển thị trên màn hình.
5. Chia 5 xấp phiếu, ghi lại seri từng xấp. Ví dụ máy 1: 1–40 → Tiền Khai tâm; máy 2: 41–80 → Khai tâm 1; … **Cố ý** cho thêm 5 phiếu nằm ở 2 xấp (để thử trùng).
6. Bấm giờ, cả 5 người quét liên tục trong 5 phút. Trong lúc quét, một máy bật chế độ máy bay khoảng 30 giây rồi bấm Gửi lại.
7. **Đối chiếu:**
   - Bảng đếm từng lớp = số phiếu của xấp đó (phiếu trùng tính cho máy quét trước).
   - Tổng "Giấy" = số seri khác nhau đã quét.
   - Sheet `Lịch sử`: số dòng "Quét giấy" = tổng Giấy (gửi lại không sinh dòng thừa).
   - Không máy nào còn phiếu "Chưa lưu".
   - Ghi lại thời gian chờ trung bình mỗi lượt quét và số lần báo "Máy chủ đang bận".
8. Mô phỏng tuần tự 5 người × 400 lượt (gồm quét trùng và gửi lại) đã đạt: ✅ GL. **Đồng thời thật: ⬜ chưa thử.**
