// Công thức xử lý hàng loạt: áp cùng một chuỗi bước cho nhiều file, mỗi file ra một kết quả.
//   recipe = { rotate: 0|90|180|270, removeBlank, ocr: [langs] | null, redact: { cats, terms } | null,
//              numbers: { pos, fmt } | null, watermark: { text, opacity, color } | null,
//              output: 'pdf' | 'png' | 'jpeg', dpi, name: '{name}_…' }
import { loadFile } from './importers.js';
import { releaseSource } from './release.js';
import { buildPdf, pageToCanvas } from './output.js';
import { isBlank } from './pagecheck.js';
import { findSensitive } from './sensitive.js';
import { decorate } from './decorate.js';
import { ocrPage, ocrAvailable } from './ocr.js';
import { hasNativeText } from './textlayer.js';
import { canvasToBytes, safeName, stripExt, pad } from './util.js';
import { zipStore } from './zip.js';

export const EMPTY_RECIPE = { rotate: 0, removeBlank: false, ocr: null, redact: null, numbers: null, watermark: null, output: 'pdf', dpi: 150, name: '{name}' };

const fileName = (pattern, name, i) => safeName((pattern || '{name}')
  .replace('{name}', stripExt(name)).replace('{date}', new Date().toISOString().slice(0, 10)).replace('{n}', pad(i + 1, 2))) || 'document';

/**
 * @param files     File[]
 * @param progress  (i, n, step) => void
 * @returns { outs: [{ name, data, type }], errors: [msg] }
 */
export async function runRecipe(files, r, progress = () => {}) {
  const outs = [], errors = [], seen = {};
  const uniqueName = (base, ext) => {
    const key = base + ext;
    seen[key] = (seen[key] || 0) + 1;
    return seen[key] > 1 ? `${base}_${seen[key]}${ext}` : key;
  };
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    let loaded = null;
    try {
      progress(i, files.length, 'open');
      loaded = await loadFile(f);
      let pages = loaded.pages;
      if (r.rotate) pages = pages.map(p => ({ ...p, rot: (p.rot + r.rotate) % 360 }));
      if (r.removeBlank) { progress(i, files.length, 'blank'); const keep = []; for (const p of pages) if (!(await isBlank(p))) keep.push(p); pages = keep; }
      if (!pages.length) throw new Error('empty');
      if (r.ocr?.length && ocrAvailable()) {
        for (const p of pages) { progress(i, files.length, 'ocr'); if (!(await hasNativeText(p))) await ocrPage(p, r.ocr); }
      }
      if (r.redact) {
        progress(i, files.length, 'redact');
        for (const m of await findSensitive(pages, r.redact.cats || [], r.redact.terms || [])) {
          const rr = m.rect; m.p.ov = [...(m.p.ov || []), { type: 'rect', mode: 'redact', cx: rr.x + rr.w / 2, cy: rr.y + rr.h / 2, w: rr.w, h: rr.h }];
        }
      }
      if (r.numbers || r.watermark) {
        progress(i, files.length, 'decorate');
        const map = await decorate(pages, { numbers: r.numbers, watermark: r.watermark });
        pages = pages.map(p => ({ ...p, ov: map.get(p.id) }));
      }
      progress(i, files.length, 'save');
      const base = fileName(r.name, f.name, i);
      if (r.output === 'pdf') outs.push({ name: uniqueName(base, '.pdf'), data: await buildPdf(pages), type: 'application/pdf' });
      else {
        const ext = r.output === 'png' ? '.png' : '.jpg';
        const imgs = [];
        for (let k = 0; k < pages.length; k++) {
          const c = await pageToCanvas(pages[k], +r.dpi || 150);
          imgs.push({ name: `${base}_${pad(k + 1)}${ext}`, data: await canvasToBytes(c, 'image/' + r.output) });
          c.width = c.height = 0;
        }
        if (imgs.length === 1) outs.push({ ...imgs[0], name: uniqueName(`${base}_001`, ext), type: 'image/' + r.output });
        else outs.push({ name: uniqueName(base, '.zip'), data: new Uint8Array(await zipStore(imgs).arrayBuffer()), type: 'application/zip' });
      }
    } catch (e) {
      errors.push(`${f.name}: ${e.message === 'empty' ? '—' : e.message}`);
    } finally {
      if (loaded) releaseSource(loaded.sourceId); // dọn bộ nhớ: nguồn tạm không nằm trên bàn
    }
  }
  return { outs, errors };
}
