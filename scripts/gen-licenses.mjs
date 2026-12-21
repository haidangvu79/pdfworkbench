// Gom văn bản giấy phép của các thư viện / font có NHÚNG trong app -> src/licenses.txt (hiện ở màn hình Giới thiệu).
// Chạy lại khi thêm / nâng cấp thư viện: node scripts/gen-licenses.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const nm = p => fileURLToPath(new URL('../node_modules/' + p, import.meta.url));
const pkg = p => JSON.parse(readFileSync(nm(p + '/package.json'), 'utf8'));
const items = [
  ['pdf-lib', 'LICENSE.md', 'PDF: đọc / ghi'],
  ['@pdf-lib/standard-fonts', 'LICENSE.md', 'số đo 14 font chuẩn PDF'],
  ['pdfjs-dist', 'LICENSE', 'PDF.js: hiển thị PDF'],
  ['jsqr', 'LICENSE', 'jsQR: đọc mã QR offline'],
  ['@fontsource-variable/inter', 'LICENSE', 'font giao diện Inter'],
  ['@fontsource/dancing-script', 'LICENSE', 'font chữ viết tay'],
  ['@fontsource/arimo', 'LICENSE', 'font Arimo'], ['@fontsource/tinos', 'LICENSE', 'font Tinos'], ['@fontsource/cousine', 'LICENSE', 'font Cousine'],
  ['@fontsource/carlito', 'LICENSE', 'font Carlito'], ['@fontsource/caladea', 'LICENSE', 'font Caladea'], ['@fontsource/gelasio', 'LICENSE', 'font Gelasio'],
  ['@expo-google-fonts/arimo', 'LICENSE_FONT', 'Arimo / Tinos / Cousine (TTF, chữ thật có dấu tiếng Việt)'],
  ['tesseract.js', 'LICENSE.md', 'OCR (chỉ bản web)'], ['tesseract.js-core', 'LICENSE', 'OCR (chỉ bản web)'],
];
let out = 'PDF Workbench — third-party licences / Giấy phép bên thứ ba\n\n';
for (const [p, f, what] of items) {
  if (!existsSync(nm(p + '/' + f))) continue;
  const k = pkg(p);
  out += `${'='.repeat(72)}\n${p} ${k.version} — ${k.license || ''} — ${what}\n${'='.repeat(72)}\n${readFileSync(nm(p + '/' + f), 'utf8').trim()}\n\n`;
}
out += `${'='.repeat(72)}\n@pdf-lib/fontkit — MIT — đọc font (lớp chữ OCR, chỉ bản web)\n${'='.repeat(72)}
MIT License

Copyright (c) 2014 Devon Govett

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

Noto Sans (lớp chữ OCR, chỉ bản web) — SIL Open Font License 1.1 — Copyright Google LLC.
`;
writeFileSync(new URL('../src/licenses.txt', import.meta.url), out);
console.log('licenses.txt', out.length);
