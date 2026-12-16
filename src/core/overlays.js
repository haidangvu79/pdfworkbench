// Lớp phủ trên trang. Toạ độ theo trang ĐANG HIỂN THỊ (đã tính góc xoay), chuẩn hoá 0..1, gốc trên-trái.
//   { type:'sig',  sig, cx, cy, w, angle, opacity }      ảnh: chữ ký, chữ, con dấu, nét vẽ (store.signatures)
//   { type:'rect', cx, cy, w, h, mode, opacity, fill? }  mode: 'highlight' | 'white' | 'redact'; fill: màu che (#rrggbb, ô 'white' khi sửa chữ trên nền màu)
//   sig có thể có blend: 'normal' (chữ sửa lại: giữ đúng màu, không nhân với nền)
//   w: bề rộng / bề rộng trang; h (rect): chiều cao / chiều cao trang
// Ô 'redact' (và ô che có erase): khi xuất, chữ bên dưới bị xoá thật khỏi nội dung trang (core/redact.js);
// không làm được an toàn thì cả trang được chuyển thành ảnh (output.js).
import { degrees, BlendMode, rgb, StandardFonts, PDFHexString, PDFString } from 'pdf-lib';
import { store } from './store.js';
import { loadImg } from './util.js';
import { contentFrame } from './kinds.js';
import { embedVecFont } from './ttfembed.js';

export const RECT_STYLE = {
  highlight: { color: [1, .88, .2], css: '#ffe033', opacity: .45, blend: 'multiply' },
  white: { color: [1, 1, 1], css: '#ffffff', opacity: 1, blend: 'normal' },
  redact: { color: [0, 0, 0], css: '#000000', opacity: 1, blend: 'normal' },
};
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
export const rectCss = o => o.fill || (RECT_STYLE[o.mode] || RECT_STYLE.highlight).css;
/**
 * Xoay trang d độ (bội số của 90, dương = theo chiều kim đồng hồ) KÈM các lớp phủ của nó.
 * Toạ độ lớp phủ là phần của trang đang hiển thị (đã xoay), nên phải đổi theo, nếu không ô che / chữ ký
 * sẽ lệch khỏi chỗ cũ (và chữ đã che đen sẽ lộ ra). Khung cắt (p.crop) lưu theo trang chưa xoay: giữ nguyên.
 * @param ar  tỉ lệ rộng/cao của trang CHƯA xoay (aspectOf); không biết thì coi như A4 dọc
 */
export function rotatePage(p, d, ar = Math.SQRT1_2) {
  const steps = (((d / 90) % 4) + 4) % 4;
  let disp = (((p.rot || 0) % 180) ? 1 / ar : ar); // rộng/cao của trang đang hiển thị
  let ov = p.ov;
  for (let k = 0; k < steps && ov?.length; k++) {
    ov = ov.map(o => {
      const n = { ...o, cx: 1 - o.cy, cy: o.cx };              // (x, y) -> (1 - y, x)
      if (o.type === 'note') return n;                        // ghi chú: chỉ là 1 điểm
      if (o.type === 'rect') { n.w = o.h; n.h = o.w; }          // khung thẳng: đổi rộng / cao
      else { n.w = o.w * disp; n.angle = ((o.angle || 0) + 90) % 360; } // ảnh: giữ kích thước thật, xoay theo trang
      return n;
    });
    disp = 1 / disp;
  }
  p.rot = (((p.rot || 0) + d) % 360 + 360) % 360;
  if (ov) p.ov = ov;
}

// trang phải 'làm phẳng' khi xuất (thành ảnh) để chữ bên dưới bị xoá thật: có ô che đen, hoặc ô che của
// chức năng sửa chữ được đánh dấu erase (xoá hẳn chữ cũ)
export const hasRedaction = p => !!p.ov?.some(o => o.type === 'rect' && (o.mode === 'redact' || o.erase));

/** các ô che (che đen + xoá hẳn chữ cũ khi sửa) của trang, thành đa giác trong toạ độ PDF của `page` */
export const redactPolys = (page, ov) => rectPolys(page, (ov || []).filter(o => o.type === 'rect' && (o.mode === 'redact' || o.erase)));
/** các ô chữ nhật (lớp phủ) thành đa giác trong toạ độ PDF của `page` */
export function rectPolys(page, rects) {
  const R = ((page.getRotation().angle % 360) + 360) % 360;
  const box = contentFrame.get(page)?.box || page.getCropBox(), W = box.width, H = box.height;
  const [Dw, Dh] = R % 180 ? [H, W] : [W, H];
  return rects.map(o => {
    const rad = (o.angle || 0) * Math.PI / 180, w = o.w * Dw, h = o.h * Dh, cx = o.cx * Dw, cy = o.cy * Dh;
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
      const x = sx * w / 2, y = sy * h / 2;
      const [ux, uy] = toUser(cx + x * Math.cos(rad) - y * Math.sin(rad), cy + x * Math.sin(rad) + y * Math.cos(rad), R, W, H);
      return [box.x + ux, box.y + uy];
    });
  });
}

// Điểm (dx,dy) trên trang hiển thị -> toạ độ PDF (chưa xoay, gốc dưới-trái) của trang xoay R độ
export function toUser(dx, dy, R, W, H) {
  switch (R) {
    case 90: return [dy, dx];
    case 180: return [W - dx, dy];
    case 270: return [W - dy, H - dx];
    default: return [dx, H - dy];
  }
}

/** góc dưới-trái (trên trang hiển thị) của khung w×h tâm (cx,cy), nghiêng a độ */
function bottomLeft(cx, cy, w, h, a) {
  const rad = a * Math.PI / 180, ox = -w / 2, oy = h / 2;
  return [cx + ox * Math.cos(rad) - oy * Math.sin(rad), cy + ox * Math.sin(rad) + oy * Math.cos(rad)];
}

export async function drawOverlaysPdf(out, page, ov, cache) {
  const R = ((page.getRotation().angle % 360) + 360) % 360;
  // toạ độ lớp phủ tính theo vùng nội dung (trang ảnh có lề: chỉ vùng ảnh), khớp với bản xem trước
  const box = contentFrame.get(page)?.box || page.getCropBox(), W = box.width, H = box.height;
  const [Dw, Dh] = R % 180 ? [H, W] : [W, H];
  for (const o of ov) {
    const a = o.angle || 0;
    if (o.type === 'note') { addNoteAnnot(out, page, o, toUser(o.cx * Dw, o.cy * Dh, R, W, H), box); continue; }
    if (o.type === 'rect') {
      const st = RECT_STYLE[o.mode] || RECT_STYLE.highlight, w = o.w * Dw, h = o.h * Dh;
      const [ux, uy] = toUser(...bottomLeft(o.cx * Dw, o.cy * Dh, w, h, a), R, W, H);
      page.drawRectangle({ x: box.x + ux, y: box.y + uy, width: w, height: h, rotate: degrees(R - a),
        color: rgb(...(o.fill ? hexRgb(o.fill) : st.color)), opacity: o.opacity ?? st.opacity, blendMode: st.blend === 'multiply' ? BlendMode.Multiply : BlendMode.Normal });
      continue;
    }
    const s = store.signatures.get(o.sig); if (!s) continue;
    if (s.vec && await drawVectorText(out, page, o, s, { R, W, H, Dw, Dh, box, cache })) continue;
    const key = 'sig:' + o.sig;
    if (!cache.has(key)) cache.set(key, await out.embedPng(s.bytes));
    const w = o.w * Dw, h = w / s.aspect;
    const [ux, uy] = toUser(...bottomLeft(o.cx * Dw, o.cy * Dh, w, h, a), R, W, H);
    page.drawImage(cache.get(key), {
      x: box.x + ux, y: box.y + uy, width: w, height: h,
      rotate: degrees(R - a), opacity: o.opacity ?? .95, blendMode: o.blend === 'normal' ? BlendMode.Normal : BlendMode.Multiply,
    });
  }
}

/** Ghi chú -> chú thích PDF thật (biểu tượng ghi chú, mở ra đọc được ở mọi trình đọc PDF) */
function addNoteAnnot(out, page, o, [ux, uy], box) {
  if (!o.text?.trim()) return;
  const S = 20, x = box.x + ux, y = box.y + uy;
  const d = new Date(), z = n => String(n).padStart(2, '0');
  const ref = out.context.register(out.context.obj({
    Type: 'Annot', Subtype: 'Text', Rect: [x, y - S, x + S, y], Name: 'Comment', Open: false,
    Contents: PDFHexString.fromText(o.text.trim()), C: hexRgb(/^#[0-9a-f]{6}$/i.test(o.color) ? o.color : '#ffc83d'),
    F: 4 | 8 | 16, // in được, không phóng to / xoay theo trang
    M: PDFString.of(`D:${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`),
  }));
  page.node.addAnnot(ref);
}

// Chữ thật (font chuẩn PDF, không cần nhúng): đúng vị trí, cỡ, màu, góc nghiêng như ảnh xem trước.
// Trả về false nếu chữ có ký tự font chuẩn không ghi được (vd. tiếng Việt) -> dùng ảnh như cũ.
const STD_NAME = {
  Helvetica: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'],
  Times: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'],
  Courier: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'],
};
async function drawVectorText(out, page, o, s, { R, W, H, Dw, Dh, box, cache }) {
  const v = s.vec, name = STD_NAME[v.std]?.[(v.bold ? 1 : 0) + (v.italic ? 2 : 0)];
  if (!name) return false;
  const lines = String(s.text).normalize('NFC').split('\n');
  // 1) font chuẩn PDF (không nhúng gì) nếu mọi ký tự nằm trong bảng mã chuẩn (tiếng Pháp, Anh…)
  // 2) không thì font Arimo / Tinos / Cousine có dấu tiếng Việt, nhúng vào file (~25 KB / kiểu chữ)
  let font = null;
  const key = 'std:' + name;
  if (!cache.has(key)) cache.set(key, await out.embedFont(StandardFonts[name]));
  try { lines.forEach(l => cache.get(key).encodeText(l)); font = cache.get(key); } catch { /* ký tự ngoài bảng mã chuẩn */ }
  font ??= embedVecFont(out, cache, v.std, v.bold, v.italic, s.text);
  if (!font) return false;
  const a = o.angle || 0, rad = a * Math.PI / 180, w = o.w * Dw, h = w / s.aspect, size = h * v.em;
  const cx = o.cx * Dw, cy = o.cy * Dh, color = rgb(...hexRgb(/^#[0-9a-f]{6}$/i.test(v.color) ? v.color : '#18181c'));
  lines.forEach((l, i) => {
    if (!l) return;
    // điểm đầu đường chân chữ trong khung ảnh (gốc trên-trái, y xuống) -> quanh tâm -> nghiêng -> toạ độ PDF
    const lx = v.left * w - w / 2, ly = (v.base + i * v.lh) * h - h / 2;
    const dx = cx + lx * Math.cos(rad) - ly * Math.sin(rad), dy = cy + lx * Math.sin(rad) + ly * Math.cos(rad);
    const [ux, uy] = toUser(dx, dy, R, W, H);
    page.drawText(l, { x: box.x + ux, y: box.y + uy, size, font, color, rotate: degrees(R - a), opacity: o.opacity ?? 1 });
  });
  return true;
}

export async function drawOverlaysCanvas(c, ov) {
  const g = c.getContext('2d'), W = c.width, H = c.height;
  for (const o of ov) {
    g.save();
    g.translate(o.cx * W, o.cy * H); g.rotate((o.angle || 0) * Math.PI / 180);
    if (o.type === 'note') { // biểu tượng ghi chú nhỏ
      const k = Math.max(8, Math.min(W, H) * .03); g.fillStyle = o.color || '#ffc83d'; g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = Math.max(1, k / 12);
      g.beginPath(); g.roundRect?.(0, 0, k, k * .8, k * .15) ?? g.rect(0, 0, k, k * .8); g.fill(); g.stroke();
    } else if (o.type === 'rect') {
      const st = RECT_STYLE[o.mode] || RECT_STYLE.highlight;
      g.globalAlpha = o.opacity ?? st.opacity; g.globalCompositeOperation = st.blend === 'multiply' ? 'multiply' : 'source-over';
      g.fillStyle = o.fill || st.css; g.fillRect(-o.w * W / 2, -o.h * H / 2, o.w * W, o.h * H);
    } else {
      const s = store.signatures.get(o.sig);
      if (s) {
        const img = await loadImg(s.url), w = o.w * W, h = w / s.aspect;
        g.globalAlpha = o.opacity ?? .95; g.globalCompositeOperation = o.blend === 'normal' ? 'source-over' : 'multiply';
        g.drawImage(img, -w / 2, -h / 2, w, h);
      }
    }
    g.restore();
  }
  return c;
}
