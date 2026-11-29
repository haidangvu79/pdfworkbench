# Changelog

Định dạng theo [Keep a Changelog](https://keepachangelog.com/), đánh số theo [SemVer](https://semver.org/).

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
