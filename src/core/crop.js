// Cắt lề và đổi khổ trang.
//   p.crop = { cx, cy, w, h }: vùng giữ lại, tỉ lệ 0..1 theo trang hiển thị KHI CHƯA XOAY (p.rot = 0),
//            nên xoay trang sau khi cắt vẫn đúng. Lớp phủ (chữ ký…) vẫn tính theo trang đầy đủ.
//   p.fit  = 'a4' | 'letter': đặt nội dung (sau khi cắt) vào giữa một trang khổ đó, tự chọn dọc / ngang.
// Áp dụng ở 2 nơi: canvas (thumbnail, xem trước, xuất ảnh) và PDF (khi lưu).
import { degrees } from 'pdf-lib';
import { toUser } from './overlays.js';

export const PAPER = { a4: [595.28, 841.89], letter: [612, 792] };
export const hasCropFit = p => !!(p.crop || p.fit);

/** Vùng theo trang chưa xoay -> theo trang đang hiển thị (xoay rot độ theo chiều kim đồng hồ) */
export function rotRect(r, rot) {
  let { cx, cy, w, h } = r;
  for (let k = ((rot / 90) % 4 + 4) % 4; k > 0; k--) [cx, cy, w, h] = [1 - cy, cx, h, w];
  return { cx, cy, w, h };
}
export const unrotRect = (r, rot) => rotRect(r, (360 - rot) % 360);

/** Canvas của trang đầy đủ (đã xoay, đã vẽ lớp phủ) -> canvas đã cắt / đặt vào khổ giấy */
export function applyCanvas(c, p, dpi) {
  let out = c;
  if (p.crop) {
    const r = rotRect(p.crop, p.rot);
    const x = Math.max(0, Math.round((r.cx - r.w / 2) * c.width)), y = Math.max(0, Math.round((r.cy - r.h / 2) * c.height));
    const w = Math.max(1, Math.min(c.width - x, Math.round(r.w * c.width))), h = Math.max(1, Math.min(c.height - y, Math.round(r.h * c.height)));
    out = document.createElement('canvas'); out.width = w; out.height = h;
    out.getContext('2d').drawImage(c, x, y, w, h, 0, 0, w, h);
  }
  if (p.fit && PAPER[p.fit]) {
    let [PW, PH] = PAPER[p.fit].map(v => Math.round(v * dpi / 72));
    if (out.width > out.height) [PW, PH] = [PH, PW];
    const k = Math.min(PW / out.width, PH / out.height), w = out.width * k, h = out.height * k;
    const f = document.createElement('canvas'); f.width = PW; f.height = PH;
    const g = f.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, PW, PH);
    g.imageSmoothingQuality = 'high'; g.drawImage(out, (PW - w) / 2, (PH - h) / 2, w, h);
    out = f;
  }
  return out;
}

/** Trang PDF vừa tạo trong `out` (đã xoay, đã vẽ lớp phủ) -> cắt (đổi MediaBox/CropBox) rồi đặt vào khổ giấy. */
export async function applyPdf(out, page, p, frame) {
  const R = ((page.getRotation().angle % 360) + 360) % 360;
  if (p.crop) {
    const box = frame?.box || page.getCropBox(), W = box.width, H = box.height;
    const [Dw, Dh] = R % 180 ? [H, W] : [W, H], r = rotRect(p.crop, p.rot);
    const a = toUser((r.cx - r.w / 2) * Dw, (r.cy - r.h / 2) * Dh, R, W, H), b = toUser((r.cx + r.w / 2) * Dw, (r.cy + r.h / 2) * Dh, R, W, H);
    const x = box.x + Math.min(a[0], b[0]), y = box.y + Math.min(a[1], b[1]), w = Math.abs(a[0] - b[0]), h = Math.abs(a[1] - b[1]);
    page.setMediaBox(x, y, w, h); page.setCropBox(x, y, w, h);
  }
  if (!(p.fit && PAPER[p.fit])) return page;
  const mb = page.getCropBox(), [dw, dh] = R % 180 ? [mb.height, mb.width] : [mb.width, mb.height];
  let [PW, PH] = PAPER[p.fit]; if (dw > dh) [PW, PH] = [PH, PW];
  const s = Math.min(PW / dw, PH / dh), ox = (PW - dw * s) / 2, oy = (PH - dh * s) / 2;
  const emb = await out.embedPage(page, { left: mb.x, bottom: mb.y, right: mb.x + mb.width, top: mb.y + mb.height });
  const idx = out.getPages().indexOf(page), np = out.insertPage(idx, [PW, PH]);
  out.removePage(idx + 1);
  const w = mb.width * s, h = mb.height * s;
  const at = { 0: [ox, oy, 0], 90: [ox, oy + w, -90], 180: [ox + w, oy + h, 180], 270: [ox + h, oy, 90] }[R];
  np.drawPage(emb, { x: at[0], y: at[1], xScale: s, yScale: s, rotate: degrees(at[2]) });
  return np;
}

/** Tự tìm vùng nội dung trên canvas trang (đã xoay): bỏ viền đen của máy scan, rồi lấy khung chứa mọi nét mực.
 *  pad: lề chừa thêm (tỉ lệ cạnh ngắn). Trả về vùng theo trang đang hiển thị, hoặc null nếu không có gì để cắt. */
export function autoCropRect(c, pad = .02) {
  const W = c.width, H = c.height, d = c.getContext('2d').getImageData(0, 0, W, H).data;
  const L = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) L[i] = (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000;
  const dark = (x0, y0, x1, y1) => { let n = 0, t = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++, t++) if (L[y * W + x] < 80) n++; return n / Math.max(1, t); };
  let l = 0, r = W, top = 0, b = H; // 1) bỏ viền tối ở mép (tối đa 15% mỗi phía)
  while (l < W * .15 && dark(l, top, l + 1, b) > .6) l++;
  while (r > W * .85 && dark(r - 1, top, r, b) > .6) r--;
  while (top < H * .15 && dark(l, top, r, top + 1) > .6) top++;
  while (b > H * .85 && dark(l, b - 1, r, b) > .6) b--;
  const m = 2; l += m; r -= m; top += m; b -= m; // bỏ thêm 2px nhoè ở mép viền
  // 2) khung chứa nét mực (bỏ qua chấm lẻ: hàng / cột cần ≥ 0,2% điểm mực)
  const ink = v => v < 200;
  const rowHas = y => { let n = 0; for (let x = l; x < r; x++) if (ink(L[y * W + x])) n++; return n > Math.max(1, (r - l) * .002); };
  const colHas = x => { let n = 0; for (let y = top; y < b; y++) if (ink(L[y * W + x])) n++; return n > Math.max(1, (b - top) * .002); };
  let y0 = top; while (y0 < b && !rowHas(y0)) y0++;
  let y1 = b - 1; while (y1 > y0 && !rowHas(y1)) y1--;
  let x0 = l; while (x0 < r && !colHas(x0)) x0++;
  let x1 = r - 1; while (x1 > x0 && !colHas(x1)) x1--;
  if (y0 >= y1 || x0 >= x1) return null; // trang trắng
  const p = pad * Math.min(W, H);
  x0 = Math.max(l, x0 - p); y0 = Math.max(top, y0 - p); x1 = Math.min(r, x1 + 1 + p); y1 = Math.min(b, y1 + 1 + p);
  const w = (x1 - x0) / W, h = (y1 - y0) / H;
  if (w > .97 && h > .97) return null; // gần như không có lề
  return { cx: (x0 + x1) / 2 / W, cy: (y0 + y1) / 2 / H, w, h };
}
