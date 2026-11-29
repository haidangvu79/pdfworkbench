# Roadmap

Thứ tự ưu tiên dựa theo nhu cầu người dùng: nén là tính năng dùng nhiều nhất, tiếp theo là ký và chuyển đổi.

## Tiếp theo
- [ ] **Nén PDF:** nén lại các ảnh JPEG nhúng trong PDF; thêm chế độ "nén mạnh" bằng cách chuyển trang thành ảnh.
- [ ] **Điền form PDF (AcroForm)** và flatten.
- [ ] **Lớp phủ dạng chữ, ô che trắng, highlight, con dấu** ("Payé", "Copie conforme"), dùng lại hệ lớp phủ đã có.
- [ ] **Đánh số trang, watermark.**

## Sau đó
- [ ] **Tự phát hiện và che thông tin nhạy cảm** (IBAN, numéro de sécurité sociale, email, số điện thoại), rồi chuyển trang thành ảnh để xoá thật.
- [ ] **So sánh 2 phiên bản PDF.**
- [ ] **Tách thông minh:** theo trang trắng, bookmark, mã QR, hoặc mẫu chữ.
- [ ] **"Công thức" xử lý hàng loạt** cho nhiều file.
- [ ] **Bản 1 file có OCR** (nhúng sẵn bộ nhận dạng, khoảng 12–15 MB).

## Kỹ thuật
- [ ] **Tách bộ khung chung cho hệ 1001 app:** i18n, cài đặt, hộp thoại, lịch sử, PWA. Đặt namespace cho localStorage và IndexedDB theo từng app.
- [ ] **Chuyển pdf.js sang Web Worker,** có cách dự phòng cho môi trường chặn Worker.
- [ ] **Test trên iPhone và Android thật**, đặc biệt việc lưu qua Chia sẻ và giới hạn bộ nhớ.

## Cân nhắc
- **AI chạy trên máy** (tóm tắt, phân loại): mô hình nặng, điện thoại khó chạy được.
- **Chữ ký số PAdES:** muốn có giá trị pháp lý cao theo eIDAS thì cần chứng thư "qualifié".
- **PDF → Word:** chất lượng sẽ kém nếu không có server.
