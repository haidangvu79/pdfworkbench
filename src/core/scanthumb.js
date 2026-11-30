// Thumbnail nhanh cho trang "scan": trang chỉ gồm 1 ảnh JPEG phủ kín.
// Lấy thẳng JPEG gốc trong file (pdf-lib, không giải mã) rồi để trình duyệt giải mã sẵn ở cỡ nhỏ
// (createImageBitmap + resizeWidth, chạy ngoài luồng giao diện). Nhanh hơn nhiều so với để pdf.js
// giải mã toàn bộ ảnh 300 dpi chỉ để vẽ một ô 260 px. Trang không đúng dạng này -> trả null (dùng pdf.js).
import { PDFDocument, PDFName, PDFArray, PDFRawStream, PDFNumber, decodePDFRawStream } from 'pdf-lib';

const docs = new WeakMap(); // bytes của nguồn -> Promise<PDFDocument | null> (form vừa điền = bytes mới)
const docOf = s => {
  if (!docs.has(s.bytes)) docs.set(s.bytes, s.encrypted ? Promise.resolve(null) : PDFDocument.load(s.bytes, { updateMetadata: false }).catch(() => null));
  return docs.get(s.bytes);
};
const name = v => v?.toString?.() || '';
const num = v => v instanceof PDFNumber ? v.asNumber() : NaN;

/** JPEG + thông tin trang, hoặc null nếu trang không phải "1 ảnh JPEG phủ kín" */
async function scanImage(s, idx) {
  if (typeof createImageBitmap !== 'function') return null;
  const doc = await docOf(s); if (!doc) return null;
  const page = doc.getPage(idx), res = page.node.Resources(); if (!res) return null;
  if (res.lookup(PDFName.of('Font'))) return null; // có chữ thật -> để pdf.js vẽ
  const xo = res.lookup(PDFName.of('XObject')); if (!xo) return null;
  const keys = xo.keys(); if (keys.length !== 1) return null;
  const img = xo.lookup(keys[0]); if (!(img instanceof PDFRawStream)) return null;
  const d = img.dict, filter = d.lookup(PDFName.of('Filter'));
  const f = filter instanceof PDFArray ? (filter.size() === 1 ? name(filter.get(0)) : '') : name(filter);
  if (name(d.lookup(PDFName.of('Subtype'))) !== '/Image' || f !== '/DCTDecode') return null;
  if (!['/DeviceRGB', '/DeviceGray'].includes(name(d.lookup(PDFName.of('ColorSpace'))))) return null; // CMYK… : màu dễ sai
  if (d.lookup(PDFName.of('SMask')) || d.lookup(PDFName.of('Mask')) || d.lookup(PDFName.of('Decode'))) return null;
  // nội dung trang phải đúng là: q W 0 0 H X Y cm /Ảnh Do Q  (ảnh phủ kín trang)
  const contents = page.node.Contents(); if (!contents) return null;
  const streams = contents instanceof PDFArray ? contents.asArray().map(r => doc.context.lookup(r)) : [contents];
  let text = '';
  for (const st of streams) {
    if (!(st instanceof PDFRawStream)) return null;
    if (st.contents.length > 2000) return null; // trang scan có nội dung rất ngắn
    text += new TextDecoder('latin1').decode(decodePDFRawStream(st).decode()) + '\n';
  }
  const m = /^\s*q\s+([-\d.]+)\s+0\s+0\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+cm\s+(\/\S+)\s+Do\s+Q\s*$/.exec(text);
  if (!m || m[5] !== name(keys[0])) return null;
  const { width: W, height: H, x: X0, y: Y0 } = page.getMediaBox();
  const [w, h, x, y] = m.slice(1, 5).map(Number), tol = Math.max(W, H) * .01;
  if (Math.abs(w - W) > tol || Math.abs(h - H) > tol || Math.abs(x - X0) > tol || Math.abs(y - Y0) > tol) return null;
  if (num(d.lookup(PDFName.of('BitsPerComponent'))) !== 8) return null;
  return { jpeg: img.contents, W, H, rot: ((page.getRotation().angle % 360) + 360) % 360 };
}

/** dataURL thumbnail (cạnh dài = size px) hoặc null */
export async function scanThumb(s, idx, size) {
  let info;
  try { info = await scanImage(s, idx); } catch { return null; }
  if (!info) return null;
  const side = info.rot % 180 !== 0, pw = side ? info.H : info.W, ph = side ? info.W : info.H;
  const k = size / Math.max(pw, ph), cw = Math.max(1, Math.round(pw * k)), ch = Math.max(1, Math.round(ph * k));
  const [iw, ih] = side ? [ch, cw] : [cw, ch]; // cỡ ảnh trước khi xoay
  let bmp;
  try { bmp = await createImageBitmap(new Blob([info.jpeg], { type: 'image/jpeg' }), { resizeWidth: iw, resizeHeight: ih, resizeQuality: 'medium' }); }
  catch { return null; }
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const g = c.getContext('2d');
  g.translate(cw / 2, ch / 2); g.rotate(info.rot * Math.PI / 180); g.drawImage(bmp, -iw / 2, -ih / 2, iw, ih);
  bmp.close();
  const url = c.toDataURL('image/jpeg', .85); c.width = c.height = 0;
  const ds = document.documentElement.dataset; ds.scanThumbs = +(ds.scanThumbs || 0) + 1; // đếm, cho test / chẩn đoán
  return url;
}
