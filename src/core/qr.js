// Đọc mã QR trên một trang PDF / ảnh (chạy hoàn toàn trên máy bằng jsQR, hỗ trợ mọi trình duyệt kể cả Safari/Firefox).
// Quét toàn trang ở 150 dpi trước; nếu trang có mã QR nhỏ không nhận được ngay, tự dò vùng mã 2D (codes.js)
// và phóng to vùng đó ở 250 dpi để giải mã chính xác.
import jsQR from 'jsqr';
import { pageToCanvas } from './output.js';
import { findCodeRegions } from './codes.js';

function decodeCanvas(c, inversionAttempts = 'dontInvert') {
  const g = c.getContext('2d', { willReadFrequently: true });
  const img = g.getImageData(0, 0, c.width, c.height);
  const res = jsQR(img.data, c.width, c.height, { inversionAttempts });
  return res?.data?.trim() || null;
}

/** Trả về nội dung chuỗi của mã QR đầu tiên tìm thấy trên trang `p`, hoặc null nếu không có. */
export async function pageQr(p) {
  const c = await pageToCanvas(p, 150, { overlays: false });
  if (!c?.width || !c?.height) return null;
  try {
    const direct = decodeCanvas(c, 'dontInvert');
    if (direct) return direct;
    // thử dò vùng mã nhỏ (2D code) rồi cắt vùng đó ở độ phân giải cao hơn (250 dpi)
    const regs = findCodeRegions(c);
    if (regs.length) {
      const hi = await pageToCanvas(p, 250, { overlays: false });
      try {
        for (const r of regs) {
          const pad = .02;
          const x = Math.max(0, Math.floor((r.x - pad) * hi.width));
          const y = Math.max(0, Math.floor((r.y - pad) * hi.height));
          const w = Math.min(hi.width - x, Math.ceil((r.w + pad * 2) * hi.width));
          const h = Math.min(hi.height - y, Math.ceil((r.h + pad * 2) * hi.height));
          if (w < 20 || h < 20) continue;
          const crop = document.createElement('canvas');
          const scale = Math.max(1, Math.min(2, 320 / Math.min(w, h)));
          crop.width = Math.round(w * scale); crop.height = Math.round(h * scale);
          const cg = crop.getContext('2d', { willReadFrequently: true });
          cg.fillStyle = '#fff'; cg.fillRect(0, 0, crop.width, crop.height);
          cg.drawImage(hi, x, y, w, h, 0, 0, crop.width, crop.height);
          const hit = decodeCanvas(crop, 'attemptBoth');
          crop.width = crop.height = 0;
          if (hit) return hit;
        }
      } finally { hi.width = hi.height = 0; }
    }
    return decodeCanvas(c, 'attemptBoth');
  } finally {
    c.width = c.height = 0;
  }
}
