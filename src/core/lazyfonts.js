// Font chỉ cần cho vài chức năng thì không nạp lúc khởi động (bản 1 file nhúng font dạng base64 trong CSS:
// trình duyệt phải đọc hết CSS trước khi vẽ lần đầu). Nạp khi cần lần đầu:
//   'hand' — Dancing Script: chữ viết tay ("Lu et approuvé", chữ kiểu viết tay)
//   'pdf'  — Arimo, Tinos, Cousine, Carlito, Caladea, Gelasio: sửa chữ có sẵn trong PDF (fontmatch.js)
import handCss from '@fontsource/dancing-script/400.css?inline';
import pdfCss from '../pdf-fonts.css?inline';

const CSS = { hand: handCss, pdf: pdfCss }, done = new Set();
export function ensureFonts(...kinds) {
  for (const k of kinds) {
    if (done.has(k) || !CSS[k]) continue;
    done.add(k);
    const st = document.createElement('style'); st.dataset.fonts = k; st.textContent = CSS[k];
    document.head.appendChild(st);
  }
}
// rảnh thì nạp sẵn font viết tay (nhỏ) để lần đầu dùng không phải chờ
if (typeof window !== 'undefined') (window.requestIdleCallback || (f => setTimeout(f, 3000)))(() => ensureFonts('hand'), { timeout: 5000 });
