# Hướng dẫn cài đặt và sử dụng – Trang quét phiếu bình chọn

Sự kiện: Giáo xứ Bình Thới – Xứ đoàn Thánh Pascal – "Mỗi lớp học là một hang đá", Giáng Sinh 2026.

Hệ thống gồm 3 phần, đều miễn phí, không cần server riêng:

| Phần | Nằm ở đâu | Vai trò |
|---|---|---|
| **Google Sheet** | Google Drive của bạn | Lưu dữ liệu. Tải về `.xlsx` bất cứ lúc nào |
| **Apps Script** (`apps-script/Code.gs`) | Gắn vào Sheet | "Backend": kiểm tra PIN, ghi lần lượt bằng LockService |
| **Trang web** (`web/`) | GitHub Pages hoặc Netlify (HTTPS) | Điện thoại mở trang này để quét |

---

## 1. Cấu trúc Google Sheet

Hàm `setup()` tự tạo 4 sheet sau. Mọi cột đều để định dạng **văn bản**, nên seri `0033` không mất số 0 và giờ không bị đổi thành ngày.

**`Tất cả phiếu`**: mỗi dòng là 1 phiếu.

| Cột | Ý nghĩa |
|---|---|
| STT, Số seri, Trạng thái, Lô, Thời điểm dùng, Bình chọn cho | Giống file Excel hiện có. "Bình chọn cho" = **tên hang đá**, để cộng chung với dữ liệu online |
| Lớp | Tên lớp, suy ra từ hang đá |
| Người quét | Tên người đã quét phiếu giấy |
| Nguồn | `Offline` (phiếu giấy) / `Online` |
| Online - Bình chọn cho, Online - Thời điểm | Lựa chọn online của phiếu đã bị phiếu giấy thay thế. Dùng để khôi phục khi hủy phiếu giấy |

**`Mã vote`**: bảng ghép (**bí mật**). Cột: Mã vote, Số seri, Ngày nạp, Nguồn nạp.

**`Lớp`**: Lớp, Tên hang đá. `setup()` nạp sẵn 13 lớp. Muốn đổi tên thì sửa trực tiếp ở đây.
> Đã so với giaoxubinhthoi.click: cả 13 tên khớp. Trên web, "Mái Ấm Belem" có thể dùng biến thể ngôi sao ⭐ hơi khác. Code đã chuẩn hóa khi so tên, nên hai dạng vẫn được cộng chung.

**`Lịch sử`**: Thời gian, Người, Thao tác, Số seri, Giá trị cũ, Giá trị mới, Ghi chú, Mã yêu cầu. Ghi lại mọi lượt quét, sửa, hủy, nhập file và mã sai.

### Quy tắc ưu tiên (đã cài trong code)
- Phiếu đã vote online, sau đó quét giấy → ghi theo **giấy**, lựa chọn online được lưu vào cột "Online - …" và vào Lịch sử.
- Đã quét giấy, sau đó nhập file online → **giữ giấy**, chỉ cập nhật cột "Online - …".
- Quét giấy lần hai → **không ghi đè**, báo lớp, người và giờ đã quét. Muốn đổi thì bấm **Sửa**.
- Hủy phiếu giấy từng ghi đè online → **khôi phục** lựa chọn online.
- File online ghi một phiếu là "Chưa dùng" trong khi Sheet đang ghi phiếu đó là Online "Đã dùng" → trả về "Chưa dùng". Phần xem trước luôn hiện số dòng bị ảnh hưởng. Luôn nhập file online **mới nhất**.

---

## 2. Tạo Sheet và Apps Script

1. Vào <https://sheets.new> để tạo bảng tính trống, rồi đặt tên, ví dụ `Kiểm phiếu Hang đá 2026`.
2. Menu **Tiện ích mở rộng → Apps Script**.
3. Trong trình soạn thảo Apps Script:
   - Mở file `Code.gs`, xóa hết nội dung, rồi dán toàn bộ nội dung file [`apps-script/Code.gs`](../apps-script/Code.gs).
   - Bấm ⚙ **Cài đặt dự án**, tích **"Hiển thị tệp kê khai appsscript.json trong trình chỉnh sửa"**. Quay lại **Trình chỉnh sửa**, mở `appsscript.json` rồi dán nội dung file [`apps-script/appsscript.json`](../apps-script/appsscript.json).
   - Bấm 💾 **Lưu** (Ctrl+S).
4. **Chạy `setup`:** ở thanh trên cùng chọn hàm `setup`, rồi bấm **Chạy**.
   - Lần đầu Google hỏi quyền: **Xem xét quyền → chọn tài khoản → Nâng cao → Đi tới … (không an toàn) → Cho phép**. Đây là script của chính bạn.
   - Quay lại Sheet: phải có 4 sheet `Tất cả phiếu`, `Mã vote`, `Lớp`, `Lịch sử`.

## 3. Đặt PIN

1. Trong Apps Script, vào ⚙ **Cài đặt dự án**, kéo xuống **Thuộc tính tập lệnh**, rồi bấm **Thêm thuộc tính tập lệnh**.
2. **Thuộc tính:** `PIN`. **Giá trị:** mã PIN bạn chọn (nên từ 6 chữ số). Bấm **Lưu**.
3. PIN chỉ nằm ở đây. Không ghi PIN vào code, vào GitHub hay nhóm chat. Báo PIN cho người quét bằng lời hoặc tin nhắn riêng.
4. Muốn đổi PIN thì sửa giá trị này. Có hiệu lực ngay, không cần deploy lại.
5. Sai PIN quá 30 lần trong 5 phút thì server tạm khóa đăng nhập 5 phút, để chống đoán PIN.

## 4. Deploy Apps Script (tạo API)

1. Trong Apps Script, bấm **Triển khai → Tùy chọn triển khai mới**.
2. Bấm ⚙ cạnh "Chọn loại" và chọn **Ứng dụng web**.
3. Điền:
   - Mô tả: `v1`
   - **Thực thi dưới dạng: Tôi** (tài khoản của bạn)
   - **Người có quyền truy cập: Bất kỳ ai**. Bắt buộc, vì điện thoại gọi API không cần đăng nhập Google. PIN vẫn bảo vệ mọi yêu cầu.
4. Bấm **Triển khai**, rồi sao chép **URL ứng dụng web** (dạng `https://script.google.com/macros/s/…/exec`).
5. Kiểm tra: mở URL đó trên trình duyệt, phải thấy dòng `QR Vote Scanner API đang chạy.`

### Cập nhật code bằng clasp (đã cài trên máy này)
Dự án đã nối với script qua file `.clasp.json` ở thư mục gốc (file này không đưa lên Git). Sau khi sửa `apps-script/Code.gs`, chạy lệnh sau để đẩy code lên trình soạn thảo Apps Script:
```powershell
clasp push
```
Sau đó vẫn phải tạo **phiên bản mới** cho bản triển khai thì điện thoại mới dùng code mới. Có thể làm bằng tay (mục bên dưới), hoặc dùng clasp:

Lệnh liệt kê các bản deploy để lấy mã bản deploy (dạng `AKfycb…`, dòng có `@1`, `@2`…):
```powershell
clasp deployments
```
Lệnh cập nhật **đúng bản deploy đó** lên code mới, giữ nguyên URL `/exec` (thay `<MA_DEPLOY>` bằng mã vừa lấy):
```powershell
clasp deploy -i <MA_DEPLOY> --description "cap nhat"
```
Không chạy `clasp deploy` mà thiếu `-i`, vì như vậy sẽ tạo bản deploy mới với URL khác.

### Cập nhật phiên bản Apps Script (khi sửa `Code.gs`)
**Triển khai → Quản lý các bản triển khai → ✎ (Chỉnh sửa) → Phiên bản: "Phiên bản mới" → Triển khai.**
Làm theo cách này thì URL **giữ nguyên**. Nếu bấm "Tùy chọn triển khai mới" thì sẽ ra URL khác, và phải sửa lại `config.js`.

## 5. Cấu hình và đưa trang web lên mạng

1. Mở [`web/config.js`](../web/config.js), thay `DAN_URL_APPS_SCRIPT_VAO_DAY` bằng URL ở bước 4, rồi lưu.
   URL này không phải bí mật, vì không có PIN thì không làm gì được.
2. Camera điện thoại **chỉ chạy trên HTTPS**. Chọn **một** trong hai cách:

### Cách A – Netlify Drop (dễ nhất, không cần Git)
1. Vào <https://app.netlify.com/drop> và đăng nhập (miễn phí).
2. Kéo **cả thư mục `web`** thả vào trang. Bạn sẽ nhận link `https://ten-ngau-nhien.netlify.app`.
3. Khi cập nhật: vào site đó → **Deploys** → kéo thả thư mục `web` mới.

### Cách B – GitHub Pages
Mở terminal trong VS Code (**Terminal → New Terminal**) tại thư mục `qr-vote-scanner`:

Lệnh khởi tạo Git cho dự án (chỉ chạy một lần):
```powershell
git init
```
Kiểm tra trước khi commit: lệnh này liệt kê các file sẽ đưa lên. Danh sách **không được** có `.xlsx`, `.pdf`, `.csv`:
```powershell
git add . ; git status
```
```powershell
git commit -m "Trang quet phieu binh chon"
```
Trên github.com, tạo repo mới, ví dụ `qr-vote-scanner` (Public, vì GitHub Pages miễn phí cần Public). Sau đó:
```powershell
git branch -M main ; git remote add origin https://github.com/<ten-ban>/qr-vote-scanner.git ; git push -u origin main
```
Trên GitHub, vào **Settings → Pages → Source: Deploy from a branch → Branch `main`, thư mục `/ (root)` → Save**.
Trang quét sẽ ở `https://<ten-ban>.github.io/qr-vote-scanner/web/`.
Khi cập nhật: chạy `git add . ; git commit -m "..." ; git push`. Khoảng 1 phút sau trang tự cập nhật.

> Repo chỉ chứa code. `.gitignore` đã chặn `.xlsx/.pdf/.csv`. PIN nằm trong Script Properties, bảng mã nằm trong Google Sheet.

## 6. Nạp dữ liệu

### 6.1 Nạp danh sách 2.000 phiếu và bình chọn online
1. Mở trang quét trên máy tính, đăng nhập, vào tab **Quản lý → Nhập file online**.
2. Chọn file xuất từ web bình chọn (ví dụ `danh-sach-phieu-tat-ca-….xlsx`).
3. Đọc phần **Xem trước**. Lần đầu sẽ là "Seri mới thêm: 2000, Cập nhật online: 51". Kiểm tra dòng "Tên hang đá không khớp" phải trống. Sau đó bấm **Xác nhận nhập**.
4. Nhập lại bao nhiêu lần cũng được: ghép theo seri, không tạo trùng, không đụng phiếu giấy.

### 6.2 Tạo bảng ghép Mã vote – Số seri từ PDF
1. Trên **máy tính**, mở `https://…/tao-bang-ghep.html` (cùng chỗ với trang quét).
2. Chọn các file PDF in phiếu (bản đầy đủ có QR và seri), rồi chọn thêm file Excel danh sách phiếu để đối chiếu.
3. Bấm **Đọc QR** và đọc phần **Kiểm tra**: mã trùng, seri trùng, seri thiếu, seri không có trong Excel, mã in khác mã QR. Dòng lỗi **không** được đưa vào CSV.
4. Bấm **Tải file CSV bảng ghép**. Lưu file vào nơi an toàn, không đưa lên GitHub hay nhóm chat.
5. Mỗi lần chọn file, công cụ chỉ ghép các phiếu có trong file đó, không tự suy đoán mã. Cuống seri phải nằm **bên phải** phiếu như mẫu hiện tại. Nếu đổi mẫu phiếu, hãy thử lại với một file nhỏ trước.

### 6.3 Nạp bảng ghép lên Sheet
1. Vào tab **Quản lý → Nạp bảng ghép**, rồi chọn file CSV.
2. Đọc phần **Kiểm tra**. Mã đã có và giống hệt sẽ được bỏ qua. Dòng **xung đột** (mã đã gắn seri khác) **không bao giờ ghi đè**.
3. Bấm **Xác nhận nạp**.
4. **Mã mới sau này:** tạo CSV mới bằng công cụ, rồi nạp thêm như trên. Kết quả đã quét không bị ảnh hưởng.
5. Nếu nhận bảng ghép từ người quản lý web: chỉ cần file `.csv` hoặc `.xlsx` có 2 cột `Mã vote` và `Số seri`.

> Nếu sửa tay sheet `Mã vote` hay sắp xếp lại sheet `Tất cả phiếu`, server tự xóa cache (trigger `onEdit`). Có thể chạy thêm hàm `clearCaches` trong Apps Script cho chắc.

## 7. Sử dụng ngày sự kiện

1. Mỗi người mở link trang quét trên điện thoại (nên dùng Chrome trên Android, Safari trên iPhone), nhập **tên** và **PIN**.
2. **Chọn lớp**. Tên lớp và tên hang đá luôn hiện chữ lớn ở đầu màn hình.
3. Bấm **Bật camera** và cho phép quyền camera. Đưa từng phiếu vào khung. Mỗi phiếu có âm báo, và rung trên Android (iPhone không hỗ trợ rung từ web).
   - 🟩 **ĐÃ GHI**: server đã xác nhận.
   - 🟨 **ĐÃ QUÉT TRƯỚC ĐÓ**: kèm lớp, người, giờ. Có nút Sửa / Hủy.
   - 🟥 **MÃ KHÔNG TỒN TẠI** / **SERI CHƯA CÓ**: để riêng phiếu đó ra, báo người quản lý.
   - 🟪 **CHƯA LƯU**: mất mạng. Phiếu nằm trong danh sách "Chưa lưu". Bấm **Gửi lại tất cả** khi có mạng. Trang cũng tự gửi lại mỗi 20 giây. Gửi lại không bị tính trùng.
4. Camera không đọc lại phiếu vừa quét trong 60 giây. Phiếu bị nhòe thì gõ mã vote vào ô **Nhập mã vote bằng tay**.
5. Sang lớp khác thì bấm **Đổi lớp**.
6. Tab **Bảng đếm** hiện số phiếu theo lớp (Giấy / Online / Tổng).
7. **Kết thúc:** nhập file online mới nhất một lần nữa (phiếu giấy vẫn được ưu tiên), rồi vào **Quản lý → Tải file Excel**. Có thể tải thêm từ Google Sheet: **Tệp → Tải xuống → .xlsx** (bản này có cả sheet `Mã vote` nên phải giữ kín).

## 8. Chạy thử trên máy tính (không cần Google)

Có server giả lập để thử giao diện. Server chạy chính `Code.gs` trên Sheet giả, dùng mã giả `T0001`–`T0200`.

Đặt một PIN thử chỉ dùng cho máy này (không dùng PIN thật), rồi chạy:
```powershell
$env:DEV_PIN="mot-ma-thu-bat-ky"; node tests/dev-server.js
```
Mở <http://localhost:8766>, đăng nhập bằng PIN thử, rồi gõ `T0005` vào ô nhập tay. Dừng bằng Ctrl+C.

Chạy bộ kiểm thử logic backend:
```powershell
node tests/run-tests.js
```

## 9. Giới hạn cần biết
- Apps Script miễn phí xử lý được khoảng 1–2 lượt quét mỗi giây khi xếp hàng qua LockService. Với 5 người quét liên tục thì đủ, nhưng mỗi lượt quét mất khoảng 1–3 giây mới có kết quả. **Phải thử thật với 5 điện thoại trước ngày sự kiện** (xem `KIEM-THU.md`).
- Nếu server bận quá 25 giây, trang báo **CHƯA LƯU**. Bấm gửi lại là được, không bị trùng.
- Link mở trên điện thoại cần có mạng. Phiếu quét lúc mất mạng chỉ nằm trên điện thoại đó cho tới khi gửi lại thành công. **Không xóa dữ liệu trình duyệt và không dùng tab ẩn danh khi còn phiếu chưa lưu.**
