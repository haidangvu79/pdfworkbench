// Tạo PDF / ảnh từ danh sách trang và lưu ra máy.
import { PDFDocument, degrees } from 'pdf-lib';
import { store, getSetting } from './store.js';
import { kinds } from './kinds.js';
import { zipStore } from './zip.js';
import { safeName, dataURLToBytes } from './util.js';
import { t } from './i18n.js';
import { drawOverlaysPdf, drawOverlaysCanvas, hasRedaction } from './overlays.js';
import { openPdf } from './pdfjs.js';
import { contentFrame } from './kinds.js';
import { ocrCache, hasNativeText } from './textlayer.js';
import { applyCanvas, applyPdf, hasCropFit } from './crop.js';

// Việc dài (nhiều trang): báo tiến độ và nhường luồng giao diện ~60 ms một lần để app không đơ.
let onProgress = null;
/** Giao diện đăng ký nơi hiện tiến độ (vd: dòng chữ trên màn chờ). */
export const setProgressHandler = fn => { onProgress = fn; };
let lastYield = 0;
export async function step(key, i, n) {
  if (performance.now() - lastYield < 60) return;
  onProgress?.(t(key, { i, n }));
  await new Promise(r => setTimeout(r));
  lastYield = performance.now();
}

/** Bố cục trang cho ảnh khi chèn vào PDF (cài đặt dùng chung). */
export const layoutOptions = () => ({ size: getSetting('layout.size', 'a4'), margin: getSetting('layout.margin', '18') });

export async function buildPdf(pages, opts = layoutOptions()) {
  const out = await PDFDocument.create(), cache = new Map();
  for (const [i, p] of pages.entries()) {
    await step('prog.build', i + 1, pages.length);
    const s = store.sources.get(p.src);
    const page = await kinds[s.kind].addToPdf(out, s, p.idx, cache, opts);
    if (__PWA__) { // trang đã OCR (và chưa có chữ thật) -> thêm lớp chữ ẩn để tìm kiếm được
      const ocr = ocrCache.get(p.src + ':' + p.idx);
      if (ocr?.lines.length && contentFrame.has(page) && !(await hasNativeText(p))) {
        const { drawTextLayer } = await import('./ocrtext.js');
        await drawTextLayer(out, page, contentFrame.get(page), ocr.lines);
      }
    }
    if (p.rot) page.setRotation(degrees((page.getRotation().angle + p.rot) % 360));
    if (p.ov?.length) await drawOverlaysPdf(out, page, p.ov, cache);
    if (hasCropFit(p)) await applyPdf(out, page, p, contentFrame.get(page)); // cắt lề / đổi khổ: sau cùng
  }
  out.setProducer('PDF Workbench (local)');
  const redacted = new Set(pages.map((p, i) => hasRedaction(p) ? i : -1).filter(i => i >= 0));
  return redacted.size ? flattenPages(await out.save(), redacted) : out.save();
}

const FLATTEN_DPI = 200;
/** Trang có ô che đen: vẽ lại cả trang thành ảnh -> chữ, ảnh, lớp chữ OCR bên dưới bị xoá thật,
 *  không thể copy hay bóc lớp ra được. Các trang khác giữ nguyên. */
async function flattenPages(bytes, indices) {
  const js = await openPdf({ data: bytes.slice() });
  const src = await PDFDocument.load(bytes), fin = await PDFDocument.create();
  for (let i = 0; i < src.getPageCount(); i++) {
    if (!indices.has(i)) { const [cp] = await fin.copyPages(src, [i]); fin.addPage(cp); continue; }
    await step('prog.flatten', i + 1, src.getPageCount());
    const pg = await js.getPage(i + 1), vp1 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: FLATTEN_DPI / 72 });
    const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: g, viewport: vp }).promise;
    const img = await fin.embedJpg(dataURLToBytes(c.toDataURL('image/jpeg', .9)));
    c.width = c.height = 0; pg.cleanup();
    fin.addPage([vp1.width, vp1.height]).drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
  }
  await js.destroy();
  fin.setProducer('PDF Workbench (local)');
  return fin.save();
}

/** crop = false: trang đầy đủ, không cắt lề / đổi khổ (trình sửa trang cần toạ độ theo trang đầy đủ) */
export async function pageToCanvas(p, dpi = 150, { overlays = true, crop = true } = {}) {
  const s = store.sources.get(p.src);
  let c = await kinds[s.kind].toCanvas(s, p.idx, p.rot, dpi);
  if (overlays && p.ov?.length) c = drawOverlaysCanvas(c, p.ov);
  return crop && hasCropFit(p) ? applyCanvas(c, p, dpi) : c;
}

export const baseName = () => safeName(getSetting('outName', '')) || t('out.default');

export function saveBlobDefault(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
let saver = saveBlobDefault;
/** Giao diện có thể thay cách lưu (vd: điện thoại -> chia sẻ / Lưu vào Tệp). */
export const setSaver = fn => { saver = fn; };

export function download(data, name, type = 'application/octet-stream') {
  saver(data instanceof Blob ? data : new Blob([data], { type }), name);
}

/** 1 file -> tải thẳng; nhiều file -> gói .zip. outs: [{ name, data, type }] */
export function saveOutputs(outs, zipName) {
  if (outs.length === 1) download(outs[0].data, outs[0].name, outs[0].type);
  else download(zipStore(outs), zipName, 'application/zip');
}
