// Nhận dạng chữ (OCR) bằng Tesseract.js:
// - Bản PWA: tải bộ máy & dữ liệu ngôn ngữ khi cần lần đầu rồi lưu cache offline.
// - Bản 1 file có OCR (build:ocr): toàn bộ bộ máy WASM + 3 ngôn ngữ nhúng sẵn dạng Blob, chạy cả trên file://.
import { store } from './store.js';
import { kinds } from './kinds.js';
import { ocrCache } from './textlayer.js';
import { loadScript } from './loadscript.js';
import { inlineOcr } from 'virtual:inline-ocr';

export const OCR_LANGS = ['vie', 'fra', 'eng'];
export const ocrAvailable = () => __INLINE_OCR__ || (__PWA__ && /^https?:$/.test(location.protocol));

let worker = null, workerLangs = '', onProg = null;
let inlineTessUrl = null, inlineWorkerUrl = null;

async function getWorker(langs) {
  const id = langs.join('+');
  if (worker && workerLangs === id) return worker;
  if (worker) { await worker.terminate(); worker = null; }
  if (__INLINE_OCR__ && inlineOcr) {
    inlineTessUrl ??= URL.createObjectURL(new Blob([inlineOcr.tesseract], { type: 'text/javascript' }));
    // Chặn fetch nội bộ trong Worker cho dữ liệu ngôn ngữ nhúng sẵn + ghép nhân WASM trước worker.min.js
    // -> không cần importScripts hay tải mạng, chạy hoàn toàn offline trên file://
    if (!inlineWorkerUrl) {
      const langShim = `const __IL=${JSON.stringify(inlineOcr.langs)},__OF=self.fetch;self.fetch=(u,o)=>{const m=String(u).match(/^https:\\/\\/inline\\.local\\/(\\w+)\\.traineddata\\.gz$/);if(m&&__IL[m[1]]){const s=atob(__IL[m[1]]),b=new Uint8Array(s.length);for(let i=0;i<s.length;i++)b[i]=s.charCodeAt(i);return Promise.resolve(new Response(b,{status:200}));}return __OF(u,o);};`;
      inlineWorkerUrl = URL.createObjectURL(new Blob([langShim + '\n' + inlineOcr.core + '\n' + inlineOcr.worker], { type: 'text/javascript' }));
    }
    const { createWorker } = await loadScript(inlineTessUrl, 'Tesseract');
    worker = await createWorker(langs, 1, {
      workerPath: inlineWorkerUrl,
      langPath: 'https://inline.local',
      gzip: true, cacheMethod: 'none', workerBlobURL: false,
      logger: m => onProg?.(m),
    });
    workerLangs = id;
    return worker;
  }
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
  if (!ocrAvailable()) throw new Error('OCR unavailable');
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
