// Xử lý ảnh dùng chung (chữ ký, máy scan…). Thuần JS, không cần OpenCV.

/** Nền giấy: lấy giá trị sáng nhất mỗi ô 32px, làm mượt rồi nội suy song tuyến. */
export function backgroundMap(L, w, h, bs = 32) {
  const gw = Math.ceil(w / bs), gh = Math.ceil(h / bs), grid = new Float32Array(gw * gh);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = ((y / bs) | 0) * gw + ((x / bs) | 0), v = L[y * w + x];
    if (v > grid[i]) grid[i] = v;
  }
  const sm = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    let s = 0, n = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const xx = x + i, yy = y + j;
      if (xx >= 0 && yy >= 0 && xx < gw && yy < gh) { s += grid[yy * gw + xx]; n++; }
    }
    sm[y * gw + x] = Math.max(s / n, grid[y * gw + x] * .97); // không để nét mực kéo nền xuống
  }
  const bg = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(gh - 1, Math.max(0, y / bs - .5)), y0 = fy | 0, y1 = Math.min(gh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(gw - 1, Math.max(0, x / bs - .5)), x0 = fx | 0, x1 = Math.min(gw - 1, x0 + 1), tx = fx - x0;
      const a = sm[y0 * gw + x0] * (1 - tx) + sm[y0 * gw + x1] * tx, b = sm[y1 * gw + x0] * (1 - tx) + sm[y1 * gw + x1] * tx;
      bg[y * w + x] = Math.max(1, a * (1 - ty) + b * ty);
    }
  }
  return bg;
}


export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Độ sáng (0..255) của từng điểm ảnh. */
export function luminance(d, n) {
  const L = new Float32Array(n);
  for (let i = 0; i < n; i++) L[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2];
  return L;
}

/** Ngưỡng Otsu trên mảng độ sáng. */
export function otsu(L) {
  const hist = new Float64Array(256);
  for (let i = 0; i < L.length; i++) hist[L[i] | 0]++;
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sB = 0, wB = 0, best = 0, th = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = L.length - wB; if (!wF) break;
    sB += t * hist[t];
    const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2;
    if (v > best) { best = v; th = t; }
  }
  return th;
}

/** Canvas mới từ ảnh/canvas, cạnh dài tối đa max px. */
export function fitCanvas(img, max) {
  const w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height, k = Math.min(1, max / Math.max(w0, h0));
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w0 * k)); c.height = Math.max(1, Math.round(h0 * k));
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}
