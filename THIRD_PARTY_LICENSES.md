# Giấy phép bên thứ ba


- [pdf-lib](https://github.com/Hopding/pdf-lib) 1.17.1 (MIT)
- [pdf.js](https://github.com/mozilla/pdf.js) 3.11.174 (Apache-2.0), kể cả phần CSS trích từ `web/pdf_viewer.css` (`src/core/xfa.css`, `src/core/annot.css`)
- [Tesseract.js](https://github.com/naptha/tesseract.js) 5.1.1 + dữ liệu ngôn ngữ tessdata (Apache-2.0) — chỉ bản PWA
- [@pdf-lib/fontkit](https://github.com/Hopding/fontkit) (MIT), font Noto Sans (OFL) — lớp chữ OCR
- Font Dancing Script qua @fontsource (OFL) — chữ viết tay giả lập
- Font Inter (Rasmus Andersson) qua @fontsource-variable (OFL-1.1): phông giao diện trên máy không phải Apple
- Font Arimo, Tinos, Cousine (Google), Carlito (tyPoland Łukasz Dziedzic / Google), Caladea (Huerta Tipográfica), Gelasio (Eben Sorkin) qua @fontsource và @expo-google-fonts (đều OFL-1.1): font cùng kích thước chữ với Arial / Times New Roman / Courier New / Calibri / Cambria / Georgia, dùng khi sửa chữ trong PDF; chỉ nhúng phần latin và tiếng Việt
- Vite + vite-plugin-singlefile (chỉ dùng lúc build)
- [Vite](https://vitejs.dev), vite-plugin-singlefile (MIT): chỉ dùng lúc build, không nằm trong app
- [Playwright](https://playwright.dev) (Apache-2.0), [ESLint](https://eslint.org) (MIT): chỉ dùng khi phát triển

Bản build có nhúng: pdf-lib, pdf.js, fontkit, font Dancing Script, font Inter, font Arimo / Tinos / Cousine / Carlito / Caladea / Gelasio, và riêng bản PWA còn có Tesseract.js, tesseract.js-core, dữ liệu ngôn ngữ, font Noto Sans. Khi phân phối app, cần giữ thông báo giấy phép của các thành phần này. Giấy phép Apache-2.0 còn yêu cầu giữ file NOTICE nếu thư viện có kèm.
