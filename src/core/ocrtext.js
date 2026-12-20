// Lớp chữ ẩn cho trang đã OCR: chữ trong suốt đặt đúng vị trí từng từ, để PDF xuất ra
// tìm kiếm / chọn / copy được. Font Noto Sans (có tiếng Việt), chỉ nhúng các ký tự dùng tới.
import { degrees } from 'pdf-lib';
import { toUser } from './overlays.js';
import { loadScript } from './loadscript.js';
import { inlineOcr } from 'virtual:inline-ocr';

let fontBytes = null, inlineFkUrl = null;

function b64Bytes(b64) {
  const bin = atob(b64), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function getFont(out) {
  if (!out.__ocrFont) {
    let fontkit;
    if (__INLINE_OCR__ && inlineOcr) {
      inlineFkUrl ??= URL.createObjectURL(new Blob([inlineOcr.fontkit], { type: 'text/javascript' }));
      fontkit = await loadScript(inlineFkUrl, 'fontkit');
      fontBytes ??= b64Bytes(inlineOcr.noto);
    } else {
      fontkit = await loadScript(new URL('./ocr/fontkit.umd.min.js', location.href).href, 'fontkit');
      fontBytes ??= new Uint8Array(await (await fetch(new URL('./ocr/NotoSans-Regular.ttf', location.href))).arrayBuffer());
    }
    out.registerFontkit(fontkit);
    out.__ocrFont = await out.embedFont(fontBytes, { subset: true });
  }
  return out.__ocrFont;
}

/** frame: { box: {x,y,width,height} vùng nội dung (toạ độ PDF), R: góc xoay của nội dung } */
export async function drawTextLayer(out, page, frame, lines, rot = 0) {
  const font = await getFont(out), { box } = frame;
  const R = (((frame.R + rot) % 360) + 360) % 360;
  const W = box.width, H = box.height, [Dw, Dh] = R % 180 ? [H, W] : [W, H];
  for (const line of lines) {
    const words = line.words?.length ? line.words : [line];
    words.forEach((wd, i) => {
      const w = wd.w * Dw, h = wd.h * Dh, unit = font.widthOfTextAtSize(wd.str, 1);
      if (!unit || w <= 0 || h <= 0) return;
      const size = Math.min(h * 1.1, w / unit);
      const [ux, uy] = toUser(wd.x * Dw, wd.y * Dh + h * .82, R, W, H);
      const str = i < words.length - 1 ? wd.str + ' ' : wd.str; // dấu cách để công cụ đọc PDF tách từ
      try { page.drawText(str, { x: box.x + ux, y: box.y + uy, size, font, opacity: 0, rotate: degrees(R) }); }
      catch { /* ký tự font không có: bỏ qua từ này */ }
    });
  }
}
