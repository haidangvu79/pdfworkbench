// Máy scan tài liệu (không cần OpenCV):
//   detectQuad()  tìm 4 góc tờ giấy: ngưỡng Otsu -> vùng sáng liền mạch lớn nhất -> 4 điểm cực trị
//   warp()        nắn phối cảnh bằng phép biến đổi homography (nội suy song tuyến)
//   enhance()     làm phẳng nền giấy (khử bóng), tăng tương phản: màu / xám / đen trắng
import { backgroundMap, luminance, otsu, smooth, fitCanvas } from './imgproc.js';

export const SRC_MAX = 3000;   // ảnh gốc được thu nhỏ còn tối đa 3000 px (đủ nét, đỡ tốn RAM điện thoại)
const OUT_MAX = 2339;          // ≈ A4 ở 200 dpi
const DETECT = 360;            // ảnh nhỏ dùng để dò góc

/** Ảnh (File) -> canvas đã xoay đúng chiều EXIF, cạnh dài ≤ SRC_MAX. */
export async function loadScanImage(file) {
  let img;
  try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    img = await new Promise((ok, no) => {
      const fr = new FileReader();
      fr.onload = () => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = fr.result; };
      fr.readAsDataURL(file);
    });
  }
  const c = fitCanvas(img, SRC_MAX); img.close?.();
  return c;
}

/** -> [[x,y] TL, TR, BR, BL] theo toạ độ của canvas */
export function detectQuad(canvas) {
  const s = fitCanvas(canvas, DETECT), w = s.width, h = s.height, n = w * h;
  const L = luminance(s.getContext('2d').getImageData(0, 0, w, h).data, n);
  const th = otsu(L), mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) mask[i] = L[i] > th ? 1 : 0;

  // vùng sáng liền mạch lớn nhất (tờ giấy thường sáng hơn mặt bàn)
  const label = new Int32Array(n), queue = new Int32Array(n);
  let best = 0, bestSize = 0, cur = 0;
  for (let i = 0; i < n; i++) {
    if (!mask[i] || label[i]) continue;
    cur++; let qh = 0, qt = 0, size = 0; queue[qt++] = i; label[i] = cur;
    while (qh < qt) {
      const p = queue[qh++], x = p % w; size++;
      if (x > 0 && mask[p - 1] && !label[p - 1]) { label[p - 1] = cur; queue[qt++] = p - 1; }
      if (x < w - 1 && mask[p + 1] && !label[p + 1]) { label[p + 1] = cur; queue[qt++] = p + 1; }
      if (p >= w && mask[p - w] && !label[p - w]) { label[p - w] = cur; queue[qt++] = p - w; }
      if (p < n - w && mask[p + w] && !label[p + w]) { label[p + w] = cur; queue[qt++] = p + w; }
    }
    if (size > bestSize) { bestSize = size; best = cur; }
  }
  const k = canvas.width / w;
  if (bestSize < n * .12) return defaultQuad(canvas);

  let tl = [0, 0, Infinity], br = [0, 0, -Infinity], tr = [0, 0, -Infinity], bl = [0, 0, Infinity];
  for (let i = 0; i < n; i++) {
    if (label[i] !== best) continue;
    const x = i % w, y = (i / w) | 0, sp = x + y, df = x - y;
    if (sp < tl[2]) tl = [x, y, sp];
    if (sp > br[2]) br = [x, y, sp];
    if (df > tr[2]) tr = [x, y, df];
    if (df < bl[2]) bl = [x, y, df];
  }
  const q = [tl, tr, br, bl].map(([x, y]) => [(x + .5) * k, (y + .5) * k]);
  return quadArea(q) > canvas.width * canvas.height * .1 ? q : defaultQuad(canvas);
}

export const defaultQuad = (c, m = .04) => [[c.width * m, c.height * m], [c.width * (1 - m), c.height * m], [c.width * (1 - m), c.height * (1 - m)], [c.width * m, c.height * (1 - m)]];
export const fullQuad = c => defaultQuad(c, 0);

function quadArea(q) {
  let a = 0;
  for (let i = 0; i < 4; i++) { const [x1, y1] = q[i], [x2, y2] = q[(i + 1) % 4]; a += x1 * y2 - x2 * y1; }
  return Math.abs(a) / 2;
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Homography: điểm (u,v) của ảnh đích -> (x,y) trong ảnh gốc. Giải hệ 8 ẩn. */
function homography(dst, src) {
  const A = [], B = [];
  for (let i = 0; i < 4; i++) {
    const [u, v] = dst[i], [x, y] = src[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); B.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); B.push(y);
  }
  for (let c = 0; c < 8; c++) { // khử Gauss có chọn trụ
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
      B[r] -= f * B[c];
    }
  }
  return B.map((b, i) => b / A[i][i]);
}

/** Nắn tờ giấy về hình chữ nhật. */
export function warp(src, quad) {
  const [tl, tr, br, bl] = quad;
  let W = Math.max(dist(tl, tr), dist(bl, br)), H = Math.max(dist(tl, bl), dist(tr, br));
  const k = Math.min(1, OUT_MAX / Math.max(W, H)); W = Math.max(8, Math.round(W * k)); H = Math.max(8, Math.round(H * k));
  const h = homography([[0, 0], [W, 0], [W, H], [0, H]], quad);
  const sw = src.width, sh = src.height, sd = src.getContext('2d').getImageData(0, 0, sw, sh).data;
  const out = new ImageData(W, H), od = out.data;
  for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) {
    const z = h[6] * u + h[7] * v + 1;
    let x = (h[0] * u + h[1] * v + h[2]) / z, y = (h[3] * u + h[4] * v + h[5]) / z;
    x = Math.min(sw - 1.001, Math.max(0, x)); y = Math.min(sh - 1.001, Math.max(0, y));
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = (y0 * sw + x0) * 4, j = i + sw * 4, o = (v * W + u) * 4;
    for (let c = 0; c < 3; c++) {
      const a = sd[i + c] * (1 - fx) + sd[i + 4 + c] * fx, b = sd[j + c] * (1 - fx) + sd[j + 4 + c] * fx;
      od[o + c] = a * (1 - fy) + b * fy;
    }
    od[o + 3] = 255;
  }
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  c.getContext('2d').putImageData(out, 0, 0);
  return c;
}

/** mode: 'color' | 'gray' | 'bw' | 'original' */
export function enhance(canvas, mode) {
  if (mode === 'original') return canvas;
  const w = canvas.width, h = canvas.height, n = w * h;
  const img = canvas.getContext('2d').getImageData(0, 0, w, h), d = img.data;
  const L = luminance(d, n), bg = backgroundMap(L, w, h, Math.max(24, Math.round(Math.max(w, h) / 60)));
  const curve = v => 255 * Math.pow(Math.min(1, Math.max(0, (v - .06) / .9)), 1.35); // giấy trắng hẳn, chữ đậm hơn
  for (let i = 0; i < n; i++) {
    const k = 255 / bg[i], o = i * 4;
    if (mode === 'color') { for (let c = 0; c < 3; c++) d[o + c] = curve(Math.min(1, d[o + c] * k / 255)); }
    else if (mode === 'gray') { d[o] = d[o + 1] = d[o + 2] = curve(Math.min(1, L[i] * k / 255)); }
    else { const ink = smooth(.1, .3, 1 - L[i] / bg[i]); d[o] = d[o + 1] = d[o + 2] = 255 * (1 - ink); }
  }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').putImageData(img, 0, 0);
  return c;
}

export function rotate90(canvas, times = 1) {
  let c = canvas;
  for (let t = 0; t < ((times % 4) + 4) % 4; t++) {
    const r = document.createElement('canvas'); r.width = c.height; r.height = c.width;
    const g = r.getContext('2d'); g.translate(r.width, 0); g.rotate(Math.PI / 2); g.drawImage(c, 0, 0); c = r;
  }
  return c;
}
