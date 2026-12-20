// Biến chữ thành ảnh nền trong suốt để dùng như một lớp phủ (kéo, đổi cỡ, nghiêng được):
// chữ viết tay, ô chữ gõ, con dấu, số trang, watermark. Vẽ bằng canvas nên dùng được mọi
// ký tự (tiếng Việt, tiếng Pháp…) mà không phải nhúng font vào PDF.
import { ensureFonts } from './lazyfonts.js';
import { update } from './store.js';
import { dataURLToBytes } from './util.js';

// sans / serif dùng Arimo / Tinos (cùng độ rộng chữ với Helvetica / Times): khi lưu PDF, chữ tiếng Pháp / Anh được
// ghi thành CHỮ THẬT bằng font chuẩn của PDF (Helvetica / Times-Roman) — nét khi in, tìm / chọn được, file nhẹ —
// mà vẫn đúng vị trí như ảnh xem trước. Chữ có ký tự ngoài bảng mã chuẩn (vd. tiếng Việt) vẫn lưu dạng ảnh.
export const FONTS = {
  hand: '"Dancing Script", "Segoe Script", "Brush Script MT", cursive',
  sans: 'Arimo, Helvetica, Arial, "Noto Sans", sans-serif',
  serif: 'Tinos, "Times New Roman", Times, serif',
};
const STD = { sans: 'Helvetica', serif: 'Times' };
/** font chuẩn PDF ứng với họ font CSS (chỉ các font cùng độ rộng chữ) */
const stdOf = family => /^\s*"?Arimo/.test(family) ? 'Helvetica' : /^\s*"?Tinos/.test(family) ? 'Times' : /^\s*"?Cousine/.test(family) ? 'Courier' : null;
let seq = 0;

/**
 * @param text   có thể nhiều dòng (\n)
 * @param o      { font: 'hand'|'sans'|'serif', color, bold, stamp: bool (khung con dấu), kind }
 *               hoặc { family: chuỗi font CSS, weight, style } (sửa chữ có sẵn: dùng đúng font của PDF, xem fontmatch.js)
 * @returns id trong store.signatures (ẩn khỏi thư viện chữ ký)
 */
export async function makeTextImage(text, o = {}) {
  if (o.family) { ensureFonts('pdf', 'hand'); return makeFittedText(text, o); }
  if (o.font === 'hand') ensureFonts('hand'); else ensureFonts('pdf');
  const px = o.stamp ? 90 : 110, family = FONTS[o.font || 'sans'], weight = o.bold || o.stamp ? '700 ' : '';
  const font = `${weight}${px}px ${family}`;
  try { await document.fonts.load(font, text); } catch { /* font dự phòng */ }
  const lines = String(text).split('\n'), c = document.createElement('canvas'), g = c.getContext('2d');
  g.font = font;
  const lh = px * 1.25, padX = o.stamp ? px * .55 : px * .25, padY = o.stamp ? px * .45 : px * .18;
  const tw = Math.max(1, ...lines.map(l => g.measureText(l).width));
  // đường chân chữ: căn hộp chữ (ascent + descent) vào giữa mỗi dòng — biết chính xác để ghi chữ thật vào PDF
  const m = g.measureText('Hg'), A = m.fontBoundingBoxAscent || px * .9, D = m.fontBoundingBoxDescent || px * .22;
  const base0 = padY + lh / 2 + (A - D) / 2;
  c.width = Math.ceil(tw + padX * 2); c.height = Math.ceil(lines.length * lh + padY * 2);
  g.font = font; g.fillStyle = g.strokeStyle = o.color || '#18181c'; g.textBaseline = 'alphabetic';
  g.textAlign = o.stamp ? 'center' : 'left';
  lines.forEach((l, i) => g.fillText(l, o.stamp ? c.width / 2 : padX, base0 + lh * i));
  if (o.stamp) { // khung đôi bo góc như con dấu
    const r = px * .25, lw = px * .09;
    g.lineWidth = lw; roundRect(g, lw, lw, c.width - lw * 2, c.height - lw * 2, r); g.stroke();
    g.lineWidth = lw * .45; roundRect(g, lw * 3, lw * 3, c.width - lw * 6, c.height - lw * 6, r * .7); g.stroke();
  }
  const url = c.toDataURL('image/png'), id = 't' + (++seq) + Math.random().toString(36).slice(2, 5);
  const std = !o.stamp && STD[o.font || 'sans'];
  const vec = std && { std, bold: !!o.bold, italic: false, em: px / c.height, base: base0 / c.height, lh: lh / c.height, left: padX / c.width, color: o.color || '#18181c' };
  update(s => { s.signatures.set(id, { id, kind: o.kind || 'text', text, style: o, hidden: true, url, bytes: dataURLToBytes(url), aspect: c.width / c.height, params: { color: o.color }, vec }); });
  return id;
}

// Chia đoạn dài thành nhiều dòng vừa khung bề rộng `maxPx` (giữ nguyên các dấu xuống dòng người dùng gõ).
function wrapLines(g, text, maxPx) {
  const out = [];
  for (const para of String(text).split('\n')) {
    if (!para) { out.push(''); continue; }
    const tokens = para.split(/(\s+)/);
    let cur = '';
    for (const tok of tokens) {
      if (!tok) continue;
      const next = cur + tok;
      if (cur && !/^\s+$/.test(tok) && g.measureText(next).width > maxPx) {
        out.push(cur.replace(/\s+$/, ''));
        cur = tok.replace(/^\s+/, '');
      } else cur = next;
    }
    out.push(cur.replace(/\s+$/, ''));
  }
  return out;
}

// Chữ theo đúng font / cỡ của PDF: biết chính xác đường chân chữ (baseline) và lề trái trong ảnh,
// để đặt ảnh trùng khít chỗ chữ cũ. Ảnh được vẽ to (1 em = 120 px) rồi thu nhỏ khi đặt lên trang.
async function makeFittedText(text, o) {
  const px = 120, font = `${o.style === 'italic' ? 'italic ' : ''}${o.weight || 400} ${px}px ${o.family}`;
  try { await document.fonts.load(font, text); } catch { /* font dự phòng */ }
  const c = document.createElement('canvas'), g = c.getContext('2d');
  g.font = font;
  const lines = o.maxW ? wrapLines(g, text, o.maxW * px) : String(text).split('\n');
  const wrapped = lines.join('\n');
  const m = g.measureText('ÁẤỮgjpq|'), asc = Math.max(px * .8, m.fontBoundingBoxAscent || m.actualBoundingBoxAscent || px * .95);
  const desc = Math.max(px * .2, m.fontBoundingBoxDescent || m.actualBoundingBoxDescent || px * .3);
  const lh = o.lineH ? o.lineH * px : Math.max(px * 1.15, asc + desc), padX = Math.ceil(px * .06), padT = Math.ceil(px * .12), padB = Math.ceil(px * .08);
  const tw = Math.max(1, ...lines.map(l => g.measureText(l).width));
  c.width = Math.ceil(tw + padX * 2 + px * .1); c.height = Math.ceil(padT + asc + (lines.length - 1) * lh + desc + padB);
  g.font = font; g.fillStyle = o.color || '#18181c'; g.textBaseline = 'alphabetic';
  lines.forEach((l, i) => g.fillText(l, padX, padT + asc + i * lh));
  const url = c.toDataURL('image/png'), id = 't' + (++seq) + Math.random().toString(36).slice(2, 5);
  // font thay thế cùng độ rộng chữ với font chuẩn PDF (Arimo / Tinos / Cousine): ghi được thành chữ thật khi lưu
  const std = stdOf(o.family);
  const vec = std && { std, bold: (o.weight || 400) >= 600, italic: o.style === 'italic', em: px / c.height, base: (padT + asc) / c.height, lh: lh / c.height, left: padX / c.width, color: o.color || '#18181c' };
  update(s => { s.signatures.set(id, { id, kind: 'text', text: wrapped, style: o, hidden: true, url, bytes: dataURLToBytes(url), aspect: c.width / c.height,
    fit: { em: px / c.height, base: (padT + asc) / c.height, left: padX / c.width }, params: { color: o.color }, vec }); });
  return id;
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

/** Ảnh nét vẽ tay (đã cắt sát) -> id lớp phủ. */
export function registerInkImage(canvas) {
  const url = canvas.toDataURL('image/png'), id = 'k' + (++seq) + Math.random().toString(36).slice(2, 5);
  update(s => { s.signatures.set(id, { id, kind: 'ink', hidden: true, url, bytes: dataURLToBytes(url), aspect: canvas.width / canvas.height }); });
  return id;
}
