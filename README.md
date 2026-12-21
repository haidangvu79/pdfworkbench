# PDF Workbench

Bộ công cụ PDF chạy **100% trên máy người dùng**, không tải file lên server. Có ba bản build từ cùng một mã nguồn: một file HTML gọn nhẹ (mở bằng `file://`, chạy offline), một file HTML tích hợp sẵn OCR offline (`build:ocr`, ~17 MB), hoặc PWA cài lên điện thoại và máy tính.

**Dùng ngay:** <https://haidangvu79.github.io/pdfworkbench/> (bản PWA, mở trên trình duyệt và cài được lên máy; file của bạn vẫn chỉ xử lý trên máy).

**Tải về (offline):** <https://github.com/haidangvu79/pdfworkbench/releases/latest> (bản 1 file HTML gọn nhẹ và bản 1 file HTML có sẵn OCR; tải về rồi mở trực tiếp bằng trình duyệt, không cần cài đặt, không cần mạng).

**Tính năng:**
- **Trang:** ghép, tách (kể cả tách thông minh theo trang trắng, theo mẫu chữ, theo mã QR, theo bookmark), sắp xếp, xoay, nhân bản.
- **Trình xem PDF:** mở 1 file là vào trình xem: cuộn liên tục, thu phóng (cả Ctrl + cuộn, 2 ngón), ảnh thu nhỏ + mục lục, chọn / sao chép chữ, tìm không phân biệt dấu, in, về bàn trang để sửa.
- **Sửa chữ có sẵn:** bấm vào chữ để gõ lại (từng dòng hoặc cả đoạn văn nhiều dòng), dùng đúng font của file (hoặc font cùng độ rộng chữ: Arimo ≈ Arial, Tinos ≈ Times, Carlito ≈ Calibri…), đúng cỡ, màu và vị trí.
- **Ký và chú thích:** ký tên (từ ảnh chụp hoặc vẽ tay, xử lý cho giống mực thật), ký tự động ("Lu et approuvé", "Fait à …, le …"), chú thích (chữ, tô sáng, ghi chú, vẽ tay, con dấu, che trắng).
- **Bảo mật:** che thông tin nhạy cảm (xoá thật khỏi file) và đặt mật khẩu bảo vệ PDF khi xuất (AES-128, tuỳ chọn quyền in / sao chép).
- **Số trang và watermark.**
- **Scan và OCR:** scan giấy tờ bằng camera; OCR tiếng Việt, Pháp, Anh và tìm kiếm không dấu.
- **So sánh 2 phiên bản PDF.**
- **Công thức xử lý hàng loạt.**
- **Chuyển đổi:** ảnh ↔ PDF; PDF → Word (.docx) với chữ sửa được (đoạn văn, cỡ chữ, đậm/nghiêng, 2 cột, hình) hoặc giữ nguyên hình trang.
- **Nén PDF:** theo mức, hoặc theo dung lượng tối đa.
- **Điền form PDF** (AcroForm và Adobe XFA), làm phẳng khi xuất.
- **Cắt lề, đổi khổ trang** (tự động hoặc thủ công; A4 hoặc Letter).
- **Form Adobe XFA** (LiveCycle): xem, điền, lưu lại dạng form Adobe, hoặc chuyển thành trang thường.
- **Khác:** lịch sử phiên làm việc; giao diện Anh, Pháp, Việt.

## Bắt đầu

```bash
npm install
npm run dev          # http://localhost:5173 — có hot reload
npm run build        # dist/pdf-workbench-v<phiên bản>.html       (1 file gọn, không OCR)
npm run build:ocr    # dist-ocr/pdf-workbench-ocr-v<phiên bản>.html (1 file có sẵn OCR offline, ~17 MB)
npm run build:pwa    # dist-pwa/  (PWA đầy đủ, có OCR) — đưa lên hosting tĩnh có HTTPS
npm run lint         # ESLint + kiểm tra khớp khoá i18n (en / fr / vi)
npm test             # test end-to-end bằng Playwright (tự build bản PWA và chạy server)
```

Yêu cầu: Node 20 trở lên (`.nvmrc`: 22). Lần đầu chạy test cần cài trình duyệt cho Playwright: `npx playwright install chromium` (hoặc đặt `PW_CHROME` trỏ tới Chrome có sẵn).

Với VS Code: mở thư mục này, cài các extension được gợi ý (ESLint, Playwright). `Ctrl+Shift+B` để chạy dev server; vào "Run and Debug" chọn **Debug app (Chrome)** để đặt breakpoint.

## Phát hành

- **Phiên bản:** sửa `"version"` trong `package.json`, ghi lại thay đổi vào `CHANGELOG.md`, rồi tạo tag `vX.Y.Z`.
- **GitHub Actions:**
  - `ci.yml`: chạy lint, build cả hai bản và chạy test cho mỗi lần push hoặc pull request. Bản build được đính kèm vào kết quả chạy (artifact).
  - `pages.yml`: tự deploy bản PWA lên **GitHub Pages** mỗi khi push lên `main`. Để bật: vào Settings → Pages → Source: *GitHub Actions*. Khi đó link app có dạng `https://<user>.github.io/<repo>/`.
- **Netlify:** vẫn dùng được, kéo thả thư mục `dist-pwa/` vào tab Deploys.

## Cài lên điện thoại

`dist-pwa/` gồm `index.html`, `sw.js` (service worker), `manifest.webmanifest` và các icon. Cần đưa lên một chỗ có **HTTPS**, vì service worker không chạy được với `file://`. Có 3 cách miễn phí:

- **GitHub Pages:** tạo repo, đưa nội dung `dist-pwa/` lên, vào Settings → Pages → chọn nhánh.
- **Cloudflare Pages:** Create project → Direct upload → kéo thư mục `dist-pwa`.
- **Netlify:** kéo thư mục `dist-pwa` vào app.netlify.com/drop.

Mở link trên điện thoại:

- **Android (Chrome):** bấm nút "Cài app" trên thanh trên cùng, hoặc vào menu ⋮ → "Cài đặt ứng dụng". App cài xong còn hiện trong danh sách "Chia sẻ" của Android: chia sẻ một file PDF từ app khác là file mở thẳng trong app.
- **iPhone (Safari):** bấm Chia sẻ → "Thêm vào MH chính". Lần đầu mở, app tự hiện hướng dẫn này một lần.

Cách app hoạt động sau khi cài:

- **Cập nhật và offline:** mở app khi có mạng thì luôn lấy bản mới nhất; khi mất mạng thì dùng bản đã lưu. Muốn phát hành bản mới, chỉ cần build lại rồi đưa lên đè thư mục cũ.
- **Riêng tư:** file vẫn xử lý 100% trên máy, không có gì được tải lên server.
- **Giao diện cảm ứng:**
  - Chạm để chọn trang, có thể chọn nhiều trang.
  - Nhấn giữ khoảng 0,35 giây rồi kéo để xếp lại; gần mép trên hoặc dưới thì bàn tự cuộn.
  - Chạm đúp để xem lớn.
  - Các công cụ nằm trong ngăn kéo, mở bằng nút "Công cụ".
- **Lưu file:** trên điện thoại có Web Share, app hỏi "Chia sẻ / Lưu vào Tệp" hoặc "Tải về".
- **Giới hạn bộ nhớ:** điện thoại chỉ giữ 250 thumbnail trong bộ nhớ, và app cảnh báo khi file lớn hơn 80 MB.

Sau khi đã `npm install` một lần, máy chỉ cần Node 20+ để build. Lệnh build không cần mạng.

## Giới hạn hiện tại

- **PDF có mật khẩu:** hỗ trợ đặt mật khẩu bảo vệ PDF khi xuất (mã hoá AES-128, tuỳ chọn quyền in / sao chép), nhập mật khẩu mở file (chỉ dùng một lần trong bộ nhớ, không lưu lại) và mở file có mật khẩu chủ sở hữu; các trang của file mã hoá khi mở lại được xuất dưới dạng ảnh (200 dpi), không chọn được chữ.
- **Chữ ký:** là chữ ký hình ảnh (giống ký tay rồi scan), không phải chữ ký số có chứng thư. Thư viện chữ ký chỉ giữ trong phiên làm việc trừ khi bật tuỳ chọn "Nhớ chữ ký của tôi trên máy này".
- **Nén:** chưa có nén lossless; với giới hạn dung lượng rất nhỏ (vd. 0,1 MB) trên trang có mã 2D-Doc / QR, app ưu tiên giữ mã đọc được nên có thể không đạt giới hạn.
- **Ảnh HEIC:** chỉ đọc được trên Safari.
- **Sửa chữ có sẵn:** sửa chữ tại chỗ (giữ nguyên font gốc) áp dụng khi ký tự mới đã có trong font của file và bật "Xoá hẳn chữ cũ"; các trường hợp còn lại (kể cả chế độ sửa cả đoạn văn nhiều dòng) dùng chữ thật (Arimo / Tinos / Cousine, có tiếng Việt) hoặc ảnh (font lấy từ file / từ máy). Chỉ hỗ trợ chữ nằm ngang trên trang chưa xoay.
- **PDF → Word:** bảng ra dạng dòng có tab (chưa thành bảng Word); chú thích / chữ ký thêm trong app không được đưa vào; trang scan cần chạy OCR trước, không thì thành ảnh. Không giống hệt bản gốc như các công cụ thương mại.
- **Hiệu năng:** pdf.js chạy trong Web Worker riêng (dự phòng chạy trên luồng chính nếu môi trường chặn Worker); với file vài trăm trang trên thiết bị yếu, giao diện có thể hơi chậm lúc dựng thumbnail.
- **Lưu file:** tải file về chỉ hoạt động khi mở bằng trình duyệt thật. Khung preview trong các ứng dụng khác thường chặn việc này.

## Cho người dùng mới

App có sẵn hướng dẫn: tour nhanh tự chạy lần đầu (màn hình bắt đầu, bàn trang, trình xem), bảng **Hướng dẫn** (menu ⋯ hoặc phím F1) có các thẻ theo việc cần làm, và **file mẫu** để tập. Menu ⋯ còn có **Báo lỗi / góp ý** (tạo sẵn thông tin kỹ thuật, không kèm nội dung file) và **Giới thiệu** (phiên bản, quyền riêng tư, giấy phép). Đặt email nhận báo lỗi trong `src/config.js` (`REPORT_EMAIL`).

## Tài liệu

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): cấu trúc mã nguồn, cách thêm tool, quy ước i18n, ghi chú kỹ thuật.
- [docs/ROADMAP.md](docs/ROADMAP.md): hướng đi và các việc dự kiến làm tiếp.
- [docs/TEST-CHECKLIST.md](docs/TEST-CHECKLIST.md): danh sách kiểm tra trên máy thật (Safari / iPhone / Firefox) cho người test.
- [CHANGELOG.md](CHANGELOG.md): lịch sử các phiên bản.
- [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md): giấy phép của các thư viện và font đi kèm.

## Giấy phép

Mã nguồn phát hành theo giấy phép [MIT](LICENSE). Các thư viện và font bên thứ ba có giấy phép riêng, xem [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
