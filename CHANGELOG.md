# Changelog

Định dạng theo [Keep a Changelog](https://keepachangelog.com/), đánh số theo [SemVer](https://semver.org/).

## [Unreleased]

## [1.0.0-beta.8] - 2026-12-21
Công khai mã nguồn theo giấy phép MIT, sửa lỗi lưu Lịch sử phiên, đồng bộ icon & thanh công cụ và kiểm thử tự động trên Firefox / WebKit.
### Added
- **Giấy phép MIT** (`LICENSE`, `package.json`): mã nguồn công khai theo giấy phép MIT; màn hình Giới thiệu ghi "mã nguồn mở (giấy phép MIT)" thay cho "không thương mại" (en / fr / vi).
### Fixed
- **Lịch sử phiên: tránh tranh chấp khi bấm Phiên mới** (`src/core/history.js`): các lần gọi `saveSession()` được xếp hàng chạy tuần tự, không còn ghi đè lẫn nhau.
### Changed
- **README công khai** (`README.md`): thêm link dùng ngay bản PWA <https://haidangvu79.github.io/pdfworkbench/>, link tải bản 1 file HTML offline (thường và có OCR) tại <https://github.com/haidangvu79/pdfworkbench/releases/latest> và cập nhật mục Giấy phép.
- **`THIRD_PARTY_LICENSES.md`**: cập nhật `pdfjs-dist` 4.10.38, thêm `jsqr` 1.4.0 (Apache-2.0), ghi rõ Tesseract.js + fontkit + Noto Sans có trong cả bản PWA và bản 1 file có OCR (`build:ocr`).
- **Đồng bộ giao diện icon & thanh công cụ** (`index.html`, `src/style.css`, `src/ui/icons.js`, `src/ui/panel.js`, `src/ui/page-editor.js`): thống nhất bộ icon SVG đơn sắc, sắp xếp thanh công cụ thành lưới 4×4 theo nhóm, sửa bố cục thanh trên cùng ở màn hình 1024px và trình sửa trang trên điện thoại.
- **Tài liệu** (`README.md`, `docs/ROADMAP.md`): cập nhật đầy đủ các tính năng của `beta.7` (AES-128, tách QR, sửa chữ theo đoạn, bản 1 file OCR, Node ≥ 20) và trạng thái CSP.
### Tests
- Tách từ điển đa ngôn ngữ sang `src/core/i18n-dict.js` và tự động kiểm tra khớp khoá `en / fr / vi` trong `npm run lint` (`scripts/check-i18n.mjs`).
- **Test tự động trên Firefox và WebKit** (`playwright.config.js`, `.github/workflows/ci.yml`): thêm project Playwright `firefox` / `webkit`, lệnh `npm run test:cross` và job CI riêng chạy đa trình duyệt.
- Bỏ phụ thuộc lệnh `unzip` / `pdftotext` trong test: đọc ZIP bằng helper thuần JS `unzipEntries` (`tests/helpers.js`), đọc chữ PDF bằng helper `pageText` có sẵn; sửa thời gian chờ để test ổn định trên mọi trình duyệt.
- Hỗ trợ `PW_PORT` / `PW_REUSE=1` trong `playwright.config.js` và sửa đường dẫn fixture tương thích Windows (`fileURLToPath`).

## [1.0.0-beta.7] - 2026-12-20
Nâng cấp nhân đọc PDF `pdfjs-dist` 4.10, sửa chữ theo đoạn nhiều dòng, tách theo mã QR, mã hoá PDF AES-128 và bản 1 file HTML có sẵn OCR offline.
### Added
- **Sửa chữ theo đoạn nhiều dòng** (`ui/page-editor.js`, `core/textimg.js`): bật tuỳ chọn **Sửa cả đoạn văn** (hoặc giữ `Shift` + bấm) để gom các dòng cùng cột, tự động xuống dòng theo bề rộng khung (`wrapLines`), bấm `Ctrl+Enter` để áp dụng và lưu ra chữ vector thật.
- **Tách thông minh theo mã QR** (`core/qr.js`, `tools/split.js`): giải mã QR 100% offline bằng `jsqr` (kết hợp dò vùng mã 2D ở 250 dpi cho QR nhỏ), hỗ trợ lọc tiền tố tuỳ chọn và chế độ giữ trang đầu / bỏ tờ ngăn cách, tự đặt tên file theo nội dung QR.
- **Đặt mật khẩu bảo vệ PDF khi xuất** (`core/encrypt.js`, `tools/protect.js`): mã hoá chuẩn ISO 32000-1 V=4, R=4 (**AES-128-CBC / AESV2**) thuần JS (chạy cả trên `file://`), tuỳ chọn quyền in & sao chép, xoá ngay mật khẩu sau khi xuất và không bao giờ lưu vào máy.
- **Bản 1 file HTML tích hợp sẵn OCR offline** (`npm run build:ocr`, `vite.config.js`, `core/ocr.js`, `core/ocrtext.js`): nhúng toàn bộ Tesseract WASM, dữ liệu `vie/fra/eng`, `fontkit` và `NotoSans` qua `virtual:inline-ocr`, chạy OCR trực tiếp trên `file://` với 0 kết nối mạng (~17 MB; bản HTML thường vẫn giữ gọn ~4,6 MB).
### Changed
- **Nâng cấp `pdfjs-dist` từ `3.11.174` lên `4.10.38`** (`core/pdfjs.js`, `ui/viewer.js`): chuyển sang gói `legacy` ESM (`pdf.min.mjs`, `pdf.worker.min.mjs`, `pdf_viewer.mjs`), Module Web Worker và fallback main-thread bằng `import(blobUrl)` không dùng `eval`; cập nhật `engines.node >= 20` và giấy phép `src/licenses.txt`.
- **CI (`.github/workflows/ci.yml`)**: cài `poppler-utils` và `python3-pil` trên Ubuntu runner, build & kiểm thử thêm bản `dist-ocr/`, và đính kèm đủ 3 bản phát hành (HTML thường, HTML+OCR, PWA `.zip`) khi gắn tag Release.
### Tests
- Thêm `tests/roadmap-upgrades.spec.js` kiểm thử E2E cả sửa đoạn nhiều dòng, tách mã QR, mã hoá AES-128 + mở khoá ngược lại, và OCR offline trên giao thức `file://`.

## [1.0.0-beta.6] - 2026-12-20
Củng cố bảo mật, tương thích đa trình duyệt, giữ mục lục và mở rộng chú thích.
### Added
- **Mở PDF có mật khẩu người dùng** (`src/ui/password.js`, `openPdfWithPassword` trong `core/pdfjs.js`): hỏi mật khẩu khi mở file bị khoá (và khi mở lại từ Lịch sử), chỉ giữ trong RAM một lần và không bao giờ lưu mật khẩu.
- **Giữ mục lục (Bookmarks / `/Outlines`) và siêu dữ liệu cơ bản** khi xuất PDF không có che thông tin (`core/output.js`); tự động bỏ qua khi trang có che đen để tránh rò thông tin nhạy cảm.
- **Cảnh báo quyền riêng tư Lịch sử phiên khi che thông tin** (`tools/redact.js`, `ui/history.js`): nhắc khi bản gốc chưa che đang tự lưu trong IndexedDB, kèm nút 1 chạm bật **Phiên riêng tư**.
- **Tuỳ chọn ảnh hoá cưỡng bức trang có che đen** (`redact.forceRaster`, bảo mật tối đa) trong công cụ Che thông tin.
- **Ghi chú trong Trình sửa trang** (`ui/page-editor.js`, phím `N`): hiện, thêm, kéo di chuyển, sửa nội dung, sao chép/dán, xoá và hoàn tác/làm lại ghi chú ngay trong chế độ Chỉnh sửa.
- **Tô sáng, gõ chữ (`T`) và ghi chú (`N`) trong Trình xem cho mọi loại trang** (`ui/viewer-annot.js`): hỗ trợ trang ảnh, trang scan, XFA, trang trắng, trang đã cắt lề (`crop`) và đổi khổ (`fit`).
- **Khoá Content-Security-Policy (CSP)** cho bản PWA (`vite.config.js`), chặn hoàn toàn truy cập mạng ra tên miền ngoài.
- **Nén ảnh hỗ trợ thêm `/ICCBased` (RGB/Gray) và `/Indexed` (8-bit)** trong `core/compress.js`, giữ nguyên chữ chọn được cho nhiều file scan / PDF từ macOS và Word hơn.
### Fixed
- **Chặn rò rỉ mạng trong XFA (`rasterXfa`)**: chỉ cho phép `fetch` ảnh `blob:` nội bộ, gỡ bỏ các `<img src>` trỏ ra URL ngoài.
- **Sửa lỗi lệch chỉ số Unicode tổ hợp (NFD)** khi tìm kiếm (`tools/find.js`) và che từ khoá tuỳ chọn (`core/sensitive.js`) bằng `findFoldedRanges()`, đồng thời tìm đủ mọi lần xuất hiện trên cùng một dòng.
- **Sửa tách thông minh theo mẫu chữ (`tools/split.js`)**: giữ nguyên escape regex (`\D`, `\S`, `\W`…) khi bỏ dấu và báo lỗi đa ngôn ngữ khi cú pháp regex sai.
- **Sửa Công thức hàng loạt (`core/batch.js`)**: khử trùng tên file đầu ra trước khi nén `.zip` và giải phóng đầy đủ tài nguyên nguồn qua `releaseSource()`.
- **Sửa OCR trên trang đã xoay** (`core/ocr.js`, `core/ocrtext.js`, `core/autosign.js`, `core/pdf2word.js`): nhận dạng đúng hướng đang hiển thị trên bàn và ánh xạ chính xác lớp chữ ẩn / che thông tin / PDF → Word.
- **Sửa lỗi giải nén ZIP tên file tiếng Pháp / tiếng Việt trên macOS (`core/zip.js`)**: đặt `version made by = 0x0314` (UNIX + ZIP 2.0) kèm quyền `0644` để `unzip` trên macOS đọc đúng tên UTF-8.
- **Gia cố che nét vẽ vector (`core/redact.js`)**: tự động ảnh hoá khi đường cong Bezier kích thước nhỏ/vừa (chữ đã đổi thành nét vẽ / chữ ký vector) cắt ngang một phần ô che.
- **Giải phóng cache lớp chữ (`core/textlayer.js`)**: chuyển sang `WeakMap` theo `s.js` để tránh giữ RAM sau khi đóng file hoặc ghi lại form.
- **Tương thích Safari / iOS cũ (`src/style.css`)**: thêm `@supports not (color: light-dark(...))` fallback cho toàn bộ bảng màu sáng / tối.
- **Làm bền vững `share_target` của PWA (`pwa/sw.js`)**: lưu tạm file chia sẻ từ Android vào IndexedDB thay vì biến RAM.
- **Dự phòng worker không cần `eval` (`core/pdfjs.js`)**: nạp worker dự phòng qua `<script src="blob:">` để chạy ổn định dưới CSP nghiêm ngặt.
- **Đồng bộ tài liệu & ESLint**: cập nhật `README.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md` và mở rộng `eslint.config.js` cho `scripts/*.mjs`.
### Tests
- Thêm `tests/p2-security.spec.js`, `tests/p3-features.spec.js` và các ca mới trong `tests/split.spec.js`, `tests/batch.spec.js`.

## [1.0.0-beta.5] - 2026-12-17
Chuẩn bị cho nhiều người dùng hơn.
### Added
- **Hướng dẫn trực quan cho người mới** (`ui/guide.js`, `ui/guide-text.js`, 3 ngôn ngữ):
  - **Tour nhanh:** làm tối màn hình, khoanh sáng từng nút thật kèm thẻ giải thích (Tiếp / Trước / Bỏ qua, phím ← → Esc). Tự chạy một lần ở màn hình bắt đầu, bàn trang (lần đầu có file) và trình xem (lần đầu mở).
  - **Bảng Hướng dẫn** (menu ⋯ → Hướng dẫn, hoặc phím F1): 9 thẻ theo việc cần làm (xem / tô sáng, ký, điền form, che thông tin, sửa chữ, ghép / tách, nén, chụp giấy tờ, không mất việc). Các bước có "nút" vẽ giống nút thật; nút "Chỉ cho tôi trên màn hình" đưa tới đúng màn hình rồi chạy tour.
  - **File mẫu:** tạo ngay trên máy, gồm attestation có form để điền / ký và trang dữ liệu giả để thử che / tô sáng. Có link trên màn hình bắt đầu.
- **Cảnh báo PDF có chữ ký số:** báo khi mở; nhãn "Có chữ ký số" trong trình xem; nhắc lại khi lưu (bản lưu không còn chữ ký hợp lệ).
- **Giới thiệu** (menu ⋯): phiên bản, quyền riêng tư, chạy offline, bản thử nghiệm, văn bản giấy phép đầy đủ của các thành phần nhúng (`src/licenses.txt`, tạo bằng `scripts/gen-licenses.mjs`).
- **Báo lỗi / góp ý** (menu ⋯): ô mô tả + thông tin kỹ thuật tự thêm (phiên bản, trình duyệt, màn hình, số trang, loại / cỡ file, lỗi gần nhất), **không kèm tên hay nội dung file**; Sao chép hoặc mở trong ứng dụng email (`src/config.js` → `REPORT_EMAIL`).
- Tài liệu: `docs/ROADMAP.md` viết lại theo hướng B; `docs/TEST-CHECKLIST.md` (18 mục kiểm tra trên Safari / iPhone / Firefox).

## [1.0.0-beta.4] - 2026-12-16
### Fixed
- **Chuyển Xem ↔ Chỉnh sửa chậm sau khi sửa** (và file lưu ra phình to): khi dựng PDF, mỗi trang được chép riêng nên font / ảnh dùng chung bị nhân bản theo số trang (30 trang chung 1 ảnh: 0,19 MB → 5,4 MB; dựng 433 ms → 169 ms sau sửa). Nay các trang của cùng file được chép một lượt (dùng chung tài nguyên); trang bị che thông tin / sửa chữ tại chỗ vẫn có bản chép riêng. Bước dựng lại sau khi che cũng chép một lượt.
- File gốc được đọc (pdf-lib) một lần rồi giữ lại cho các lần dựng sau (mở trình xem, lưu, tự lưu ra file), không đọc lại cả file mỗi lần.

## [1.0.0-beta.3] - 2026-12-16
### Added
- **Chữ trong trình xem** (nút T / phím T): bấm vào trang rồi gõ — chữ hiện thẳng trên trang, 3 cỡ (nhỏ / vừa / lớn), 3 màu (đen / xanh / đỏ); bấm vào chữ để sửa / xoá, kéo để dời. Lưu ra là chữ thật trong PDF (có dấu tiếng Việt). Cũng sửa được trong trình sửa trang.
### Fixed
- **Ảnh thu nhỏ ở cột trái trình xem có thể trắng mãi**: bàn trang (bị ẩn sau trình xem) huỷ các thumbnail đang chờ mà trình xem cũng đang chờ. Nay đếm số nơi chờ mỗi thumbnail; thêm dự phòng: sau 2,5 s chưa có thì trình xem tự vẽ từ tài liệu đang xem; 1 trang vẽ quá 20 s không còn chặn cả hàng đợi.

## [1.0.0-beta.2] - 2026-12-16
Theo góp ý của người test.
### Added
- **Tô sáng + ghi chú ngay trong trình xem** (`ui/viewer-annot.js`):
  - Bôi đen chữ → nút nhanh **Tô sáng / Ghi chú / Sao chép** (cả trên điện thoại: giữ để bôi đen).
  - **Bút tô** (phím H, 4 màu): bôi là tô luôn; kéo khung trên chỗ không có chữ. Bấm vào chỗ đã tô → đổi màu / xoá.
  - **Ghi chú** (phím N): bấm vào trang để đặt, bấm biểu tượng để đọc / sửa / xoá, kéo để dời. Khi lưu, ghi chú thành **chú thích PDF thật** (mở được trong Acrobat, trình đọc của trình duyệt, điện thoại…).
  - Hiện ngay (vẽ chồng lên trang, không dựng lại PDF); Ctrl+Z / Ctrl+Y; in từ trình xem có cả phần tô. Dùng được trên trang PDF chưa cắt lề; trang khác: báo dùng Chỉnh sửa.
- **Tự lưu ra file** (menu ⋯ → Tự lưu ra file…, `ui/autofile.js`): chọn 1 file PDF trên máy một lần, sau mỗi lần sửa (ngừng tay ~3 s) app ghi đè bản mới nhất vào file đó; nút trạng thái trên thanh trên cùng ("đã lưu 23:41"). Mở lại phiên từ Lịch sử → đề nghị tiếp tục tự lưu vào file cũ. Chỉ Chrome / Edge trên máy tính (trình duyệt khác báo rõ).
### Changed
- Tự lưu phiên trong Lịch sử nhanh hơn (0,7 s sau thay đổi cuối thay vì 1,2 s); xin trình duyệt giữ dữ liệu lâu dài (`navigator.storage.persist`).
- Ghi chú có sẵn trong file PDF hiện thành ô màu trong trình xem (trước: biểu tượng hỏng). Thanh trình xem trên điện thoại gọn hơn.

## [1.0.0-beta.1] - 2026-12-16
Bản thử nghiệm đầu tiên cho người dùng ngoài (bạn bè test). Nội dung giống 0.25.0, chỉ đổi số phiên bản.

## [0.25.0] - 2026-12-16
### Changed
- **Tên file xuất theo tên file gốc + việc đã làm**: `hopdong-merged.pdf` (ghép nhiều file), `hopdong-extracted.pdf` (chỉ một phần trang), `hopdong-edited.pdf` (đủ trang nhưng đã sửa / xoay / đổi thứ tự), `hopdong-copy.pdf` (không đổi gì), `hopdong-compressed.pdf`, `hopdong-split.zip`, `hopdong-filled.pdf` (form đã điền), `hopdong.docx`. Tên gốc lấy từ file của trang đầu tiên. Ô "Tên file" vẫn dùng được: tự đặt tên thì dùng đúng tên đó.

## [0.24.0] - 2026-12-16
### Added
- **Sửa chữ tại chỗ** (`core/inplace.js`): đổi vài ký tự trong một dòng (vd. `12/04/1985` → `15/07/1985`) thì khi lưu, app thay thẳng mã ký tự trong nội dung PDF: **đúng font và cỡ chữ gốc** (cùng lệnh Tf), vẫn là chữ thật, phần còn lại của dòng không động tới, không thêm font / ảnh nào. Chỉ dùng ký tự mà font đó đã có trong file (đã xuất hiện ở đâu đó trong tài liệu) — chắc chắn font có hình chữ; font không nhúng (14 font chuẩn): mọi ký tự trong bảng mã. Đọc chữ qua ToUnicode / bảng mã; hỗ trợ font đơn giản và Type0 Identity-H (PDF in từ Chrome…).
- Kiểm tra lại ngay bằng pdf.js (chữ cũ / mới đọc đúng, ngoài chỗ sửa trang giống hệt). Không làm được (ký tự chưa có trong font, sửa cả dấu cách cũ, chữ dài / ngắn hơn mà phía sau có chữ đặt vị trí riêng…) → cách cũ: che dòng cũ + chữ mới bằng font giống nhất.
- Áp dụng khi "Xoá hẳn chữ cũ" đang bật (mặc định); tắt thì như trước (chỉ che).

## [0.23.0] - 2026-12-16
### Changed
- **Che thông tin chỉ đúng vùng**: trang có ô che đen (hoặc chữ sửa với "Xoá hẳn chữ cũ") **không còn bị biến cả trang thành ảnh**. App sửa thẳng nội dung trang (`core/redact.js`): bỏ từng ký tự nằm dưới ô che (chữ còn lại giữ nguyên vị trí), bỏ hình vẽ nằm gọn trong ô che, xử lý cả nội dung lồng (form XObject), bỏ chú thích / link chạm ô che, ảnh thu nhỏ của trang, và ActualText / Alt của đoạn bị che. Khoảng trống để lại được gộp thành một số duy nhất, không để lộ độ rộng từng ký tự đã xoá. Phần còn lại của trang vẫn là chữ thật: nét, tìm / copy được, file nhẹ.
- **Kiểm tra lại sau khi che** (bằng pdf.js, độc lập với bộ lọc): không còn ký tự nào (kể cả chữ ẩn) dưới ô che, và ngoài ô che trang giống hệt bản trước. Không đạt, hoặc dưới ô che có ảnh / bản scan / nội dung không đọc chắc được → trang đó vẫn chuyển thành ảnh như trước (app báo số trang). File xuất được dựng lại nên nội dung gốc không còn nằm trong file.
- Hỗ trợ font: font đơn giản có bảng độ rộng, 14 font chuẩn, Type3, Type0 Identity-H (PDF in từ Chrome, Word…).

## [0.22.0] - 2026-12-16
### Added
- **Chữ tiếng Việt có dấu cũng được lưu thành chữ thật**: app nhúng font Arimo / Tinos / Cousine (thường, đậm, nghiêng; đã cắt gọn còn Latin + Pháp + Việt, ~25 KB mỗi kiểu, chỉ kiểu nào dùng tới mới vào file). Thứ tự: font chuẩn PDF nếu đủ ký tự (0 KB thêm) → font nhúng có dấu tiếng Việt → ảnh (chữ viết tay, con dấu, font lấy từ file / từ máy).
- Chữ gõ kiểu tổ hợp (dấu rời, vd. bàn phím macOS) được chuẩn hoá về dạng dựng sẵn trước khi ghi.
- Tự nhúng font không cần fontkit (`core/ttfembed.js`: đọc cmap / hmtx, ghi Type0 Identity-H + ToUnicode để tìm kiếm / copy đúng chữ). Font tạo bằng `scripts/gen-vec-fonts.py` từ @expo-google-fonts (OFL-1.1).
### Notes
- Bản 1 file nặng thêm ~0,4 MB (3,6 → 4,0 MB).

## [0.21.0] - 2026-12-16
Hướng người dùng, đợt 2 (bản web trước).
### Changed
- **Chữ gõ thêm được lưu thành chữ thật** thay vì ảnh: ô chữ (sans / serif), số trang, watermark, và chữ đã sửa khi app dùng font thay thế cùng khổ (Arimo / Tinos / Cousine). Dùng font chuẩn của PDF (Helvetica / Times / Courier, không cần nhúng): in nét ở mọi cỡ, tìm và chọn / sao chép được, file nhẹ hơn. Vị trí, cỡ, màu, độ nghiêng, độ mờ giữ đúng như bản xem trước (font hiển thị Arimo / Tinos cùng độ rộng chữ với Helvetica / Times).
- Chữ có ký tự ngoài bảng mã chuẩn (tiếng Việt có dấu, chữ viết tay, con dấu, font lấy từ file PDF hay từ máy) vẫn lưu dạng ảnh như trước. Tiếng Pháp (é, à, ç, œ, €…) là chữ thật.

## [0.20.0] - 2026-12-16
Hướng người dùng (mục tiêu 8/10), đợt 1.
### Added
- **Màn hình bắt đầu "Bạn muốn làm gì?"** với 6 việc: Đọc PDF · Điền & ký · Làm bộ hồ sơ · Giảm dung lượng · Chụp giấy tờ · Che thông tin. Chọn việc → chọn file → vào thẳng đúng chỗ (trình xem; trình sửa ở chế độ ký, hoặc điền form nếu file có form; công cụ ghép; công cụ nén; máy quét; trình sửa ở chế độ che). Vẫn còn "Chọn file…", kéo thả và "tất cả công cụ".
- **Nén giữ được mã 2D-Doc / QR** (`core/codes.js`): dò vùng có mã trên trang; ảnh có mã không bị thu nhỏ dưới 200 dpi; ở chế độ nén tối đa (trang thành ảnh) vùng mã được vẽ lại ở 300 dpi. Thông báo cho người dùng khi có giữ nét. 3 trường hợp hỏng trước đây giờ đọc được (test `barcode.spec.js`). Không nhận nhầm trên 8 file thử (văn bản, ảnh, scan 40 trang).
- **Sửa chữ: "Xoá hẳn chữ cũ khi lưu"** (mặc định bật): trang có chữ đã sửa được lưu thành ảnh 200 dpi, chữ cũ không còn trong file. Bỏ chọn để giữ trang là chữ thật (chữ cũ chỉ bị che).
- Điện thoại: tay cầm đổi cỡ to hơn (vùng chạm ≥ 44 px).
### Notes
- Nén tới giới hạn rất nhỏ (vd. 0,1 MB) với trang có mã: có thể không đạt được giới hạn, vì vùng mã được giữ nét — app báo rõ.

## [0.19.0] - 2026-12-09
### Fixed
- **Đóng trình xem làm hỏng bộ máy PDF**: mở lại ngay (hoặc mở file khác) báo "PDFWorker.fromPort - the worker is being destroyed" và không mở được gì nữa. Nguyên nhân: huỷ tài liệu của trình xem huỷ luôn worker pdf.js dùng chung. Giờ mọi tài liệu dùng một worker truyền tường minh, không bao giờ bị huỷ theo.
- **Rò bộ nhớ**: "Phiên mới" và mở phiên trong Lịch sử không giải phóng file cũ (bản sao file, tài liệu pdf.js, thumbnail, OCR). Giờ giải phóng khi không còn trang nào dùng và hoàn tác cũng không đưa lại được (`core/release.js`).
- Nút "Điền form" trong trình xem hiện cả với file không có form (do xét cả file của phiên cũ).
- Trình xem: Ctrl+F / Ctrl+P / Ctrl+S / Ctrl ± không chạy sau khi bấm vào thanh trên (mất focus) — Ctrl+F mở ô tìm của trình duyệt, Ctrl+S lưu trang web. Giờ nghe phím ở cấp tài liệu; Ctrl+S = tải PDF.
- Thả file vào cửa sổ khi đang xem: file được thêm vào bàn trang phía sau mà trình xem vẫn hiện tài liệu cũ. Giờ tự về bàn trang.
- Xoay trang chưa có thumbnail (vd. chọn hết 200 trang rồi xoay): chữ ký / chữ trên trang dùng tỉ lệ A4 giả định nên lệch cỡ. Giờ lấy khổ trang thật từ file lúc mở.
- Lưu phiên tự động không còn lỗi khi một file vừa được giải phóng.
### Performance
- Xem `docs/PERFORMANCE.md` (mục v0.19.0): khởi động nhanh gấp ~2 lần, nạp file scan lớn nhanh gấp ~4 lần, trình xem không còn tranh CPU với bàn trang.
### Tests
- `robustness.spec.js` (giải phóng file, hoàn tác vẫn lấy lại được, nút Điền form), thêm test trình xem (đóng / mở lại liên tục, Ctrl+F sau khi mất focus, Ctrl+S), `perf.spec.js` thêm khởi động và trình xem; `REPORT_ERRORS=1` in mọi lỗi JavaScript của trang khi chạy test.

## [0.18.0] - 2026-12-09
### Changed
- **Công tắc Xem | Chỉnh sửa** ở cùng một chỗ (góc trên bên trái) cả trong trình xem lẫn ở bàn trang; chỉ phần đang bật đổi màu. Thay cho nút "Chỉnh sửa & công cụ" trong trình xem và nút "Xem" ở bàn trang / nút nổi trên điện thoại.
- Thanh công cụ gọn lại: **Scan, Lịch sử, Trang trắng, Đảo thứ tự và Ngôn ngữ** chuyển vào menu **⋯**. Còn lại trên thanh: Thêm file · Hoàn tác / Làm lại · thao tác trang (chọn hết, xoay, sửa trang, nhân bản, xoá) · ⋯ · Phiên mới · Lưu PDF.
- Điện thoại: thanh trên 2 dòng (tên app, công tắc, Thêm file / thao tác trang, ⋯, Phiên mới); trình xem ẩn nút thu phóng (dùng 2 ngón).
- Test: `setLang(page, code)` (ô ngôn ngữ nằm trong menu ⋯).

## [0.17.1] - 2026-12-09
### Changed
- Nút **Xem** (quay lại trình xem, đúng trang đang chọn) có chữ và nằm cạnh *Phiên mới* / *Lưu PDF* trên máy tính; trên điện thoại là nút nổi **Xem** phía trên *Lưu PDF*.

## [0.17.0] - 2026-12-09
### Added
- **Trình xem PDF** (`src/ui/viewer.js`, dựa trên bộ khung trình xem của pdf.js — cũng là trình xem PDF của Firefox):
  - mở 1 file vào bàn trống → vào thẳng trình xem; mở nhiều file → bàn trang như trước; nút **Xem** (Ctrl+O) trên thanh công cụ để xem bất cứ lúc nào
  - cuộn liên tục, chỉ vẽ các trang đang thấy; ô số trang (gõ để nhảy), trang trước / sau, Home / End
  - thu phóng: tự động, vừa chiều rộng, vừa trang, 50–400 %; nút ± ; Ctrl + cuộn (giữ nguyên điểm dưới con trỏ); chụm 2 ngón trên điện thoại
  - cột bên: ảnh thu nhỏ các trang + mục lục (bookmark) nếu file có; màn hình rộng mở sẵn, điện thoại trượt ra
  - chọn và sao chép chữ; Ctrl+F tìm có tô sáng, không phân biệt hoa thường và dấu; bấm được link
  - hiển thị form, chú thích có sẵn trong file và mọi thay đổi làm trong app (xoay, ký, che, sửa chữ, cắt…)
  - in (Ctrl+P, vẽ từng trang 150 dpi — chạy cả khi mở bằng file://), tải về, nút **Chỉnh sửa & công cụ** về bàn trang đúng trang đang xem, nút **Điền form** nếu file có form
  - bàn trang = nguyên 1 file chưa đổi → xem chính file gốc (giữ mục lục, link); còn lại → dựng PDF từ bàn trang (thấy đúng như file sẽ lưu)
### Fixed
- **Xoay trang sau khi đã che đen / sửa chữ / ký / chú thích: các lớp phủ giờ xoay theo trang.** Trước đây chúng giữ nguyên toạ độ nên lệch chỗ — chữ đã che đen bị lộ ra trong file xuất (`rotatePage` trong `core/overlays.js`; test `rotate.spec.js` cho 90°, 180°, 270°).
- Bộ đệm font nhúng khi sửa chữ dùng đúng mã nguồn của file.
### Changed
- Test: `openApp(page)` mặc định mở file vào bàn trang; `openApp(page, { viewer: true })` như người dùng thật.

## [0.16.0] - 2026-12-08
### Added
- **Sửa chữ có sẵn trong PDF** (công cụ mới *Sửa chữ* trong trình sửa trang, phím **E**): bấm vào chữ, chữ cũ được che bằng đúng màu nền, rồi gõ lại ngay tại chỗ. Chữ mới nằm đúng lề trái, đúng đường chân chữ, đúng cỡ và màu của chữ cũ. Enter = xong, Esc = huỷ, để trống = xoá chữ đó. Nháy đúp để sửa tiếp.
- **Chọn font tốt nhất có thể**, theo thứ tự (`src/core/fontmatch.js`):
  1. Font nhúng trong chính file, nếu nó có đủ mọi ký tự bạn gõ → giống hệt.
  2. Font cài trên máy có đúng tên đó (Chrome / Edge trên máy tính, sau khi bấm *Dùng font cài trên máy* và cho phép) → giống hệt.
  3. Font miễn phí **cùng độ rộng chữ** (metric-compatible): Arimo ≈ Arial / Helvetica, Tinos ≈ Times New Roman, Cousine ≈ Courier New, Carlito ≈ Calibri, Caladea ≈ Cambria, Gelasio ≈ Georgia → rất giống, chữ chiếm đúng chỗ.
  4. Font lạ: theo nhóm có chân / không chân / đơn cách.
  - Bảng bên luôn nói rõ font nào đang dùng và vì sao (vd. "Calibri chỉ được nhúng một phần, thiếu “ữ” → Carlito").
- PDF → Word ghi đúng tên font gốc (Calibri, Times New Roman…) thay vì đổi hết sang Arial.
- Ô che có thể có màu (`fill`); chữ sửa lại không hoà màu với nền (`blend: 'normal'`).
- Test: `edit-text.spec.js` (font nhúng đủ ký tự, thiếu ký tự, font không nhúng; vị trí chữ trong PDF xuất ra lệch ≤ 2 px ở 100 dpi).
### Notes
- Chữ cũ chỉ bị **che**, vẫn còn trong file (chọn / sao chép chữ vẫn thấy). Muốn xoá hẳn: dùng Che đen.
- Chữ mới được lưu dạng ảnh (như các ô chữ khác), nên không tìm kiếm / chọn được trong PDF xuất ra.
- Chỉ sửa được chữ nằm ngang, trên trang chưa xoay trong app. Trang scan không có lớp chữ: dùng công cụ Chữ.
- File app nặng thêm khoảng 0,9 MB (6 bộ font × 4 kiểu, chỉ phần latin + tiếng Việt).
- Kiểm tra font có đủ ký tự: đo bằng canvas (so độ rộng với 3 font dự phòng), không cần thư viện đọc font.

## [0.15.0] - 2026-12-08
### Added
- **PDF → Word (.docx)**, xử lý ngay trên máy, không thêm thư viện (file .docx tự viết, kèm `src/core/docx.js`).
  - Chế độ *Chữ sửa được*: dựng lại đoạn văn (nối các dòng, bỏ gạch nối cuối dòng), cỡ chữ, đậm / nghiêng, kiểu chữ (có chân / không chân / đơn cách), căn giữa / phải, thụt lề, khoảng cách giữa đoạn, gạch đầu dòng.
  - Trang 2 cột → section 2 cột thật trong Word. Dòng có nhiều cột (bảng, "nhãn … giá trị", chỗ ký 2 bên) → điểm dừng tab đúng vị trí.
  - Hình trong trang được cắt ra và chèn đúng chỗ; khổ giấy và hướng giấy giữ theo từng trang.
  - Giá trị đã điền trong form (AcroForm) được đưa vào. Góc xoay và khung cắt lề trên bàn được tính.
  - Trang scan: dùng kết quả OCR nếu đã chạy, không thì chèn cả trang thành ảnh.
  - Chế độ *Giữ nguyên hình*: mỗi trang thành một ảnh vừa khít trang Word.
  - Giới hạn: bảng chưa thành bảng Word; chú thích / chữ ký thêm trong app không được đưa vào; bố cục phức tạp (khung chữ chồng nhau, chữ xoay) có thể lệch.
- Test: `pdf2word.spec.js` (kiểm tra bằng python-docx, mở thử bằng LibreOffice nếu có), fixture `article.pdf` (`tests/tools/make-word-fixture.py`).
- Test: `barcode.spec.js` — mã 2D-Doc / QR sau khi nén và đóng filigrane. **Lỗi đã biết:** mức nén *mạnh*, *tối đa* và giới hạn rất nhỏ (0,1 MB) làm hỏng mã trên bản scan / mã nhỏ (đánh dấu `test.fail`).

## [0.14.0] - 2026-12-01
### Changed
- **Trình sửa trang viết lại: mọi trang trong một màn hình cuộn liên tục,** như Adobe Reader.
  - Không còn mở cửa sổ riêng cho từng trang.
  - Hoàn tác / làm lại dùng chung cho mọi trang.
  - ‹ › (PageUp, PageDown) để nhảy trang.
  - Trang ở xa được giải phóng khỏi bộ nhớ.
  - Esc không còn đóng mất các thay đổi: Esc lần lượt đóng menu, bỏ chọn, rồi về công cụ Chọn. Nếu đã có thay đổi thì Esc chỉ nhắc bấm Xong hoặc Huỷ.
### Added
- **Gõ chữ thẳng trên trang:** bấm rồi gõ; Enter để xong, Shift+Enter để xuống dòng. Nháy đúp (hoặc Enter) vào ô chữ để sửa tại chỗ. Đổi phông hoặc màu khi đang chọn ô chữ thì áp dụng ngay.
- **Tô sáng bám theo chữ:** quét chuột trên dòng chữ, mỗi dòng một ô khớp đúng chữ. Chỗ không có chữ thì vẫn kéo khung như cũ.
- **Phím tắt chọn công cụ:** V chọn, S chữ ký, T chữ, H tô sáng, D vẽ, W che trắng, R che đen, M con dấu, K cắt lề.
- **Ctrl+C / Ctrl+X / Ctrl+V:** chép và dán chú thích sang trang khác. **Ctrl+D:** nhân bản.
- **Menu chuột phải trên chú thích:** nhân bản, sao chép, đưa lên trên / xuống dưới, đặt lên mọi trang, xoá.
- **Đường gióng khi kéo:** hít vào giữa trang và thẳng hàng với chú thích khác. Giữ Alt để tắt.
- 5 test e2e mới cho trình sửa.

## [0.13.0] - 2026-11-30
### Added
- **Điền form PDF thường (AcroForm: CERFA, hồ sơ hành chính…).**
  - App tự nhận ra file có ô form và mở thẳng chế độ điền. Điền được ô chữ, ô nhiều dòng, danh sách chọn, ô tick.
  - "Lưu form": tải về file vẫn điền tiếp được.
  - "Lưu PDF" trên bàn làm việc làm phẳng form, nên giá trị thành nội dung cố định của trang.
  - Sửa lỗi của pdf.js khi lưu: giá trị bị ghi vào ô hiển thị thay vì vào trường, khiến nhiều trình đọc PDF không thấy giá trị.
  - Chữ mà phông của form không có (vd: tiếng Việt có dấu) vẫn hiện khi làm phẳng, nhưng ở dạng ảnh.
- **Cắt lề và khổ trang.**
  - Tự cắt lề trắng và viền đen của bản scan, có chọn lề chừa thêm (0, 2%, 5%).
  - Cắt thủ công: chế độ "Cắt lề" trong trình sửa trang.
  - Đưa trang về khổ A4 hoặc Letter: nội dung được đặt vào giữa, tự chọn chiều dọc hoặc ngang.
  - Chữ vẫn là chữ. Xoay trang sau khi cắt vẫn đúng. "Bỏ cắt" trả lại trang đầy đủ.
- **Xem trước trang (nháy đúp)** có thu phóng 100–400% (nút − +, Ctrl + lăn chuột, phím + − 0), kéo để di chuyển, ← → sang trang khác. Trang được vẽ lại nét hơn khi phóng to.
### Fixed
- Thumbnail không vẽ lại khi nội dung trang đổi (form vừa điền, form XFA vừa sửa) mà ảnh cũ vẫn đang hiển thị.

## [0.12.1] - 2026-11-29
### Added
- Nén PDF:
  - Hiện dung lượng hiện tại (nếu lưu ngay) trước khi nén.
  - Sau khi nén, hiện khung "Trước khi nén / Sau khi nén", kèm % giảm và thanh so sánh.
- Danh sách "File đã mở" hiện dung lượng của từng file.
### Changed
- Nút "Xoá bàn" thành **"Phiên mới"**, có chữ, đặt cạnh nút Lưu PDF. Bấm vào thì phiên hiện tại được lưu vào Lịch sử trước khi dọn bàn; lịch sử hoàn tác được làm mới để không lẫn với phiên cũ. Nếu Lịch sử đang tắt thì nút chỉ xoá bàn, Ctrl+Z vẫn lấy lại được.
### Fixed
- Trước đây, xoá bàn ngay sau một thao tác có thể làm phiên cũ trong Lịch sử thiếu thao tác cuối cùng.

## [0.12.0] - 2026-11-29
### Added
- Nén PDF, cho các trang web giới hạn dung lượng file.
  - Mức Nhẹ, Vừa, Mạnh: giữ nguyên chữ và hình vẽ, chỉ thu nhỏ ảnh quá nét (200 / 150 / 100 dpi) và lưu lại dạng JPEG. Ảnh trong suốt giữ nguyên mặt nạ.
  - Mức Tối đa: mỗi trang thành 1 ảnh. Nhỏ nhất với file scan, nhưng mất chữ chọn được.
  - "Dung lượng tối đa (MB)": app thử dần từ nhẹ đến mạnh cho tới khi file vừa giới hạn, rồi báo đạt hay không đạt.
  - Không bao giờ trả về file lớn hơn bản gốc. Các trang trên bàn làm việc không bị thay đổi.

## [0.11.0] - 2026-11-29
### Performance
- pdf.js chạy trong Web Worker riêng, kể cả bản 1 file mở bằng file://. Môi trường chặn Worker thì tự chạy trên luồng chính như trước.
  - PDF scan 40 trang (77 MB): giao diện đứng giảm từ 14,5 s xuống ~0,3 s; thumbnail đầu tiên từ ~16 s xuống ~0,9 s.
- Trang scan (1 ảnh JPEG phủ kín) có thumbnail nhanh: lấy thẳng ảnh gốc, trình duyệt thu nhỏ khi giải mã.
- Thumbnail của trang đang nhìn thấy được vẽ trước; trang đã cuộn qua thì huỷ việc vẽ.
- Lưới trang chỉ dựng lại thẻ có thay đổi. Với 1000 trang, bấm chọn một trang giảm từ ~100 ms xuống ~10 ms.
- Tạo PDF và chuyển trang che đen thành ảnh: hiện "trang i/n" và không còn làm đơ app.
- Thêm test hiệu năng (`tests/perf.spec.js`) và script sinh file thử (`tests/perf/make-fixtures.py`).

## [0.10.7] - 2026-11-29
### Fixed
- Watermark và số trang: dời hoặc đổi cỡ trong trình sửa trang thì vị trí mới được áp dụng cho mọi trang. Trước đây chỉ trang đang sửa thay đổi, các trang khác vẫn ở giữa. Có ô "Áp dụng vị trí này cho mọi trang", bật sẵn.
### Added
- Tuỳ chọn vị trí watermark: Giữa, Trên hoặc Dưới.

## [0.10.6] - 2026-11-29
### Fixed
- Kéo thả để xếp lại trang, viết lại:
  - Một cơ chế dùng chung cho chuột và cảm ứng, không còn dùng kéo thả HTML5 của trình duyệt.
  - Vị trí thả tính theo hàng và khe gần nhất. Trước đây thả vào khe giữa hai trang làm trang nhảy về cuối, nay chèn đúng chỗ, kể cả khi thả ở lề hoặc sau trang cuối.
  - Có vạch đỏ báo chỗ sẽ chèn. Ảnh trang đi theo con trỏ.
  - Các trang trượt mượt sang vị trí mới.
  - Bàn tự cuộn khi kéo gần mép trên hoặc dưới. Bấm Esc để huỷ.
  - Lưới không bị dựng lại giữa chừng khi đang kéo; trước đây thumbnail vừa tải xong có thể làm hỏng thao tác kéo.
  - Chỉ chặn cú click ngay sau khi thả, nên không còn nuốt mất lần bấm tiếp theo.

## [0.10.5] - 2026-11-29
### Added
- Thu phóng trong trình sửa trang, từ 100% đến 400%:
  - Nút − 100% + ở góc trang (bấm 100% để về vừa khung).
  - Phím Ctrl/⌘ +, − và 0.
  - Ctrl + lăn chuột, hoặc chụm 2 ngón trên touchpad: phóng to quanh vị trí con trỏ.
  - Khi đã phóng to: cuộn, hoặc kéo nền trang (ở chế độ Chọn) để di chuyển.
  - Ảnh trang được vẽ lại nét hơn theo mức zoom, tối đa 300 dpi.

## [0.10.4] - 2026-11-29
### Added
- Che thông tin nhạy cảm: nút "Tự chọn vùng cần che" mở trang ở chế độ che đen; kéo chuột hoặc ngón tay để vẽ ô.
- Trình sửa trang có nút ‹ › (và phím PageUp, PageDown) để chuyển trang mà vẫn giữ công cụ đang dùng. Trang vừa sửa được lưu tự động.

## [0.10.3] - 2026-11-29
### Changed
- Phông giao diện kiểu iPhone:
  - iPhone, iPad, Mac: dùng San Francisco có sẵn trong máy.
  - Windows, Android, Linux: dùng Inter (giấy phép OFL), phông mở gần San Francisco nhất. Chỉ nhúng phần chữ Latin và tiếng Việt, khoảng 145 KB, nên vẫn chạy offline.

## [0.10.2] - 2026-11-29
### Changed
- Thanh trên cùng luôn nằm trên 1 hàng, kể cả màn hình rất rộng.
  - Nút gom thành cụm liền nhau: Scan + Lịch sử · Hoàn tác + Làm lại · thao tác trên trang (chọn hết, xoay, sửa, nhân bản, xoá) · thêm trang trắng + đảo thứ tự.
  - Bộ icon SVG riêng thay cho emoji/ký tự, đồng đều trên mọi máy. Tên nút xem trong tooltip.
  - Chỉ "Thêm file" và "Lưu PDF" luôn có chữ; Scan và Lịch sử có chữ khi màn hình đủ rộng.
  - Bên phải theo thứ tự: số trang, ngôn ngữ, xoá bàn, rồi Lưu PDF ở ngoài cùng.
  - Nút "Điền form" chỉ hiện khi trên bàn có form XFA.

## [0.10.1] - 2026-11-29
### Changed
- Bảng công cụ gọn lại: 12 công cụ thành lưới ô nhỏ (biểu tượng + tên; 3 cột trên máy tính, 4 cột trên điện thoại). Chỉ công cụ đang chọn hiện ra bên dưới. Bỏ dòng mô tả; mô tả vẫn xem được khi di chuột lên ô. Bấm lại ô đang mở để đóng.

## [0.10.0] - 2026-11-29
### Added
- Mở được form Adobe XFA "động" (LiveCycle; vd: formulaire de demande d'habilitation). Trước đây chỉ thấy trang "Please wait…". Nay:
  - Trang form được dựng lại (pdf.js) và chụp thành ảnh trên bàn làm việc: ký, chú thích, ghép, xuất như trang thường.
  - 📝 Điền form: sửa trực tiếp các ô. Danh sách chọn do script Adobe nạp (pdf.js không chạy được) được đổi thành ô chữ, giữ nguyên giá trị.
  - "Lưu form đã điền": vẫn là form Adobe, giá trị được ghi vào dữ liệu của form. Chữ ký quyền mở rộng (/Perms) bị bỏ vì nó không còn hợp lệ sau khi sửa.
  - "In / Lưu thành PDF": bản in có chữ nét, chọn được chữ.
### Fixed
- Kiểu ô nhập và nút của app không còn đè lên ô của form XFA.

## [0.9.2] - 2026-11-29
### Changed
- Thumbnail tự đổi cỡ theo số trang: chọn cỡ lớn nhất mà mọi trang vẫn vừa màn hình, lưới căn giữa (1 trang → to, nằm giữa). Quá nhiều trang thì quay về lưới cỡ nhỏ và cuộn.
- Ô thumbnail theo tỉ lệ phổ biến của các trang (A4 dọc → ô dọc), không còn khoảng trống hai bên.
- Thumbnail được vẽ lại ở độ phân giải cao hơn khi hiển thị to.
### Fixed
- Che thông tin nhạy cảm: sau khi che, dòng "Tìm thấy N mục. Bỏ chọn…" được thay bằng thông báo đã che.

## [0.9.1] - 2026-11-29
### Added
- Hoàn tác / làm lại ngay trong trình chỉnh sửa trang: nút ↶ ↷ và phím Ctrl+Z, Ctrl+Y (hoặc Ctrl+Shift+Z). Áp dụng cho mọi thao tác: thêm, kéo, đổi cỡ, xoay, độ đậm, sửa chữ, xoá. Lịch sử giữ tối đa 200 bước mỗi lần mở trình sửa.

## [0.9.0] - 2026-11-29
### Added
- Trình chỉnh sửa trang với 8 công cụ: chọn, chữ ký, chữ gõ (sửa lại được), tô sáng, vẽ tay, che trắng, che đen, con dấu (có ngày). Nút ✎ trên thanh công cụ (phím E) và tool "Chú thích".
- Che thông tin nhạy cảm: tự dò IBAN, số sécu (NIR), số thẻ (kiểm tra Luhn), email, số điện thoại, ngày tháng, từ tuỳ chọn. Trang có ô che đen được chuyển thành ảnh khi xuất, nên nội dung bị che bị xoá thật.
- Đánh số trang và watermark, hiện ngay trên thumbnail và gỡ được.
- Tách thông minh: tại trang trắng ngăn cách, khi trang có một mẫu chữ, theo bookmark; đặt tên file theo dòng chữ đầu tiên.
- So sánh 2 phiên bản PDF: theo chữ (thêm / xoá / sửa, tô màu trên trang) và theo hình (so điểm ảnh).
- Công thức hàng loạt: xoay, bỏ trang trắng, OCR, che thông tin nhạy cảm, đánh số, watermark cho nhiều file, xuất PDF hoặc ảnh; lưu được công thức.
- Thumbnail phân biệt "Đã ký" (xanh lá) với "Đã sửa" (xanh dương).
- 11 test e2e mới, tổng cộng 21.

## [0.8.0] - 2026-11-29
### Added
- Lịch sử phiên làm việc (IndexedDB): tự lưu, "Phiên gần đây" ở màn hình đầu, hộp thoại Lịch sử (mở, đổi tên, xoá, xoá toàn bộ), thời gian giữ lịch sử, phiên riêng tư.
- Tuỳ chọn "Nhớ chữ ký trên máy này", mặc định tắt.
- Repo cho GitHub: ESLint, test Playwright, GitHub Actions (CI và Pages), cấu hình VS Code.

## [0.7.1] - 2026-11-29
### Changed
- Thumbnail trang đã ký hiện cả chữ ký; viền xanh và nhãn "Đã ký"; sau khi ký app nhắc lưu PDF.
- Tên file build có kèm phiên bản; phiên bản hiện trong app.

## [0.7.0] - 2026-11-29
### Added
- Scan giấy tờ bằng camera: tự tìm 4 góc, nắn phối cảnh, 4 bộ lọc, nhiều trang.
- Ký tự động: tìm ô ký và dòng "Fait à … le …", tự điền lời ghi, nơi, ngày, chữ ký.
- Tìm kiếm không dấu; OCR tiếng Việt, Pháp, Anh (bản PWA); PDF xuất ra có lớp chữ ẩn.
### Fixed
- Lớp phủ trên trang ảnh có lề bị lệch so với bản xem trước.

## [0.6.1] - 2026-11-27
### Added
- Tạo chữ ký ngay trong hộp thoại ký tên; nút Lưu PDF luôn hiển thị; "Xong & lưu PDF".

## [0.6.0] - 2026-11-26
### Added
- Bản PWA: cài lên điện thoại, chạy offline, kéo thả bằng ngón tay, ngăn kéo công cụ, lưu qua Chia sẻ, nhận file chia sẻ từ app khác (Android).

## [0.5.1] - 2026-11-26
### Fixed
- Xuất được PDF có mật khẩu chủ sở hữu (trang chuyển thành ảnh); mở được JPG có EXIF hỏng.

## [0.5.0] - 2026-11-26
### Added
- Giao diện Anh, Pháp, Việt; app nhớ lựa chọn, mặc định tiếng Anh.

## [0.4.0] - 2026-11-26
### Added
- Ký tên: tách nền giấy khỏi ảnh chữ ký, đổi màu mực, kéo, đổi cỡ, nghiêng chữ ký, đúng vị trí cả với trang xoay và trang bị crop.

## [0.3.0] - 2026-11-25
### Changed
- Tái cấu trúc thành các module (core, ui, tools), build bằng Vite ra 1 file.

## [0.2.0] - 2026-11-25
### Added
- Ảnh → PDF, PDF → ảnh.

## [0.1.0] - 2026-11-25
### Added
- Bản đầu: ghép, tách, sắp xếp, xoay, xoá trang.
