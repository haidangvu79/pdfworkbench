# Giấy phép bên thứ ba

Mã nguồn của PDF Workbench dùng giấy phép MIT (xem [LICENSE](LICENSE)). Các thành phần bên thứ ba dưới đây có giấy phép riêng.

- [pdf-lib](https://github.com/Hopding/pdf-lib) 1.17.1 (MIT), kèm @pdf-lib/standard-fonts (MIT)
- [pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`) 4.10.38 (Apache-2.0), kể cả phần CSS trích từ `web/pdf_viewer.css` (`src/core/xfa.css`, `src/core/annot.css`)
- [jsQR](https://github.com/cozmo/jsQR) (`jsqr`) 1.4.0 (Apache-2.0): đọc mã QR offline khi tách theo mã QR
- [Tesseract.js](https://github.com/naptha/tesseract.js) 5.1.1 + tesseract.js-core + dữ liệu ngôn ngữ tessdata (Apache-2.0): OCR, chỉ có trong bản PWA và bản 1 file có OCR (`build:ocr`)
- [@pdf-lib/fontkit](https://github.com/Hopding/fontkit) (MIT), font Noto Sans (OFL): lớp chữ OCR, chỉ có trong bản PWA và bản 1 file có OCR (`build:ocr`)
- Font Dancing Script qua @fontsource (OFL): chữ viết tay giả lập
- Font Inter (Rasmus Andersson) qua @fontsource-variable (OFL-1.1): phông giao diện trên máy không phải Apple
- Font Arimo, Tinos, Cousine (Google), Carlito (tyPoland Łukasz Dziedzic / Google), Caladea (Huerta Tipográfica), Gelasio (Eben Sorkin) qua @fontsource và @expo-google-fonts (đều OFL-1.1): font cùng kích thước chữ với Arial / Times New Roman / Courier New / Calibri / Cambria / Georgia, dùng khi sửa chữ trong PDF; chỉ nhúng phần latin và tiếng Việt
- [Vite](https://vitejs.dev), vite-plugin-singlefile (MIT): chỉ dùng lúc build, không nằm trong app
- [Playwright](https://playwright.dev) (Apache-2.0), [ESLint](https://eslint.org) (MIT): chỉ dùng khi phát triển

Mọi bản build đều nhúng: pdf-lib, pdf.js, jsQR, font Dancing Script, font Inter, font Arimo / Tinos / Cousine / Carlito / Caladea / Gelasio. Bản PWA (`build:pwa`) và bản 1 file có OCR (`build:ocr`) nhúng thêm Tesseract.js, tesseract.js-core, dữ liệu ngôn ngữ, fontkit và font Noto Sans; bản 1 file thường (`build`) không có các thành phần OCR này. Khi phân phối app, cần giữ thông báo giấy phép của các thành phần này (toàn văn nằm trong `src/licenses.txt`, hiện ở màn hình Giới thiệu). Giấy phép Apache-2.0 còn yêu cầu giữ file NOTICE nếu thư viện có kèm.
