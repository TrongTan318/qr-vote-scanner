# qr-vote-scanner

Trang web quét QR trên phiếu giấy để kiểm phiếu bình chọn "Mỗi lớp học là một hang đá" – Giáng Sinh 2026,
Giáo xứ Bình Thới – Xứ đoàn Thánh Pascal.

- Frontend: HTML/CSS/JS thuần, không cần build (`web/`).
- Backend: Google Apps Script gắn vào Google Sheet (`apps-script/`).
- Đăng nhập bằng tên + 1 PIN chung (PIN nằm trong Script Properties, không nằm trong code).

## Cấu trúc thư mục

```
qr-vote-scanner/
├─ apps-script/
│  ├─ Code.gs            # API: quét, sửa, hủy, tra cứu, đếm, nhập online, nạp bảng ghép, xuất
│  └─ appsscript.json    # múi giờ Asia/Ho_Chi_Minh, chạy dạng web app
├─ web/                  # đưa nguyên thư mục này lên Netlify / GitHub Pages
│  ├─ index.html         # trang quét (điện thoại)
│  ├─ app.js             # logic: camera, hàng đợi chưa lưu, sửa/hủy, nhập/xuất
│  ├─ style.css
│  ├─ config.js          # CHỈ sửa API_URL ở đây
│  └─ tao-bang-ghep.html # công cụ đọc QR trong PDF → CSV Mã vote–Số seri (máy tính)
├─ tests/
│  ├─ run-tests.js       # kiểm thử logic Code.gs trên Sheet giả lập (node)
│  ├─ gas-mock.js        # giả lập SpreadsheetApp, LockService, ...
│  ├─ dev-server.js      # chạy thử toàn bộ trên máy tính, dữ liệu giả
│  └─ qr-gia.html        # in QR giả để thử tải 5 điện thoại (chỉ dùng bản Sheet thử)
├─ docs/
│  ├─ HUONG-DAN.md       # hướng dẫn từng bước
│  └─ KIEM-THU.md        # danh sách kiểm thử + trạng thái
└─ .gitignore            # chặn .xlsx/.pdf/.csv (dữ liệu bí mật)
```

Bắt đầu: đọc [docs/HUONG-DAN.md](docs/HUONG-DAN.md).
