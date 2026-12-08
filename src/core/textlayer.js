// Chữ của từng trang, dạng các "dòng" có vị trí:
//   { str, x, y, w, h, font, size, base, x0, horiz }  — toạ độ chuẩn hoá 0..1 theo trang gốc đang hiển thị (đã tính /Rotate của PDF,
//                          CHƯA tính góc xoay thêm trên bàn). Gốc trên-trái.
// Nguồn: lớp chữ có sẵn trong PDF (pdf.js), hoặc kết quả OCR (core/ocr.js).
import { store } from './store.js';
import { pdfjsLib } from './pdfjs.js';

const cache = new Map();     // "src:idx" -> lines (từ PDF)
export const ocrCache = new Map(); // "src:idx" -> { lines, langs }

const key = p => p.src + ':' + p.idx;

async function pdfLines(s, idx) {
  const page = await s.js.getPage(idx + 1);
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const out = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue;
    const m = pdfjsLib.Util.transform(vp.transform, it.transform);
    const fh = Math.hypot(m[2], m[3]) || 1, dl = Math.hypot(m[0], m[1]) || 1;
    const ux = m[0] / dl, uy = m[1] / dl;            // hướng dòng chữ trên màn hình
    const len = it.width * vp.scale, x0 = m[4], y0 = m[5];
    const xs = [x0, x0 + ux * len, x0 + uy * fh, x0 + ux * len + uy * fh];
    const ys = [y0, y0 + uy * len, y0 - ux * fh, y0 + uy * len - ux * fh];
    const x = Math.min(...xs), y = Math.min(...ys);
    out.push({ str: it.str, x: x / vp.width, y: y / vp.height, w: (Math.max(...xs) - x) / vp.width, h: (Math.max(...ys) - y) / vp.height,
      // để sửa chữ: font (tên pdf.js), cỡ chữ và đường chân chữ (phần chiều cao trang), chữ có nằm ngang không
      font: it.fontName, size: fh / vp.height, base: y0 / vp.height, x0: x0 / vp.width, horiz: Math.abs(uy) < .02 && ux > 0 });
  }
  return out;
}

/** Các dòng chữ của trang (PDF trước, không có thì OCR). */
export async function pageLines(p) {
  const k = key(p), s = store.sources.get(p.src);
  if (s.kind === 'pdf') {
    if (!cache.has(k)) cache.set(k, await pdfLines(s, p.idx).catch(() => []));
    const lines = cache.get(k);
    if (lines.map(l => l.str).join('').trim().length >= 8) return lines;
  }
  return ocrCache.get(k)?.lines || [];
}

/** Trang có lớp chữ thật trong PDF không (không tính OCR). */
export async function hasNativeText(p) {
  const s = store.sources.get(p.src); if (s.kind !== 'pdf') return false;
  const k = key(p);
  if (!cache.has(k)) cache.set(k, await pdfLines(s, p.idx).catch(() => []));
  return cache.get(k).map(l => l.str).join('').trim().length >= 8;
}

/** Hình chữ nhật (khung trang gốc) -> khung đang hiển thị trên bàn (đã xoay rot độ). */
export function toDesk(r, rot) {
  switch (((rot % 360) + 360) % 360) {
    case 90: return { x: 1 - r.y - r.h, y: r.x, w: r.h, h: r.w };
    case 180: return { x: 1 - r.x - r.w, y: 1 - r.y - r.h, w: r.w, h: r.h };
    case 270: return { x: r.y, y: 1 - r.x - r.w, w: r.h, h: r.w };
    default: return { ...r };
  }
}

/** So khớp không dấu, không phân biệt hoa thường (đ -> d). */
export const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase(); // giữ nguyên độ dài chuỗi

// Vị trí tương đối của ký tự thứ i trong dòng: đo bằng độ rộng chữ thật (dấu chấm hẹp hơn chữ cái nhiều)
let ctx2d = null;
function frac(str, i) {
  ctx2d ??= document.createElement('canvas').getContext('2d');
  ctx2d.font = '20px Helvetica, Arial, sans-serif';
  const full = ctx2d.measureText(str).width;
  return full ? ctx2d.measureText(str.slice(0, i)).width / full : i / str.length;
}

/** Toạ độ x (khung trang gốc, 0..1) của ký tự thứ i trong dòng.
 *  Dòng từ OCR có vị trí từng từ -> chính xác; dòng từ PDF -> ước theo độ rộng chữ. */
export function xAt(l, i) {
  if (l.words?.length) {
    let off = 0;
    for (const w of l.words) {
      const start = l.str.indexOf(w.str, off);
      if (start < 0) break;
      if (i <= start + w.str.length) return w.x + w.w * frac(w.str, Math.max(0, i - start));
      off = start + w.str.length;
    }
  }
  return l.x + l.w * frac(l.str, i);
}

