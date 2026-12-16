// Dò vùng có mã 2 chiều (2D-Doc / DataMatrix, QR) trên ảnh trang, để khi nén giữ vùng đó đủ nét.
// Không giải mã, chỉ nhận dạng "kết cấu" của mã: ô vuông nhỏ đen / trắng xen kẽ dày đặc theo cả 2 chiều,
// tỉ lệ đen khoảng một nửa, gần như chỉ có 2 màu. Chữ thường ít đen hơn nhiều; ảnh chụp ít chuyển màu gắt.
// Nhận nhầm (vd. chữ rất đậm) chỉ làm vùng đó nén ít hơn — vô hại; bỏ sót thì mã có thể hỏng như trước.

/**
 * @param src  canvas (hoặc ImageBitmap) của trang / ảnh, nên ở khoảng 100–200 dpi
 * @param mmPerPx  kích thước 1 điểm ảnh (mm) — để chọn cỡ ô dò; không biết thì ước theo khổ A4
 * @returns [{ x, y, w, h }] theo phần (0..1) của ảnh, đã nới thêm lề yên tĩnh
 */
export function findCodeRegions(src, mmPerPx) {
  const W0 = src.width, H0 = src.height;
  if (!W0 || !H0) return [];
  // làm việc trên bản xám ~ 6 px/mm (≈150 dpi) để ổn định và nhanh
  mmPerPx ||= 297 / Math.max(W0, H0);
  const k = Math.min(1, (1 / 6) / mmPerPx), W = Math.max(1, Math.round(W0 * k)), H = Math.max(1, Math.round(H0 * k));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(src, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  const L = new Uint8Array(W * H);
  for (let i = 0, j = 0; i < L.length; i++, j += 4) L[i] = (d[j] * 299 + d[j + 1] * 587 + d[j + 2] * 114) / 1000;
  c.width = c.height = 0;

  const mmpp = mmPerPx / k, cell = Math.max(8, Math.round(4 / mmpp)); // ô dò ~4 mm
  const cw = Math.ceil(W / cell), ch = Math.ceil(H / cell), hit = new Uint8Array(cw * ch);
  for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
    const x0 = cx * cell, y0 = cy * cell, x1 = Math.min(W, x0 + cell), y1 = Math.min(H, y0 + cell), n = (x1 - x0) * (y1 - y0);
    if (n < cell * cell * .5) continue;
    let dark = 0, mid = 0, th = 0, tv = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const v = L[y * W + x], b = v < 128;
      if (b) dark++;
      if (v > 70 && v < 185) mid++;
      if (x > x0 && b !== (L[y * W + x - 1] < 128)) th++;
      if (y > y0 && b !== (L[(y - 1) * W + x] < 128)) tv++;
    }
    const fd = dark / n, fm = mid / n, rh = th / n, rv = tv / n;
    // đen 28–75 %, nhiều chuyển màu theo cả 2 chiều, ít điểm xám giữa
    if (fd > .28 && fd < .75 && rh > .07 && rv > .07 && fm < .45) hit[cy * cw + cx] = 1;
  }
  // gom các ô liền nhau (kể cả chéo); giữ cụm đủ lớn (≥ ~8 mm) và gần vuông
  const seen = new Uint8Array(cw * ch), out = [];
  for (let i = 0; i < hit.length; i++) {
    if (!hit[i] || seen[i]) continue;
    const st = [i]; seen[i] = 1;
    let x0 = cw, y0 = ch, x1 = 0, y1 = 0, cnt = 0;
    while (st.length) {
      const j = st.pop(), x = j % cw, y = (j / cw) | 0; cnt++;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, q = ny * cw + nx;
        if (nx >= 0 && ny >= 0 && nx < cw && ny < ch && hit[q] && !seen[q]) { seen[q] = 1; st.push(q); }
      }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (bw < 2 || bh < 2 || cnt < 4) continue;                 // < ~8 mm
    if (bw / bh > 2.2 || bh / bw > 2.2) continue;              // dải dài: dòng chữ đậm, gạch chân…
    if (cnt / (bw * bh) < .5) continue;                        // thưa: không phải một khối mã
    if (bw * cell * mmpp > 80 || bh * cell * mmpp > 80) continue; // > 8 cm: ảnh lớn / mảng tối, không phải mã
    const m = 1; // nới 1 ô (vùng yên tĩnh quanh mã)
    out.push({ x: Math.max(0, (x0 - m) * cell / W), y: Math.max(0, (y0 - m) * cell / H),
      w: Math.min(1, (bw + 2 * m) * cell / W), h: Math.min(1, (bh + 2 * m) * cell / H) });
  }
  return out;
}
