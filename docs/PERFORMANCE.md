# Kế hoạch cải thiện hiệu năng

## Đã làm trong v0.11.0 (bản máy tính)

| Việc | Trạng thái |
|---|---|
| 1.1 pdf.js chạy trong Web Worker (cả bản 1 file mở bằng `file://`, đã thử trên Chrome); môi trường chặn Worker thì tự chạy trên luồng chính | ✅ |
| 1.2 Thumbnail: trang đang nhìn thấy vẽ trước; trang đã cuộn qua thì huỷ khỏi hàng đợi; tối đa 2 việc cùng lúc | ✅ |
| 1.3 Thumbnail nhanh cho trang scan: lấy thẳng JPEG gốc, trình duyệt thu nhỏ khi giải mã | ✅ |
| 3.1 Lưới chỉ dựng lại thẻ trang có thay đổi; chọn trang chỉ đổi class | ✅ |
| 5.1 Tạo PDF / chuyển trang che đen thành ảnh: nhường luồng giao diện và hiện "trang i/n" | ✅ |
| `page.cleanup()` và giải phóng canvas sau khi vẽ | ✅ (một phần của 2.3) |
| Test hiệu năng `tests/perf.spec.js`, có ngưỡng, cùng script sinh file thử | ✅ |
| Giai đoạn 2 (bộ nhớ), 3.2–3.3, 4 | Chưa làm: không cần cho bản máy tính |

Kết quả đo (cùng máy, cùng file):

| Chỉ số | Trước | Sau |
|---|---|---|
| Scan 40 trang (77 MB): tác vụ dài nhất (giao diện đứng) | 14 468 ms | **~300 ms** |
| Scan: thumbnail đầu tiên | ~16 000 ms | **~0,9 s** |
| Scan: 20 thumbnail đầu | ~19 000 ms (26 000 ms nếu chỉ chuyển sang worker) | **~3,5 s** |
| Scan: heap của trang | 1 050 MB | **~170 MB** (phần giải mã ảnh nằm trong worker) |
| 1002 trang: bấm chọn một trang | ~100 ms | **~10 ms** |
| 1002 trang: lưu PDF | (chưa đo) | 0,84 s, tác vụ dài nhất 67 ms |

Còn lại: khoảng 300 ms lúc nhập file 77 MB, do sao chép dữ liệu file (đưa cho worker, kiểm tra mã hoá). Chấp nhận được với bản máy tính.

Chạy lại phép đo:

```
python3 tests/perf/make-fixtures.py
PERF=1 npx playwright test tests/perf.spec.js --project=desktop
```

---

Viết ngày 2026-11-29, cho phiên bản v0.10.7. Mọi con số dưới đây là **đo thật** chứ không phải ước đoán: chạy Playwright với Chrome headless trên máy chủ build (CPU nhanh). Điện thoại tầm trung chậm hơn khoảng 3–5 lần, nên vấn đề thấy ở đây sẽ nặng hơn trên iPhone hay Android.

## 1. Hiện trạng (đo được)

| Tình huống | Kết quả | Đánh giá |
|---|---|---|
| Khởi động bản 1 file (2,4 MB: JS 2,07 MB, CSS 350 KB, trong CSS có 320 KB phông nhúng) | DOMContentLoaded 0,8 s | Chấp nhận được |
| PDF chữ 204 trang (83 KB) | Nhập 0,2 s; bấm chọn trang ~100 ms; tác vụ dài nhất 267 ms; heap 22 MB | Ổn |
| **PDF scan 40 trang (77 MB, ảnh 300 dpi)** | Nhập 3,3 s; **giao diện đứng hình 13,2 s liền** (một tác vụ dài duy nhất); 10 thumbnail đầu mất 11,6 s; **heap 400 MB** | **Vấn đề chính** |
| Xoay 204 trang / lưu PDF 204 trang | 0,26 s / 0,24 s | Ổn |
| Lưu PDF scan 40 trang | 0,5 s | Ổn |

**Kết luận:** với PDF chữ thông thường, app đủ nhanh. Điểm nghẽn thật nằm ở **PDF nặng ảnh** (scan, ảnh chụp): app bị đơ, ngốn RAM, và trên điện thoại dễ bị trình duyệt tắt tab.

## 2. Nguyên nhân

1. **pdf.js chạy trên luồng giao diện.** Để bản 1 file mở được bằng `file://`, worker của pdf.js đang được nạp như một module thường (`core/pdfjs.js`). Hậu quả là đọc file, giải mã JPEG và vẽ trang đều chặn giao diện. Đây là nguyên nhân của 13 giây đứng hình.
2. **Thumbnail giải mã ảnh ở độ phân giải đầy đủ.** Mỗi trang scan có ảnh 2480×3508 được giải mã hết, chỉ để vẽ ra một ô cỡ 260 px.
3. **Giữ nhiều bản sao của file:**
   - `s.bytes` trong bộ nhớ
   - một bản `data.slice()` đưa cho pdf.js
   - một bản lưu vào IndexedDB (lịch sử phiên)
   - bản pdf-lib nạp lại khi xuất

   Thumbnail lại được giữ dạng chuỗi base64, nặng hơn khoảng 33% so với dữ liệu gốc.
4. **Lưới trang dựng lại toàn bộ (`innerHTML`) sau mọi thay đổi,** kể cả chỉ bấm chọn một trang. Với 204 trang vẫn ổn (~100 ms), nhưng thời gian tăng tuyến tính: với khoảng 1000 trang sẽ mất 0,5 s mỗi lần bấm.
5. **Các việc nặng khác cũng chạy trên luồng giao diện mà không nhường:** chuyển trang thành ảnh khi che đen (200 dpi), chụp form XFA, OCR (riêng OCR thì đã chạy trong worker).

## 3. Kế hoạch, theo thứ tự lợi ích / công sức

### Giai đoạn 1: hết đơ với file scan (ưu tiên cao nhất, khoảng 2–3 ngày)

| # | Việc | Lợi ích dự kiến | Rủi ro |
|---|---|---|---|
| 1.1 | **Chạy pdf.js trong Web Worker thật.** Bản PWA: worker là file riêng, service worker lưu lại. Bản 1 file: tạo Worker từ `Blob` chứa mã worker nhúng sẵn; nếu môi trường chặn (iframe sandbox, `about:srcdoc`) thì tự quay về chạy trên luồng chính như hiện nay. | Đọc file và giải mã ảnh ra khỏi luồng giao diện. Ước tính tác vụ dài giảm từ 13 s xuống dưới 200 ms. | Lỗi "fake worker" cũ. Cần test cả `file://`, iframe, Safari. |
| 1.2 | **Hàng đợi thumbnail ưu tiên trang đang nhìn thấy:** bỏ việc của trang đã cuộn qua; tối đa 2 việc cùng lúc; nhường luồng giữa các trang (`scheduler.yield` / `setTimeout 0`). | Trang đang xem hiện trước; cuộn nhanh không bị "kẹt hàng". | Thấp |
| 1.3 | **Thumbnail nhanh cho trang chỉ có một ảnh** (trường hợp scan): lấy thẳng JPEG gốc rồi để trình duyệt giải mã sẵn ở cỡ nhỏ (`createImageBitmap(blob, { resizeWidth })`). Không qua pdf.js. | Mỗi thumbnail nhanh hơn khoảng 5–10 lần, ít RAM hơn. | Phải nhận diện đúng "trang = 1 ảnh phủ kín". Gặp trường hợp khác thì dùng lại pdf.js. |
| 1.4 | Thanh tiến trình khi nhập file lớn, và cảnh báo sớm trên điện thoại (đã có cảnh báo cho file > 80 MB). | Người dùng biết app đang làm việc chứ không phải bị treo. | Thấp |

**Đạt yêu cầu khi**, với file scan 40 trang trên máy build:
- Không có tác vụ dài nào quá 200 ms.
- Thumbnail đầu tiên hiện trong dưới 1 s.
- Bấm chọn trang vẫn phản hồi dưới 100 ms trong lúc thumbnail đang được vẽ.

### Giai đoạn 2: bộ nhớ (khoảng 1–2 ngày)

| # | Việc | Lợi ích dự kiến |
|---|---|---|
| 2.1 | **Chỉ giữ một bản sao file.** Chuyển (transfer) bytes sang worker thay vì sao chép; khi cần xuất thì lấy lại từ IndexedDB hoặc từ pdf.js (`getData()`). | Heap giảm khoảng 1–2 lần kích thước file |
| 2.2 | **Thumbnail dạng Blob URL hoặc `ImageBitmap`** thay cho chuỗi base64. Giải phóng (revoke) khi bị đẩy khỏi bộ đệm. Giới hạn bộ đệm theo **tổng số MB** thay vì số lượng. | Ít RAM hơn, nhất là ở chế độ thumbnail lớn (tới 2080 px) |
| 2.3 | Gọi `page.cleanup()` sau khi vẽ xong mỗi trang; giải phóng canvas tạm (`width = 0`) ở mọi chỗ. | Tránh rò rỉ bộ nhớ khi làm việc lâu |
| 2.4 | Lưu lịch sử phiên theo kiểu "chỉ ghi bytes khi file mới hoặc đã đổi", không sao chép lại mỗi lần tự lưu. Hiện đã có `blobKey`; cần kiểm tra lại với file 77 MB. | Bớt các đợt khựng khi tự lưu |

**Đạt yêu cầu khi:** heap dưới 2× kích thước file. Hiện tại là khoảng 5×.

### Giai đoạn 3: lưới trang mượt với rất nhiều trang (khoảng 1–2 ngày)

| # | Việc | Lợi ích dự kiến |
|---|---|---|
| 3.1 | **Chỉ cập nhật phần thay đổi.** Bấm chọn trang thì chỉ đổi class `sel`; xoay hay sửa thì chỉ dựng lại thẻ đó; chỉ khi đổi thứ tự hoặc thêm/xoá trang mới dựng lại cả lưới. | Bấm chọn: từ O(số trang) xuống O(1) |
| 3.2 | `content-visibility: auto` cho thẻ trang, để trình duyệt bỏ qua phần ngoài màn hình. | Cuộn và bố cục nhanh hơn với hàng nghìn trang |
| 3.3 | (Chỉ làm nếu 3.1 và 3.2 chưa đủ) **ảo hoá lưới:** chỉ tạo DOM cho các hàng đang nhìn thấy, khi có trên ~500 trang. | Hiệu năng gần như không phụ thuộc số trang |

### Giai đoạn 4: khởi động và kích thước bản build (khoảng 1 ngày)

| # | Việc | Lợi ích dự kiến |
|---|---|---|
| 4.1 | Bản PWA: tách mã (code splitting). pdf-lib, các module so sánh, công thức hàng loạt, XFA, che thông tin chỉ nạp khi dùng; service worker lưu sẵn để vẫn chạy offline. | Mở app nhanh hơn trên điện thoại (ước tính parse JS giảm 30–40%) |
| 4.2 | Bản 1 file: vẫn phải chứa tất cả, nhưng có thể nén mã của các phần ít dùng rồi chỉ giải nén khi cần. | Khởi động nhanh hơn một chút; cân nhắc vì làm build phức tạp hơn |
| 4.3 | Phông: Inter chỉ nạp trên máy không phải Apple (hiện đã như vậy); kiểm tra Dancing Script chỉ nạp khi cần chữ viết tay. | Nhỏ |

### Giai đoạn 5: các việc nặng khác không chặn giao diện (khoảng 1–2 ngày)

| # | Việc |
|---|---|
| 5.1 | Chuyển trang thành ảnh khi che đen, chụp form XFA, xuất ảnh: xử lý từng trang, nhường luồng giữa các trang, có thanh tiến trình và nút huỷ. |
| 5.2 | Mở trình sửa trang: hiện ngay bản 120 dpi đã có trong bộ đệm, bản nét hơn vẽ sau (zoom đã làm theo cách này). |
| 5.3 | Undo/redo: đang lưu nguyên danh sách trang dạng JSON cho mỗi bước, tối đa 100 bước. Chỉ đổi sang lưu "phần khác nhau" nếu đo thấy chậm khi có hơn 1000 trang. Hiện chưa cần. |

## 4. Đo lường thường xuyên (làm cùng giai đoạn 1)

- Thêm `tests/perf.spec.js`, chạy riêng, không nằm trong test thường. Tự tạo file thử: PDF chữ 200 trang và PDF scan 40 trang, sinh bằng script, không đưa file 77 MB vào repo. Ghi lại các chỉ số:
  - thời gian nhập
  - tác vụ dài nhất
  - thời điểm thumbnail đầu tiên hiện ra
  - độ trễ khi bấm
  - heap
- Đặt **ngưỡng** cho từng chỉ số (bảng dưới), để test báo đỏ khi hiệu năng tụt.
- Chạy trên CI mỗi lần tạo tag phiên bản.
- Ít nhất một lần, đo tay trên iPhone và Android thật bằng Safari Web Inspector và Chrome remote debugging. Đây cũng là một mục trong ROADMAP.

| Chỉ số | Hiện tại | Mục tiêu |
|---|---|---|
| Tác vụ dài nhất (scan 40 trang) | 13 200 ms | < 200 ms |
| Thumbnail đầu tiên (scan) | ~3 300 ms | < 1 000 ms |
| Heap (scan 77 MB) | 400 MB | < 160 MB |
| Bấm chọn trang (204 trang) | ~100 ms | < 50 ms |
| Khởi động bản PWA | 0,8 s | < 0,6 s |

## 5. Thứ tự đề xuất

1. Giai đoạn 1 cùng phần đo lường (mục 4). Phần này giải quyết vấn đề thật mà người dùng gặp.
2. Giai đoạn 2. Quan trọng cho điện thoại, nơi trình duyệt có thể tắt tab khi hết RAM.
3. Giai đoạn 3 và 5. Chỉ cần khi người dùng thật sự làm việc với file rất nhiều trang.
4. Giai đoạn 4. Lợi ích nhỏ nhất với app đã cài sẵn.

Tổng cộng khoảng **6–10 ngày công**. Giai đoạn 1 đem lại phần lớn lợi ích thấy được.


## v0.19.0 — đo lại sau khi có trình xem, font sửa chữ (09/12/2026)

Máy build, Chrome headless, `PERF=1 npx playwright test tests/perf.spec.js --project=desktop` (số liệu dao động ±20 %).

| Chỉ số | v0.18.0 | v0.19.0 |
|---|---|---|
| Khởi động: DOMContentLoaded | 860 ms | 380 ms |
| Khởi động: tác vụ dài nhất (bản PWA) | 350–440 ms | 200–310 ms |
| CSS phải đọc lúc khởi động | 1,2 MB | 0,23 MB |
| Scan 40 trang / 77 MB: nạp xong | 2 940 ms | 740 ms |
| Scan 40 trang: thumbnail đầu tiên | 3 215 ms | 920 ms |
| Scan 40 trang: tác vụ dài nhất | 440 ms | 240 ms |
| Văn bản 204 trang: tác vụ dài nhất | 425 ms | 151 ms |
| Trình xem, scan 40 trang: mở lại sau khi sửa | 3 980 ms (có lúc hỏng hẳn) | 1 150 ms |

Đã làm:
- Font chỉ dùng cho vài chức năng (Dancing Script, 6 font thay thế khi sửa chữ) không nạp lúc khởi động (`core/lazyfonts.js`).
- Bản PWA: Tesseract.js và fontkit (≈ 0,8 MB mã) không còn nằm trong index.html; nạp khi chạy OCR lần đầu (`core/loadscript.js`, thư mục `ocr/`).
- Worker pdf.js khởi động khi trình duyệt rảnh (tạo Blob ~1 MB mã worker không còn chen vào lúc mở app).
- Đang ở trình xem: bàn trang ẩn hẳn, không vẽ thumbnail ngầm phía sau.
- Ảnh thu nhỏ trong trình xem dùng chung bộ thumbnail của bàn trang (trang scan có đường tắt giải mã JPEG nhỏ) thay vì bắt pdf.js vẽ lại cả trang.
- Mở lại trình xem khi bàn trang chưa đổi: dùng lại PDF đã dựng.
- "Phiên mới" / mở phiên trong Lịch sử: giải phóng file cũ (bộ nhớ, tài liệu pdf.js), trước đây giữ mãi.

Lưu ý khi đo: chờ bằng locator của Playwright trên trang có hàng nghìn phần tử tự nó tốn hàng trăm ms (máy đo bị tính vào); số "tác vụ dài nhất" của trình xem trong perf.spec.js vì thế cao hơn thực tế.
