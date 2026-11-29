// Biến chữ thành ảnh nền trong suốt để dùng như một lớp phủ (kéo, đổi cỡ, nghiêng được):
// chữ viết tay, ô chữ gõ, con dấu, số trang, watermark. Vẽ bằng canvas nên dùng được mọi
// ký tự (tiếng Việt, tiếng Pháp…) mà không phải nhúng font vào PDF.
import { update } from './store.js';
import { dataURLToBytes } from './util.js';

export const FONTS = {
  hand: '"Dancing Script", "Segoe Script", "Brush Script MT", cursive',
  sans: 'Helvetica, Arial, "Noto Sans", sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
};
let seq = 0;

/**
 * @param text   có thể nhiều dòng (\n)
 * @param o      { font: 'hand'|'sans'|'serif', color, bold, stamp: bool (khung con dấu), kind }
 * @returns id trong store.signatures (ẩn khỏi thư viện chữ ký)
 */
export async function makeTextImage(text, o = {}) {
  const px = o.stamp ? 90 : 110, family = FONTS[o.font || 'sans'], weight = o.bold || o.stamp ? '700 ' : '';
  const font = `${weight}${px}px ${family}`;
  try { await document.fonts.load(font, text); } catch { /* font dự phòng */ }
  const lines = String(text).split('\n'), c = document.createElement('canvas'), g = c.getContext('2d');
  g.font = font;
  const lh = px * 1.25, padX = o.stamp ? px * .55 : px * .25, padY = o.stamp ? px * .45 : px * .18;
  const tw = Math.max(1, ...lines.map(l => g.measureText(l).width));
  c.width = Math.ceil(tw + padX * 2); c.height = Math.ceil(lines.length * lh + padY * 2);
  g.font = font; g.fillStyle = g.strokeStyle = o.color || '#18181c'; g.textBaseline = 'middle';
  g.textAlign = o.stamp ? 'center' : 'left';
  lines.forEach((l, i) => g.fillText(l, o.stamp ? c.width / 2 : padX, padY + lh * (i + .5)));
  if (o.stamp) { // khung đôi bo góc như con dấu
    const r = px * .25, lw = px * .09;
    g.lineWidth = lw; roundRect(g, lw, lw, c.width - lw * 2, c.height - lw * 2, r); g.stroke();
    g.lineWidth = lw * .45; roundRect(g, lw * 3, lw * 3, c.width - lw * 6, c.height - lw * 6, r * .7); g.stroke();
  }
  const url = c.toDataURL('image/png'), id = 't' + (++seq) + Math.random().toString(36).slice(2, 5);
  update(s => { s.signatures.set(id, { id, kind: o.kind || 'text', text, style: o, hidden: true, url, bytes: dataURLToBytes(url), aspect: c.width / c.height, params: { color: o.color } }); });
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
