// Tạo PDF / ảnh từ danh sách trang và lưu ra máy.
import { PDFDocument, degrees } from 'pdf-lib';
import { store, getSetting } from './store.js';
import { kinds } from './kinds.js';
import { zipStore } from './zip.js';
import { safeName } from './util.js';
import { t } from './i18n.js';
import { drawOverlaysPdf, drawOverlaysCanvas } from './overlays.js';
import { contentFrame } from './kinds.js';
import { ocrCache, hasNativeText } from './textlayer.js';

/** Bố cục trang cho ảnh khi chèn vào PDF (cài đặt dùng chung). */
export const layoutOptions = () => ({ size: getSetting('layout.size', 'a4'), margin: getSetting('layout.margin', '18') });

export async function buildPdf(pages, opts = layoutOptions()) {
  const out = await PDFDocument.create(), cache = new Map();
  for (const p of pages) {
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
  }
  out.setProducer('PDF Workbench (local)');
  return out.save();
}

export async function pageToCanvas(p, dpi = 150, { overlays = true } = {}) {
  const s = store.sources.get(p.src);
  const c = await kinds[s.kind].toCanvas(s, p.idx, p.rot, dpi);
  return overlays && p.ov?.length ? drawOverlaysCanvas(c, p.ov) : c;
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
