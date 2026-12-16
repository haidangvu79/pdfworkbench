// "Loại nguồn": mỗi loại trang (pdf, ảnh, trang trắng…) tự biết cách
//   thumb()     – tạo ảnh thu nhỏ
//   addToPdf()  – chèn vào PDF xuất ra
//   toCanvas()  – vẽ ra canvas (để xuất ảnh, OCR sau này…)
// Thêm loại mới (vd: trang văn bản, DOCX…) = thêm một mục vào object này.
import { PDFDocument } from 'pdf-lib';
import { A4, LETTER, loadImg, rotatedCanvas, dataURLToBytes } from './util.js';
import { rasterXfa, XfaRasterError } from './xfa.js';
import { scanThumb } from './scanthumb.js';
import { flattenedDoc } from './acroform.js';
import { t } from './i18n.js';

const PT_PER_PX = 0.75; // 96 dpi

/** Vùng nội dung gốc của mỗi trang PDF vừa tạo: { box, R } — dùng cho lớp chữ OCR. */
export const contentFrame = new WeakMap();
const RASTER_DPI = 200;

/** Nhúng ảnh; nếu pdf-lib từ chối (file hơi lỗi) thì vẽ lại qua canvas rồi thử lần nữa. */
async function embedImage(out, s) {
  try { return s.mime === 'image/png' ? await out.embedPng(s.bytes) : await out.embedJpg(s.bytes); }
  catch {
    const img = await loadImg(s.url), c = rotatedCanvas(img.naturalWidth, img.naturalHeight, 0, g => g.drawImage(img, 0, 0));
    return out.embedJpg(dataURLToBytes(c.toDataURL('image/jpeg', .92)));
  }
}

/** PDF có mã hoá (mật khẩu chủ sở hữu): pdf.js đọc được, pdf-lib thì không
 *  -> vẽ trang thành ảnh JPEG rồi chèn. Mất lớp chữ nhưng xuất được. */
async function addRasterPage(out, s, idx) {
  const page = await s.js.getPage(idx + 1);
  const vp1 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: RASTER_DPI / 72 });
  const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp }).promise;
  const img = await out.embedJpg(dataURLToBytes(c.toDataURL('image/jpeg', .9)));
  c.width = c.height = 0;
  const pdfPage = out.addPage([vp1.width, vp1.height]);
  pdfPage.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
  contentFrame.set(pdfPage, { box: { x: 0, y: 0, width: vp1.width, height: vp1.height }, R: 0 });
  return pdfPage;
}

async function xfaCanvas(s, idx, scale) {
  try { return await rasterXfa(s, idx, scale); }
  catch (e) { throw e instanceof XfaRasterError ? new Error(t('xfa.noRaster')) : e; }
}

// Bản đọc sẵn (pdf-lib) của file gốc: giữ lại giữa các lần dựng PDF (mở trình xem, lưu, tự lưu…) —
// đọc lại cả file mỗi lần rất tốn với file lớn. File có form: bản đã làm phẳng theo giá trị đang điền (không giữ).
const parsed = new WeakMap(); // bytes của nguồn -> Promise<PDFDocument>
async function sourceDoc(s, cache) {
  if (!cache.has(s)) {
    let doc = s.form && await flattenedDoc(s);
    if (!doc) {
      if (!parsed.has(s.bytes)) parsed.set(s.bytes, PDFDocument.load(s.bytes, { ignoreEncryption: true, updateMetadata: false }).catch(e => { parsed.delete(s.bytes); throw e; }));
      doc = await parsed.get(s.bytes);
    }
    cache.set(s, doc);
  }
  return cache.get(s);
}
const PRE = Symbol('pre');
/**
 * Chép trước, MỘT lượt cho mỗi file gốc, các trang PDF sắp dựng. pdf-lib chép từng trang một thì mỗi trang mang
 * theo bản sao riêng của font / ảnh dùng chung -> file ra phình to (vd. 30 trang chung 1 ảnh: 0,2 MB -> 5,4 MB),
 * dựng và mở chậm. Trang sẽ bị sửa nội dung (che thông tin, sửa chữ tại chỗ) vẫn chép riêng (tài nguyên riêng).
 * @param list  [{ s, idx }]
 */
export async function prepareCopies(out, list, cache) {
  const by = new Map();
  for (const { s, idx } of list) if (s?.kind === 'pdf' && !s.encrypted) (by.get(s) || by.set(s, []).get(s)).push(idx);
  const pre = new Map();
  for (const [s, idxs] of by) {
    if (idxs.length < 2) continue;
    const pages = await out.copyPages(await sourceDoc(s, cache), idxs), m = new Map();
    idxs.forEach((idx, k) => (m.get(idx) || m.set(idx, []).get(idx)).push(pages[k]));
    pre.set(s, m);
  }
  cache.set(PRE, pre);
}

export const kinds = {
  pdf: {
    async thumb(s, idx, size) {
      const fast = await scanThumb(s, idx, size); // trang scan: lấy thẳng ảnh JPEG, nhanh hơn nhiều
      if (fast) return fast;
      const page = await s.js.getPage(idx + 1);
      const v0 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: size / Math.max(v0.width, v0.height) });
      const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      page.cleanup();
      const url = c.toDataURL('image/jpeg', .85); c.width = c.height = 0;
      return url;
    },
    async addToPdf(out, s, idx, cache, _opts, own = false) {
      if (s.encrypted) return addRasterPage(out, s, idx); // pdf-lib không đọc được nội dung đã mã hoá
      const doc = await sourceDoc(s, cache);
      // trang đã chép sẵn cùng lượt với các trang khác của file (dùng chung font / ảnh, xem prepareCopies);
      // own: trang sẽ bị sửa nội dung -> bản chép riêng
      const q = !own && cache.get(PRE)?.get(s)?.get(idx);
      const page = q?.length ? q.shift() : (await out.copyPages(doc, [idx]))[0];
      out.addPage(page);
      contentFrame.set(page, { box: page.getCropBox(), R: ((page.getRotation().angle % 360) + 360) % 360 });
      return page;
    },
    async toCanvas(s, idx, rot, dpi) {
      const page = await s.js.getPage(idx + 1);
      const vp = page.getViewport({ scale: dpi / 72, rotation: (page.rotate + rot) % 360 });
      const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport: vp }).promise;
      return c;
    },
  },

  image: {
    thumb: s => s.url,
    async addToPdf(out, s, idx, cache, opts) {
      if (!cache.has(s)) cache.set(s, await embedImage(out, s));
      if (s.scan) opts = { size: 'a4', margin: 0 }; // trang scan: phủ kín A4, không lề
      const img = cache.get(s), m = +opts.margin || 0;
      let W, H, k;
      if (opts.size === 'fit') { k = PT_PER_PX; W = img.width * k + 2 * m; H = img.height * k + 2 * m; }
      else {
        const base = opts.size === 'letter' ? LETTER : A4;
        [W, H] = img.width > img.height ? [base[1], base[0]] : base;
        k = Math.min((W - 2 * m) / img.width, (H - 2 * m) / img.height);
      }
      const page = out.addPage([W, H]);
      const box = { x: (W - img.width * k) / 2, y: (H - img.height * k) / 2, width: img.width * k, height: img.height * k };
      page.drawImage(img, box);
      contentFrame.set(page, { box, R: 0 });
      return page;
    },
    async toCanvas(s, idx, rot) { // ảnh gốc: giữ nguyên độ phân giải
      const img = await loadImg(s.url);
      return rotatedCanvas(img.naturalWidth, img.naturalHeight, rot, g => g.drawImage(img, 0, 0));
    },
  },

  // Form XFA (Adobe LiveCycle): trang được dựng từ HTML rồi chụp thành ảnh (xem core/xfa.js)
  xfa: {
    async thumb(s, idx, size) {
      const v = (await s.js.getPage(idx + 1)).getViewport({ scale: 1 });
      try { return (await rasterXfa(s, idx, size / Math.max(v.width, v.height))).toDataURL('image/jpeg', .85); }
      catch (e) {
        if (!(e instanceof XfaRasterError)) throw e;
        const c = rotatedCanvas(Math.round(v.width / 3), Math.round(v.height / 3), 0, g => { g.fillStyle = '#555'; g.font = '14px sans-serif'; g.fillText('XFA', 12, 24); });
        return c.toDataURL();
      }
    },
    async addToPdf(out, s, idx) {
      const v = (await s.js.getPage(idx + 1)).getViewport({ scale: 1 });
      const c = await xfaCanvas(s, idx, RASTER_DPI / 72);
      const img = await out.embedJpg(dataURLToBytes(c.toDataURL('image/jpeg', .9)));
      c.width = c.height = 0;
      const page = out.addPage([v.width, v.height]);
      page.drawImage(img, { x: 0, y: 0, width: v.width, height: v.height });
      contentFrame.set(page, { box: { x: 0, y: 0, width: v.width, height: v.height }, R: 0 });
      return page;
    },
    async toCanvas(s, idx, rot, dpi) {
      const c = await xfaCanvas(s, idx, dpi / 72);
      return rot % 360 ? rotatedCanvas(c.width, c.height, rot, g => g.drawImage(c, 0, 0)) : c;
    },
  },

  blank: {
    thumb: () => rotatedCanvas(106, 150, 0).toDataURL(),
    addToPdf: out => out.addPage(A4),
    toCanvas: (s, idx, rot, dpi) => rotatedCanvas(Math.round(A4[0] * dpi / 72), Math.round(A4[1] * dpi / 72), rot),
  },
};
