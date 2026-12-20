# Roadmap

**Hướng đi (B, không thương mại):** công cụ PDF cho giấy tờ hành chính ở Pháp: xem, ký, điền form (kể cả CERFA / XFA), che thông tin, ghép, nén để nộp. Giao diện Việt / Pháp / Anh, chạy hoàn toàn trên máy, có bản một file HTML dùng offline.
Không theo đuổi những tính năng của phần mềm PDF chuyên nghiệp mà người dùng này ít cần: tạo form, ký số bằng chứng thư, OCR nâng cao, sửa bố cục tự do.

## Đang làm: lên 1.0.0
- [x] **1.0.0-beta.1 → beta.4:** chữ thật khi lưu, che đúng vùng, sửa chữ tại chỗ, tô sáng / ghi chú / chữ trong trình xem, tự lưu ra file, sửa lỗi thumbnail và lỗi lag.
- [x] **beta.5:** hướng dẫn cho người mới (tour nhanh, bảng Hướng dẫn, file mẫu), cảnh báo PDF có chữ ký số, màn hình Giới thiệu + giấy phép, Báo lỗi / góp ý.
- [ ] **Test trên Safari / iPhone và Firefox** theo [TEST-CHECKLIST.md](TEST-CHECKLIST.md). Phần này cần máy thật.
- [ ] **1–2 tuần cho bạn bè dùng thử:** chỉ sửa lỗi, theo thứ tự mất dữ liệu > sai kết quả > chậm > khó dùng.
- [ ] **1.0.0:** phát hành khi không còn lỗi nghiêm trọng trong khoảng một tuần.

## Sau 1.0 (chọn theo góp ý)
- [x] Sửa chữ theo đoạn (nhiều dòng).
- [x] Ghi chú hiện và sửa được cả trong chế độ Chỉnh sửa.
- [x] Tô sáng / chữ / ghi chú trong trình xem cho trang scan, trang ảnh và trang đã cắt lề.
- [x] Bản một file có OCR (nhúng bộ nhận dạng, `npm run build:ocr`).
- [x] Tách theo mã QR.
- [x] Đặt mật khẩu bảo vệ PDF khi xuất (AES-128).
- [x] Nâng cấp `pdfjs-dist` lên 4.10.38 (ES module worker).

## Đã có
Nén (giữ mã 2D-Doc), điền form AcroForm và XFA, ký (vẽ / gõ / chụp), chữ / ô che / tô sáng / con dấu, số trang, watermark, tự tìm và che thông tin nhạy cảm (xoá thật, chỉ đúng vùng), so sánh 2 bản, tách thông minh, công thức hàng loạt, PDF → Word, PDF ↔ ảnh, chụp giấy tờ, lịch sử phiên, PWA.

## Kỹ thuật
- [ ] **Tách bộ khung chung cho hệ 1001 app:** i18n, cài đặt, hộp thoại, lịch sử, PWA, hướng dẫn. Đặt namespace cho localStorage và IndexedDB theo từng app.
- [ ] **Chạy test tự động trên WebKit và Firefox** (Playwright), nếu môi trường CI tải được các trình duyệt này.
- [ ] Khoá CSP cho bản PWA.

## Cân nhắc, chưa làm
- **AI chạy trên máy** (tóm tắt, phân loại): mô hình nặng, điện thoại khó chạy được.
- **Chữ ký số PAdES:** muốn có giá trị pháp lý cao theo eIDAS thì cần chứng thư "qualifié". Ngoài phạm vi hướng B.
