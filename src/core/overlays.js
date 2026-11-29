// Lớp phủ trên trang (hiện có: chữ ký). Toạ độ lưu theo trang ĐANG HIỂN THỊ
// (đã tính cả góc xoay), chuẩn hoá 0..1, gốc trên-trái:
//   { type:'sig', sig, cx, cy, w, angle, opacity }  — cx,cy: tâm; w: bề rộng / bề rộng trang
import { degrees, BlendMode } from 'pdf-lib';
import { store } from './store.js';
import { loadImg } from './util.js';
import { contentFrame } from './kinds.js';

// Điểm (dx,dy) trên trang hiển thị -> toạ độ PDF (chưa xoay, gốc dưới-trái) của trang xoay R độ
export function toUser(dx, dy, R, W, H) {
  switch (R) {
    case 90: return [dy, dx];
    case 180: return [W - dx, dy];
    case 270: return [W - dy, H - dx];
    default: return [dx, H - dy];
  }
}

export async function drawOverlaysPdf(out, page, ov, cache) {
  const R = ((page.getRotation().angle % 360) + 360) % 360;
  // toạ độ lớp phủ tính theo vùng nội dung (trang ảnh có lề: chỉ vùng ảnh), khớp với bản xem trước
  const box = contentFrame.get(page)?.box || page.getCropBox(), W = box.width, H = box.height;
  const [Dw, Dh] = R % 180 ? [H, W] : [W, H];
  for (const o of ov) {
    const s = store.signatures.get(o.sig); if (!s) continue;
    const key = 'sig:' + o.sig;
    if (!cache.has(key)) cache.set(key, await out.embedPng(s.bytes));
    const w = o.w * Dw, h = w / s.aspect, a = o.angle || 0, rad = a * Math.PI / 180;
    // góc dưới-trái của ảnh (trên trang hiển thị, trục y hướng xuống) sau khi nghiêng a độ
    const ox = -w / 2, oy = h / 2;
    const dx = o.cx * Dw + ox * Math.cos(rad) - oy * Math.sin(rad);
    const dy = o.cy * Dh + ox * Math.sin(rad) + oy * Math.cos(rad);
    const [ux, uy] = toUser(dx, dy, R, W, H);
    page.drawImage(cache.get(key), {
      x: box.x + ux, y: box.y + uy, width: w, height: h,
      rotate: degrees(R - a), opacity: o.opacity ?? .95, blendMode: BlendMode.Multiply,
    });
  }
}

export async function drawOverlaysCanvas(c, ov) {
  const g = c.getContext('2d'), W = c.width, H = c.height;
  for (const o of ov) {
    const s = store.signatures.get(o.sig); if (!s) continue;
    const img = await loadImg(s.url), w = o.w * W, h = w / s.aspect;
    g.save();
    g.globalAlpha = o.opacity ?? .95; g.globalCompositeOperation = 'multiply';
    g.translate(o.cx * W, o.cy * H); g.rotate((o.angle || 0) * Math.PI / 180);
    g.drawImage(img, -w / 2, -h / 2, w, h);
    g.restore();
  }
  return c;
}
