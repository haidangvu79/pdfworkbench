// Chuẩn hoá ảnh đầu vào về PNG/JPG (định dạng pdf-lib nhúng được) và sửa xoay EXIF.
import { PDFDocument } from 'pdf-lib';
import { toDataURL, loadImg, dataURLToBytes } from './util.js';

export function exifOrientation(b) {
  try { return readOrientation(b); } catch { return 1; } // EXIF hỏng: coi như không xoay
}

function readOrientation(b) {
  if (b[0] !== 0xFF || b[1] !== 0xD8) return 1;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let o = 2;
  while (o + 4 < b.length) {
    if (b[o] !== 0xFF) return 1;
    const mk = b[o + 1], len = v.getUint16(o + 2);
    if (mk === 0xE1 && v.getUint32(o + 4) === 0x45786966) { // "Exif"
      const t = o + 10, le = v.getUint16(t) === 0x4949, g16 = x => v.getUint16(x, le);
      const ifd = t + v.getUint32(t + 4, le), n = g16(ifd);
      for (let i = 0; i < n; i++) { const e = ifd + 2 + i * 12; if (g16(e) === 0x0112) return g16(e + 8); }
      return 1;
    }
    if (mk === 0xDA) return 1; // tới dữ liệu ảnh mà chưa thấy EXIF
    o += 2 + len;
  }
  return 1;
}

/** Trình duyệt dễ tính hơn pdf-lib: JPG hơi lỗi vẫn hiện được nhưng không nhúng được vào PDF. */
async function jpgEmbeddable(bytes) {
  try { await (await PDFDocument.create()).embedJpg(bytes); return true; } catch { return false; }
}

export async function normalizeImage(bytes, type) {
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
  const isJpg = bytes[0] === 0xFF && bytes[1] === 0xD8;
  const srcMime = isPng ? 'image/png' : isJpg ? 'image/jpeg' : (type || 'image/png');
  const url = await toDataURL(bytes, srcMime), img = await loadImg(url);
  const w = img.naturalWidth, h = img.naturalHeight;
  if (isPng || (isJpg && exifOrientation(bytes) === 1 && await jpgEmbeddable(bytes))) return { bytes, mime: srcMime, w, h, url };

  // WEBP/GIF/BMP… hoặc JPG có EXIF xoay -> vẽ lại qua canvas (trình duyệt tự áp EXIF)
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (isJpg) { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); }
  g.drawImage(img, 0, 0);
  const mime = isJpg ? 'image/jpeg' : 'image/png', out = c.toDataURL(mime, .92);
  return { bytes: dataURLToBytes(out), mime, w, h, url: out };
}
