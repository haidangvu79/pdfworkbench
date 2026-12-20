// Nén PDF (cho các trang web giới hạn kích thước file). Hai cách:
//   'images' : giữ nguyên chữ / vector, chỉ nén lại các ảnh bên trong: thu nhỏ ảnh quá nét
//              (theo dpi tối đa) và lưu lại dạng JPEG chất lượng thấp hơn. Ảnh nào nén ra lớn hơn thì giữ ảnh cũ.
//   'raster' : vẽ lại mỗi trang thành 1 ảnh JPEG — nhỏ nhất với file scan, nhưng không còn chọn / tìm chữ được.
// compressToTarget(): thử dần các mức cho tới khi file ≤ giới hạn.
// Không bao giờ trả về file lớn hơn bản gốc.
import { findCodeRegions } from './codes.js';
import { PDFDocument, PDFName, PDFRawStream, PDFNumber, PDFArray, PDFRef, decodePDFRawStream } from 'pdf-lib';
import { openPdf } from './pdfjs.js';
import { dataURLToBytes } from './util.js';
import { step } from './output.js';

const A4_LONG_IN = 11.69; // cạnh dài trang A4 (inch): ảnh phủ kín trang ở D dpi có cạnh dài ~ D × 11,7 px
const name = v => v?.toString?.() || '';
const num = v => v instanceof PDFNumber ? v.asNumber() : NaN;

export const LEVELS = {
  light: { mode: 'images', dpi: 200, q: .82 },
  medium: { mode: 'images', dpi: 150, q: .72 },
  strong: { mode: 'images', dpi: 100, q: .6 },
  max: { mode: 'raster', dpi: 110, q: .6 },
};
// thứ tự thử khi có giới hạn kích thước (nhẹ -> mạnh)
const LADDER = [
  { mode: 'images', dpi: 200, q: .8 }, { mode: 'images', dpi: 150, q: .72 }, { mode: 'images', dpi: 110, q: .62 },
  { mode: 'images', dpi: 80, q: .55 }, { mode: 'raster', dpi: 130, q: .65 }, { mode: 'raster', dpi: 100, q: .55 },
  { mode: 'raster', dpi: 75, q: .5 }, { mode: 'raster', dpi: 60, q: .42 },
];

const toJpeg = (c, q) => new Promise(r => c.toBlob(b => b.arrayBuffer().then(a => r(new Uint8Array(a))), 'image/jpeg', q));

/** Giải mã không gian màu an toàn cho nén ảnh: DeviceRGB / DeviceGray / ICCBased (N=1,3) / Indexed (8-bit). */
function resolveColorSpace(csObj) {
  if (!csObj) return null;
  if (csObj instanceof PDFName) {
    const nm = csObj.toString();
    if (nm === '/DeviceRGB') return { kind: 'rgb', n: 3 };
    if (nm === '/DeviceGray') return { kind: 'gray', n: 1 };
    return null;
  }
  if (csObj instanceof PDFArray && csObj.size() >= 1) {
    const tag = name(csObj.lookup(0));
    if (tag === '/DeviceRGB') return { kind: 'rgb', n: 3 };
    if (tag === '/DeviceGray') return { kind: 'gray', n: 1 };
    if (tag === '/ICCBased' && csObj.size() >= 2) {
      const prof = csObj.lookup(1);
      const n = prof instanceof PDFRawStream ? num(prof.dict.lookup(PDFName.of('N'))) : NaN;
      if (n === 3) return { kind: 'rgb', n: 3 };
      if (n === 1) return { kind: 'gray', n: 1 };
    }
    if (tag === '/Indexed' && csObj.size() >= 4) {
      const base = resolveColorSpace(csObj.lookup(1));
      const hival = num(csObj.lookup(2));
      const lutObj = csObj.lookup(3);
      if (!base || base.kind === 'indexed' || !(hival >= 0 && hival <= 255)) return null;
      let lut = null;
      if (lutObj instanceof PDFRawStream) lut = decodePDFRawStream(lutObj).decode();
      else if (lutObj?.asBytes) lut = lutObj.asBytes();
      if (lut && lut.length >= (hival + 1) * base.n) return { kind: 'indexed', n: base.n, lut, hival };
    }
  }
  return null;
}

/** Ảnh trong PDF -> canvas (đã thu nhỏ nếu cần) hoặc null nếu loại ảnh này không xử lý được an toàn */
async function imageCanvas(stream, maxSide) {
  const d = stream.dict, W = num(d.lookup(PDFName.of('Width'))), H = num(d.lookup(PDFName.of('Height')));
  if (!(W > 0 && H > 0)) return null;
  const k = Math.min(1, maxSide / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
  const filter = d.lookup(PDFName.of('Filter')), filters = filter instanceof PDFArray ? filter.asArray().map(name) : filter ? [name(filter)] : [];
  const cs = resolveColorSpace(d.lookup(PDFName.of('ColorSpace'))), bpc = num(d.lookup(PDFName.of('BitsPerComponent')));
  if (d.lookup(PDFName.of('Decode')) || d.lookup(PDFName.of('ImageMask')) || !cs) return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (filters.length === 1 && filters[0] === '/DCTDecode' && cs.kind !== 'indexed') {
    const bmp = await createImageBitmap(new Blob([stream.contents], { type: 'image/jpeg' }), { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
    g.drawImage(bmp, 0, 0); bmp.close();
    return c;
  }
  if (filters.length === 1 && filters[0] === '/FlateDecode' && bpc === 8) {
    const raw = decodePDFRawStream(stream).decode(); // pdf-lib xử lý cả DecodeParms / Predictor
    const id = new ImageData(W, H), px = id.data;
    if (cs.kind === 'indexed') {
      if (raw.length < W * H) return null;
      const { lut, n, hival } = cs;
      for (let i = 0; i < W * H; i++) {
        const off = Math.min(hival, raw[i]) * n;
        px[i * 4] = lut[off]; px[i * 4 + 1] = lut[off + (n === 3 ? 1 : 0)]; px[i * 4 + 2] = lut[off + (n === 3 ? 2 : 0)]; px[i * 4 + 3] = 255;
      }
    } else {
      const n = cs.n;
      if (raw.length < W * H * n) return null;
      for (let i = 0, j = 0; i < W * H; i++, j += n) {
        px[i * 4] = raw[j]; px[i * 4 + 1] = raw[j + (n === 3 ? 1 : 0)]; px[i * 4 + 2] = raw[j + (n === 3 ? 2 : 0)]; px[i * 4 + 3] = 255;
      }
    }
    const full = document.createElement('canvas'); full.width = W; full.height = H;
    full.getContext('2d').putImageData(id, 0, 0);
    g.imageSmoothingQuality = 'high'; g.drawImage(full, 0, 0, w, h);
    full.width = full.height = 0;
    return c;
  }
  return null;
}

const CODE_SIDE = Math.round(200 * A4_LONG_IN); // ảnh có mã: không thu nhỏ dưới ~200 dpi
let keptCodes = 0; // số ảnh / trang giữ nét vì có mã (để báo cho người dùng)

async function compressImages(bytes, { dpi, q }) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const maxSide = Math.round(dpi * A4_LONG_IN);
  const all = doc.context.enumerateIndirectObjects();
  // ảnh dùng làm mặt nạ (SMask / Mask) phải giữ nguyên định dạng xám -> không đụng tới
  const masks = new Set();
  for (const [, o] of all) if (o instanceof PDFRawStream) for (const k of ['SMask', 'Mask']) { const v = o.dict.get(PDFName.of(k)); if (v instanceof PDFRef) masks.add(v.toString()); }
  const imgs = all.filter(([ref, o]) => o instanceof PDFRawStream && !masks.has(ref.toString()) && name(o.dict.lookup(PDFName.of('Subtype'))) === '/Image');
  let done = 0;
  for (const [ref, st] of imgs) {
    await step('prog.compress', ++done, imgs.length);
    let c, qq = q;
    try {
      const d = st.dict, W = num(d.lookup(PDFName.of('Width'))), H = num(d.lookup(PDFName.of('Height')));
      if (Math.max(W, H) > maxSide && maxSide < CODE_SIDE) {
        // sắp thu nhỏ mạnh: xem trước ở ~200 dpi; có mã 2D-Doc / QR thì dừng ở 200 dpi, chất lượng cao (mã còn đọc được)
        const probe = await imageCanvas(st, CODE_SIDE);
        if (probe && findCodeRegions(probe, 25.4 / 200).length) { c = probe; qq = Math.max(q, .85); keptCodes++; }
        else if (probe) { c = document.createElement('canvas'); const k = maxSide / Math.max(probe.width, probe.height);
          c.width = Math.max(1, Math.round(probe.width * k)); c.height = Math.max(1, Math.round(probe.height * k));
          const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(probe, 0, 0, c.width, c.height); probe.width = probe.height = 0; }
      } else c = await imageCanvas(st, maxSide);
    } catch { c = null; }
    if (!c) continue;
    const jpg = await toJpeg(c, qq);
    if (jpg.length >= st.contents.length * .95) { c.width = c.height = 0; continue; } // không lợi: giữ ảnh cũ
    const dict = { Type: 'XObject', Subtype: 'Image', Width: c.width, Height: c.height, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' };
    const ns = doc.context.stream(jpg, dict);
    for (const k of ['SMask', 'Intent', 'Interpolate']) { const v = st.dict.get(PDFName.of(k)); if (v) ns.dict.set(PDFName.of(k), v); }
    doc.context.assign(ref, ns);
    c.width = c.height = 0;
  }
  return doc.save({ useObjectStreams: true });
}

async function rasterize(bytes, { dpi, q }) {
  const js = await openPdf({ data: bytes.slice() }), out = await PDFDocument.create();
  try {
    for (let i = 1; i <= js.numPages; i++) {
      await step('prog.compress', i, js.numPages);
      const pg = await js.getPage(i), vp1 = pg.getViewport({ scale: 1 });
      // vẽ ở ≥ 150 dpi để dò mã, rồi thu về dpi đích cho ảnh nền
      const rd = Math.max(dpi, 150), vpr = pg.getViewport({ scale: rd / 72 });
      const r = document.createElement('canvas'); r.width = Math.ceil(vpr.width); r.height = Math.ceil(vpr.height);
      const gr = r.getContext('2d'); gr.fillStyle = '#fff'; gr.fillRect(0, 0, r.width, r.height);
      await pg.render({ canvasContext: gr, viewport: vpr }).promise;
      const codes = findCodeRegions(r, 25.4 / rd);
      const c = document.createElement('canvas'); c.width = Math.ceil(vp1.width * dpi / 72); c.height = Math.ceil(vp1.height * dpi / 72);
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(r, 0, 0, c.width, c.height); r.width = r.height = 0;
      const img = await out.embedJpg(dataURLToBytes(c.toDataURL('image/jpeg', q)));
      c.width = c.height = 0;
      const page = out.addPage([vp1.width, vp1.height]);
      page.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
      // vùng có mã 2D-Doc / QR: vẽ lại ở 300 dpi, JPEG chất lượng cao, đặt chồng lên đúng chỗ
      for (const b of codes) {
        const s3 = 300 / 72, x = b.x * vp1.width, y = b.y * vp1.height, w = b.w * vp1.width, h = b.h * vp1.height;
        const cc = document.createElement('canvas'); cc.width = Math.ceil(w * s3); cc.height = Math.ceil(h * s3);
        const gc = cc.getContext('2d'); gc.fillStyle = '#fff'; gc.fillRect(0, 0, cc.width, cc.height);
        await pg.render({ canvasContext: gc, viewport: pg.getViewport({ scale: s3, offsetX: -x * s3, offsetY: -y * s3 }) }).promise;
        const im = await out.embedJpg(dataURLToBytes(cc.toDataURL('image/jpeg', .9))); cc.width = cc.height = 0;
        page.drawImage(im, { x, y: vp1.height - y - h, width: w, height: h });
        keptCodes++;
      }
      pg.cleanup();
    }
  } finally { await js.destroy(); }
  out.setProducer('PDF Workbench (local)');
  return out.save({ useObjectStreams: true });
}

/** Nén theo một mức. Trả về { bytes, level } — không lớn hơn bản gốc. */
export async function compressPdf(bytes, level) {
  keptCodes = 0;
  const r = level.mode === 'raster' ? await rasterize(bytes, level) : await compressImages(bytes, level);
  // codes: số ảnh / vùng có mã 2D-Doc, QR được giữ nét
  return r.length < bytes.length ? { bytes: r, level, codes: keptCodes } : { bytes, level: null, codes: 0 };
}

/** Thử dần các mức (nhẹ -> mạnh) cho tới khi ≤ maxBytes. allowRaster = false: không bao giờ biến trang thành ảnh.
 *  Trả về { bytes, level, reached } — nếu không đạt thì là bản nhỏ nhất tìm được. */
export async function compressToTarget(bytes, maxBytes, { allowRaster = true } = {}) {
  if (bytes.length <= maxBytes) return { bytes, level: null, reached: true };
  let best = { bytes, level: null };
  for (const level of LADDER) {
    if (level.mode === 'raster' && !allowRaster) break;
    const r = await compressPdf(bytes, level);
    if (r.bytes.length < best.bytes.length) best = r;
    if (best.bytes.length <= maxBytes) return { ...best, reached: true };
  }
  return { ...best, reached: false };
}
