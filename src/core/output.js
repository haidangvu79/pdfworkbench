// Tạo PDF / ảnh từ danh sách trang và lưu ra máy.
import { PDFDocument, degrees } from 'pdf-lib';
import { store, getSetting } from './store.js';
import { kinds } from './kinds.js';
import { zipStore } from './zip.js';
import { safeName, dataURLToBytes } from './util.js';
import { t } from './i18n.js';
import { drawOverlaysPdf, drawOverlaysCanvas, hasRedaction, redactPolys } from './overlays.js';
import { openPdf, pdfjsLib } from './pdfjs.js';
import { redactPage, inside, mul, ap } from './redact.js';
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
  const out = await PDFDocument.create(), cache = new Map(), jobs = [], rasterize = new Set();
  lastRedaction = null; fallbackWhy = [];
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
    if (hasRedaction(p)) await redactJob(out, page, p, i, jobs, rasterize);
    if (p.ov?.length) await drawOverlaysPdf(out, page, p.ov, cache);
    if (hasCropFit(p)) await applyPdf(out, page, p, contentFrame.get(page)); // cắt lề / đổi khổ: sau cùng
  }
  out.setProducer('PDF Workbench (local)');
  if (!jobs.length && !rasterize.size) return out.save();
  // trang đã che chỉ đúng vùng: kiểm tra lại; sai -> trả nội dung gốc, trang đó chuyển thành ảnh
  for (const j of await verifyRedactions(jobs)) { j.res.restore(); rasterize.add(j.i); }
  for (const j of jobs) if (!rasterize.has(j.i)) j.res.finalize();
  lastRedaction = { vector: jobs.length - jobs.filter(j => rasterize.has(j.i)).length, raster: rasterize.size,
    reasons: jobs.filter(j => rasterize.has(j.i)).map(j => j.why).concat(fallbackWhy) };
  // dựng lại file chỉ với những gì các trang còn dùng: nội dung gốc (chữ đã che) không còn nằm trong file
  return flattenPages(await out.save(), rasterize);
}

/** kết quả lần xuất gần nhất có che thông tin: { vector, raster, reasons } — để báo cho người dùng / test */
let lastRedaction = null;
export const redactionReport = () => lastRedaction;
if (typeof window !== 'undefined') window.__pdfwRedaction = redactionReport;
let fallbackWhy = [];

/** Che "chỉ đúng vùng" một trang; không làm được an toàn -> đánh dấu chuyển cả trang thành ảnh (như trước). */
async function redactJob(out, page, p, i, jobs, rasterize) {
  if (hasCropFit(p)) { rasterize.add(i); fallbackWhy.push('crop'); return; }
  const polys = redactPolys(page, p.ov);
  jobs.pre ??= await PDFDocument.create(); jobs.post ??= await PDFDocument.create();
  const [a] = await jobs.pre.copyPages(out, [out.getPageCount() - 1]); jobs.pre.addPage(a);
  const res = redactPage(out, page, polys);
  if (!res.ok) { jobs.pre.removePage(jobs.pre.getPageCount() - 1); rasterize.add(i); fallbackWhy.push(res.reason); return; }
  const [b] = await jobs.post.copyPages(out, [out.getPageCount() - 1]); jobs.post.addPage(b);
  jobs.push({ i, polys, res, k: jobs.length });
}

const VERIFY_SCALE = 1.5;
/** Kiểm tra từng trang đã che bằng pdf.js (độc lập với bộ lọc):
 *  1) không còn ký tự nào (kể cả chữ ẩn) có tâm nằm dưới ô che;
 *  2) ngoài ô che (và ngoài các ký tự đã bỏ), trang giống hệt bản trước khi lọc -> chữ còn lại không bị xê dịch.
 *  Trả về các trang KHÔNG đạt. */
async function verifyRedactions(jobs) {
  if (!jobs.length) return [];
  const bad = [];
  const pre = await openPdf({ data: await jobs.pre.save() }), post = await openPdf({ data: await jobs.post.save() });
  try {
    for (const j of jobs) {
      await step('prog.verify', j.k + 1, jobs.length);
      const [pa, pb] = await Promise.all([pre.getPage(j.k + 1), post.getPage(j.k + 1)]);
      const leak = globalThis.__pdfwFailVerify || await glyphsUnder(pb, j.polys); // (cờ cho test: thử đường quay về ảnh)
      if (leak) { j.why = 'leak'; bad.push(j); continue; }
      if (!(await sameOutside(pa, pb, j.polys, j.res.removedQuads))) { j.why = 'diff'; bad.push(j); continue; }
      pa.cleanup(); pb.cleanup();
    }
  } catch (e) { for (const j of jobs) if (!bad.includes(j)) { j.why = 'verify:' + e.message; bad.push(j); } }
  finally { await pre.destroy(); await post.destroy(); }
  return bad;
}

/** có ký tự (khác khoảng trắng) nào nằm dưới ô che không — đọc vị trí từng ký tự từ danh sách lệnh vẽ của pdf.js */
async function glyphsUnder(pg, polys) {
  const OPS = pdfjsLib.OPS, list = await pg.getOperatorList({ annotationMode: pdfjsLib.AnnotationMode.DISABLE });
  const I = [1, 0, 0, 1, 0, 0];
  let st = { ctm: I, tm: I, lm: I, x: 0, y: 0, lx: 0, ly: 0, fs: 0, dir: 1, fm: [.001, 0, 0, .001, 0, 0], vertical: false, Tc: 0, Tw: 0, Th: 1, TL: 0, rise: 0 };
  const stack = [];
  const { fnArray: fn, argsArray: args } = list;
  for (let k = 0; k < fn.length; k++) {
    const a = args[k];
    switch (fn[k]) {
      case OPS.save: stack.push({ ...st }); break;
      case OPS.restore: if (stack.length) st = stack.pop(); break;
      case OPS.transform: st.ctm = mul(a, st.ctm); break;
      case OPS.paintFormXObjectBegin: stack.push({ ...st }); if (a[0]) st.ctm = mul(a[0], st.ctm); break;
      case OPS.paintFormXObjectEnd: if (stack.length) st = stack.pop(); break;
      case OPS.beginText: st.tm = st.lm = I; st.x = st.y = st.lx = st.ly = 0; break;
      case OPS.setTextMatrix: st.tm = st.lm = a.length === 6 ? a : a[0]; st.x = st.y = st.lx = st.ly = 0; break;
      case OPS.moveText: st.x = st.lx += a[0]; st.y = st.ly += a[1]; break;
      case OPS.setLeading: st.TL = -a[0]; break;
      case OPS.setLeadingMoveText: st.TL = a[1]; st.x = st.lx += a[0]; st.y = st.ly += a[1]; break;
      case OPS.nextLine: st.x = st.lx += 0; st.y = st.ly += st.TL; break;
      case OPS.setCharSpacing: st.Tc = a[0]; break;
      case OPS.setWordSpacing: st.Tw = a[0]; break;
      case OPS.setHScale: st.Th = a[0] / 100; break;
      case OPS.setTextRise: st.rise = a[0]; break;
      case OPS.setFont: {
        let size = a[1]; st.dir = size < 0 ? -1 : 1; st.fs = Math.abs(size);
        let f = null; try { f = pg.commonObjs.get(a[0]); } catch { /* chưa có */ }
        st.fm = f?.fontMatrix || [.001, 0, 0, .001, 0, 0]; st.vertical = !!f?.vertical;
        break;
      }
      case OPS.showText: case OPS.showSpacedText: {
        const glyphs = a[0], wsc = st.fs * st.fm[0], hs = st.Th * st.dir;
        let x = 0;
        const M = mul(st.tm, st.ctm);
        for (const g of glyphs) {
          if (typeof g === 'number') { x += (st.vertical ? 1 : -1) * g * st.fs / 1000; continue; }
          const sp = (g.isSpace ? st.Tw : 0) + st.Tc, w = (g.width || 0) * wsc;
          if (g.unicode && g.unicode.trim()) {
            let px, py;
            if (st.vertical) { px = st.x; py = st.y + st.rise - x - w / 2; }
            else { px = st.x + (x + w / 2) * hs; py = st.y + st.rise + st.fs * .3; }
            const u = ap(M, px, py);
            if (polys.some(pl => inside(pl, u))) return true;
          }
          x += st.vertical ? w - sp * st.dir : w + sp * st.dir;
        }
        if (st.vertical) st.y -= x; else st.x += x * hs;
        break;
      }
      default: break;
    }
  }
  return false;
}

/** so ảnh 2 bản (trước / sau khi lọc) ngoài vùng che */
async function sameOutside(pa, pb, polys, quads) {
  const draw = async pg => {
    const vp = pg.getViewport({ scale: VERIFY_SCALE });
    const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: g, viewport: vp }).promise;
    return { c, g, vp };
  };
  const A = await draw(pa), B = await draw(pb);
  if (A.c.width !== B.c.width || A.c.height !== B.c.height) return false;
  const m = document.createElement('canvas'); m.width = A.c.width; m.height = A.c.height;
  const mg = m.getContext('2d', { willReadFrequently: true });
  mg.fillStyle = mg.strokeStyle = '#000'; mg.lineWidth = 4; mg.lineJoin = 'round';
  for (const pl of [...polys, ...quads]) {
    mg.beginPath();
    pl.forEach(([x, y], k) => { const [vx, vy] = A.vp.convertToViewportPoint(x, y); k ? mg.lineTo(vx, vy) : mg.moveTo(vx, vy); });
    mg.closePath(); mg.fill(); mg.stroke();
  }
  const da = A.g.getImageData(0, 0, A.c.width, A.c.height).data, db = B.g.getImageData(0, 0, A.c.width, A.c.height).data;
  const dm = mg.getImageData(0, 0, m.width, m.height).data;
  let diff = 0, n = 0;
  for (let i = 0; i < da.length; i += 4) {
    if (dm[i + 3]) continue;
    n++;
    if (Math.abs(da[i] - db[i]) > 48 || Math.abs(da[i + 1] - db[i + 1]) > 48 || Math.abs(da[i + 2] - db[i + 2]) > 48) diff++;
  }
  A.c.width = B.c.width = m.width = 0;
  return diff <= 20 + n * 1e-4;
}

const FLATTEN_DPI = 200;
/** Dựng lại file: trang trong `indices` vẽ lại thành ảnh (chữ, ảnh, lớp chữ OCR bên dưới bị xoá thật);
 *  các trang khác chép sang file mới — chỉ những đối tượng trang còn dùng (nội dung gốc đã bị thay thì không). */
async function flattenPages(bytes, indices) {
  const js = indices.size ? await openPdf({ data: bytes.slice() }) : null;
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
  await js?.destroy();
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
