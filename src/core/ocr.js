// Nhận dạng chữ (OCR) bằng Tesseract.js — chỉ có trong bản PWA: các file nặng (bộ máy ~3 MB,
// dữ liệu ngôn ngữ 0,7–3 MB mỗi thứ tiếng) được tải lần đầu khi cần rồi lưu lại để dùng offline.
import { store } from './store.js';
import { kinds } from './kinds.js';
import { ocrCache } from './textlayer.js';
import { loadScript } from './loadscript.js';

export const OCR_LANGS = ['vie', 'fra', 'eng'];
export const ocrAvailable = () => __PWA__ && /^https?:$/.test(location.protocol);

let worker = null, workerLangs = '', onProg = null;

async function getWorker(langs) {
  const id = langs.join('+');
  if (worker && workerLangs === id) return worker;
  if (worker) { await worker.terminate(); worker = null; }
  const { createWorker } = await loadScript(new URL('./ocr/tesseract.min.js', location.href).href, 'Tesseract');
  worker = await createWorker(langs, 1, {
    workerPath: new URL('./ocr/worker.min.js', location.href).href,
    corePath: new URL('./ocr/core', location.href).href,
    langPath: new URL('./ocr/lang', location.href).href,
    gzip: true, cacheMethod: 'none', workerBlobURL: false,
    logger: m => onProg?.(m),
  });
  workerLangs = id;
  return worker;
}

/** OCR một trang; kết quả lưu vào ocrCache theo khung trang gốc. */
export async function ocrPage(p, langs, progress) {
  if (!__PWA__) throw new Error('OCR unavailable');
  const s = store.sources.get(p.src);
  if (s.kind === 'blank') return null;
  onProg = m => { if (m.status === 'recognizing text') progress?.(m.progress); };
  const w = await getWorker(langs);
  const rot = (((p.rot || 0) % 360) + 360) % 360;
  const c = await kinds[s.kind].toCanvas(s, p.idx, rot, 250);
  const { data } = await w.recognize(c);
  const W = c.width, H = c.height;
  const lines = (data.lines || []).filter(l => l.text.trim() && l.confidence > 20).map(l => ({
    str: l.text.trim().normalize('NFC'), rot,
    x: l.bbox.x0 / W, y: l.bbox.y0 / H, w: (l.bbox.x1 - l.bbox.x0) / W, h: (l.bbox.y1 - l.bbox.y0) / H,
    words: l.words.filter(wd => wd.text.trim()).map(wd => ({ str: wd.text.normalize('NFC'), x: wd.bbox.x0 / W, y: wd.bbox.y0 / H, w: (wd.bbox.x1 - wd.bbox.x0) / W, h: (wd.bbox.y1 - wd.bbox.y0) / H })),
  }));
  c.width = c.height = 0;
  const res = { lines, langs, rot };
  ocrCache.set(p.src + ':' + p.idx, res);
  return res;
}

export async function stopOcr() { if (worker) { await worker.terminate(); worker = null; workerLangs = ''; } }
