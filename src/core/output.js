// Tạo PDF / ảnh từ danh sách trang và lưu ra máy.
import { PDFDocument, PDFName, PDFHexString, degrees } from 'pdf-lib';
import { store, getSetting } from './store.js';
import { kinds, prepareCopies } from './kinds.js';
import { zipStore } from './zip.js';
import { safeName, dataURLToBytes } from './util.js';
import { t } from './i18n.js';
import { drawOverlaysPdf, drawOverlaysCanvas, hasRedaction, redactPolys, rectPolys } from './overlays.js';
import { editInPlace, usedGlyphs } from './inplace.js';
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
  lastRedaction = null; fallbackWhy = []; lastInplace = 0;
  const ownCopy = p => hasRedaction(p) || !!p.ov?.some(o => o.inplace);
  await prepareCopies(out, pages.filter(p => !ownCopy(p)).map(p => ({ s: store.sources.get(p.src), idx: p.idx })), cache);
  for (const [i, p0] of pages.entries()) {
    let p = p0;
    await step('prog.build', i + 1, pages.length);
    const s = store.sources.get(p.src);
    const page = await kinds[s.kind].addToPdf(out, s, p.idx, cache, opts, ownCopy(p));
    if (__PWA__ || __INLINE_OCR__) { // trang đã OCR (và chưa có chữ thật) -> thêm lớp chữ ẩn để tìm kiếm được
      const ocr = ocrCache.get(p.src + ':' + p.idx);
      if (ocr?.lines.length && contentFrame.has(page) && !(await hasNativeText(p))) {
        const { drawTextLayer } = await import('./ocrtext.js');
        await drawTextLayer(out, page, contentFrame.get(page), ocr.lines, ocr.rot || 0);
      }
    }
    if (p.rot) page.setRotation(degrees((page.getRotation().angle + p.rot) % 360));
    // chữ sửa lại: thử thay thẳng trong nội dung trang (đúng font / cỡ gốc); làm được thì bỏ ô che + ảnh chữ mới
    if (p.ov?.some(o => o.inplace) && s.kind === 'pdf' && !s.encrypted && !hasCropFit(p) && cache.get(s) instanceof PDFDocument)
      p = { ...p, ov: await inplaceJob(out, page, p.ov, cache.get(s)) };
    if (hasRedaction(p)) await redactJob(out, page, p, i, jobs, rasterize);
    if (p.ov?.length) await drawOverlaysPdf(out, page, p.ov, cache);
    if (hasCropFit(p)) await applyPdf(out, page, p, contentFrame.get(page)); // cắt lề / đổi khổ: sau cùng
  }
  out.setProducer('PDF Workbench (local)');
  lastRedaction = { vector: 0, raster: 0, reasons: [], inplace: lastInplace };
  if (!jobs.length && !rasterize.size) {
    // Không có che thông tin -> giữ lại siêu dữ liệu cơ bản (nếu 1 file gốc) và mục lục (bookmarks)
    copyMeta(out, pages, cache);
    await copyOutlines(out, pages);
    return out.save();
  }
  // trang đã che chỉ đúng vùng: kiểm tra lại; sai -> trả nội dung gốc, trang đó chuyển thành ảnh
  for (const j of await verifyRedactions(jobs)) { j.res.restore(); rasterize.add(j.i); }
  for (const j of jobs) if (!rasterize.has(j.i)) j.res.finalize();
  lastRedaction = { vector: jobs.length - jobs.filter(j => rasterize.has(j.i)).length, raster: rasterize.size,
    reasons: jobs.filter(j => rasterize.has(j.i)).map(j => j.why).concat(fallbackWhy), inplace: lastInplace };
  // dựng lại file chỉ với những gì các trang còn dùng: nội dung gốc (chữ đã che) không còn nằm trong file
  return flattenPages(await out.save(), rasterize);
}

/** Chép siêu dữ liệu cơ bản khi mọi trang (không tính trang trắng) đến từ cùng 1 PDF gốc. */
function copyMeta(out, pages, cache) {
  const srcs = [...new Set(pages.map(p => p.src).filter(id => store.sources.get(id)?.kind !== 'blank'))];
  if (srcs.length !== 1) return;
  const s = store.sources.get(srcs[0]), doc = cache.get(s);
  if (!(doc instanceof PDFDocument)) return;
  try {
    const title = doc.getTitle(); if (title) out.setTitle(title);
    const author = doc.getAuthor(); if (author) out.setAuthor(author);
    const subject = doc.getSubject(); if (subject) out.setSubject(subject);
    const kw = doc.getKeywords(); if (kw) out.setKeywords(kw.split(/[,;]\s*/).filter(Boolean));
    const creator = doc.getCreator(); if (creator) out.setCreator(creator);
  } catch { /* siêu dữ liệu hỏng: bỏ qua */ }
}

/** Giữ lại mục lục (bookmarks / Outlines) từ các PDF nguồn, ánh xạ sang trang đầu ra tương ứng. */
async function copyOutlines(out, pages) {
  const outPages = out.getPages();
  const pageRefMap = new Map();
  pages.forEach((p, i) => {
    const k = p.src + ':' + p.idx;
    if (!pageRefMap.has(k) && outPages[i]) pageRefMap.set(k, outPages[i].ref);
  });
  const srcIds = [...new Set(pages.map(p => p.src))];
  const roots = [];
  for (const sid of srcIds) {
    const s = store.sources.get(sid);
    if (s?.kind !== 'pdf' || !s.js) continue;
    let raw;
    try { raw = await s.js.getOutline(); } catch { continue; }
    if (!raw?.length) continue;
    const resolveItems = async items => {
      const list = [];
      for (const it of items || []) {
        let pageRef = null;
        try {
          const dest = typeof it.dest === 'string' ? await s.js.getDestination(it.dest) : it.dest;
          if (dest?.[0]) {
            const pi = await s.js.getPageIndex(dest[0]);
            pageRef = pageRefMap.get(sid + ':' + pi) || null;
          }
        } catch { /* dest không trỏ tới trang */ }
        const children = await resolveItems(it.items);
        if (pageRef) list.push({ title: it.title || '', pageRef, bold: !!it.bold, italic: !!it.italic, children });
        else if (children.length) list.push(...children);
      }
      return list;
    };
    roots.push(...(await resolveItems(raw)));
  }
  if (!roots.length) return;
  const ctx = out.context, rootRef = ctx.nextRef();
  const build = (nodes, parentRef) => {
    const refs = nodes.map(() => ctx.nextRef());
    let total = 0;
    nodes.forEach((n, i) => {
      const d = { Title: PDFHexString.fromText(n.title), Parent: parentRef, Dest: ctx.obj([n.pageRef, PDFName.of('Fit')]) };
      if (i > 0) d.Prev = refs[i - 1];
      if (i < refs.length - 1) d.Next = refs[i + 1];
      const flags = (n.italic ? 1 : 0) | (n.bold ? 2 : 0);
      if (flags) d.F = flags;
      if (n.children.length) {
        const ch = build(n.children, refs[i]);
        d.First = ch.first; d.Last = ch.last; d.Count = ch.count;
        total += ch.count;
      }
      ctx.assign(refs[i], ctx.obj(d));
      total++;
    });
    return { first: refs[0], last: refs[refs.length - 1], count: total };
  };
  const top = build(roots, rootRef);
  ctx.assign(rootRef, ctx.obj({ Type: PDFName.of('Outlines'), First: top.first, Last: top.last, Count: top.count }));
  out.catalog.set(PDFName.of('Outlines'), rootRef);
}

/** kết quả lần xuất gần nhất có che thông tin: { vector, raster, reasons } — để báo cho người dùng / test */
let lastRedaction = null;
export const redactionReport = () => lastRedaction;
if (typeof window !== 'undefined') window.__pdfwRedaction = redactionReport;
let fallbackWhy = [];

/** Che "chỉ đúng vùng" một trang; không làm được an toàn -> đánh dấu chuyển cả trang thành ảnh (như trước). */
async function redactJob(out, page, p, i, jobs, rasterize) {
  if (getSetting('redact.forceRaster', false)) { rasterize.add(i); fallbackWhy.push('forced'); return; }
  if (hasCropFit(p)) { rasterize.add(i); fallbackWhy.push('crop'); return; }
  const polys = redactPolys(page, p.ov);
  jobs.pre ??= await PDFDocument.create(); jobs.post ??= await PDFDocument.create();
  const [a] = await jobs.pre.copyPages(out, [out.getPageCount() - 1]); jobs.pre.addPage(a);
  const res = redactPage(out, page, polys);
  if (!res.ok) { jobs.pre.removePage(jobs.pre.getPageCount() - 1); rasterize.add(i); fallbackWhy.push(res.reason); return; }
  const [b] = await jobs.post.copyPages(out, [out.getPageCount() - 1]); jobs.post.addPage(b);
  jobs.push({ i, polys, res, k: jobs.length });
}

/** sửa tại chỗ + kiểm tra lại ngay; trả về danh sách lớp phủ còn phải vẽ */
let lastInplace = 0;
async function inplaceJob(out, page, ov, srcDoc) {
  const edits = ov.filter(o => o.type === 'rect' && o.inplace && o.erase && o.eid && ov.some(x => x.type === 'sig' && x.eid === o.eid)), polys = rectPolys(page, edits);
  if (!edits.length) return ov;
  const pre = await PDFDocument.create(), [a] = await pre.copyPages(out, [out.getPageCount() - 1]); pre.addPage(a);
  let r;
  try { r = editInPlace(out, page, edits.map((e, k) => ({ poly: polys[k], old: e.inplace.old, text: e.inplace.text })), usedGlyphs(srcDoc)); }
  catch { return ov; }
  if (!r.done.size) return ov;
  const post = await PDFDocument.create(), [b] = await post.copyPages(out, [out.getPageCount() - 1]); post.addPage(b);
  const ok = [...r.done];
  // vùng của chữ mới (có thể dài hơn dòng cũ): ô che + khung ảnh chữ mới của cùng chỗ sửa
  const textPoly = e => {
    const o = ov.find(x => x.type === 'sig' && x.eid === e.eid), sg = o && store.signatures.get(o.sig);
    if (!sg) return null;
    const R = ((page.getRotation().angle % 360) + 360) % 360, box = contentFrame.get(page)?.box || page.getCropBox();
    const [Dw, Dh] = R % 180 ? [box.height, box.width] : [box.width, box.height];
    return rectPolys(page, [{ cx: o.cx, cy: o.cy, w: o.w, h: o.w * Dw / sg.aspect / Dh, angle: o.angle }])[0];
  };
  const areas = ok.map(k => [polys[k], textPoly(edits[k])].filter(Boolean));
  let good = false;
  const A = await openPdf({ data: await pre.save() }), B = await openPdf({ data: await post.save() });
  try {
    const [pa, pb] = await Promise.all([A.getPage(1), B.getPage(1)]);
    const [ta, tb] = await Promise.all([pa.getTextContent(), pb.getTextContent()]);
    const strip = x => x.normalize('NFKC').replace(/\s+/g, '');
    const textIn = (tc, pls) => strip(tc.items.filter(it => it.str && pls.some(pl => itemHits(it, pl))).map(it => it.str).join(''));
    good = ok.every((k, j) => textIn(ta, [polys[k]]).includes(strip(edits[k].inplace.old)) && textIn(tb, areas[j]).includes(strip(edits[k].inplace.text)))
      && await sameOutside(pa, pb, areas.flat(), []);
  } catch { good = false; }
  finally { await A.destroy(); await B.destroy(); }
  if (!good || globalThis.__pdfwFailVerify) { r.restore(); return ov; }
  lastInplace += ok.length;
  const eids = new Set(ok.map(k => edits[k].eid));
  return ov.filter(o => !(o.eid && eids.has(o.eid)));
}
/** mục chữ của pdf.js có chạm đa giác không */
function itemHits(it, pl) {
  const [a, b, , , e, f] = it.transform, n = Math.hypot(a, b) || 1, ux = a / n, uy = b / n, h = it.height || n;
  const q = [[e, f], [e + ux * it.width, f + uy * it.width], [e + ux * it.width - uy * h, f + uy * it.width + ux * h], [e - uy * h, f + ux * h]];
  const c = [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2];
  return inside(pl, c) || q.some(pt => inside(pl, pt)) || pl.some(pt => inside(q, pt));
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
  // các trang giữ nguyên: chép 1 lượt (font / ảnh dùng chung không bị nhân bản)
  const keep = src.getPageIndices().filter(i => !indices.has(i)), copies = new Map();
  (await fin.copyPages(src, keep)).forEach((pg, k) => copies.set(keep[k], pg));
  for (let i = 0; i < src.getPageCount(); i++) {
    if (!indices.has(i)) { fin.addPage(copies.get(i)); continue; }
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

// Tên file xuất: <tên file gốc>-<việc đã làm>.pdf, vd. hopdong-merged.pdf, hopdong-extracted.pdf.
// Người dùng tự đặt tên (ô "Tên file") thì dùng đúng tên đó.
const stem = n => safeName(String(n || '').replace(/\.[a-z0-9]{2,5}$/i, ''));
function origStem(pages) {
  for (const p of pages || []) { const s = store.sources.get(p.src); if (s && s.kind !== 'blank' && s.name) return stem(s.name); }
  return '';
}
/** gốc tên file (không đuôi, không hậu tố): tên tự đặt, hoặc tên file gốc của trang đầu */
export const baseName = (pages = store.pages) => safeName(getSetting('outName', '')) || origStem(pages) || t('out.default');
/** hậu tố theo việc đã làm với các trang:
 *  nhiều file gốc -> -merged; chỉ một phần trang của file gốc -> -extracted; đủ trang nhưng đã sửa / xoay / đổi thứ tự -> -edited */
export function outSuffix(pages) {
  const srcs = [...new Set(pages.map(p => p.src).filter(id => store.sources.get(id)?.kind !== 'blank'))];
  if (srcs.length > 1) return '-merged';
  if (!srcs.length) return '';
  const id = srcs[0], s = store.sources.get(id), mine = pages.filter(p => p.src === id);
  if (s.kind === 'image') return '';                               // ảnh -> PDF: đã khác đuôi file
  if (new Set(mine.map(p => p.idx)).size < (s.count || 0)) return '-extracted';
  const same = pages.length === mine.length && mine.every((p, i) => p.idx === i);
  return same && !pages.some(p => p.rot || p.ov?.length || p.crop || p.fit) ? '-copy' : '-edited';
}
/** tên file PDF đầy đủ; extra: hậu tố của công cụ (vd. '-compressed') */
export function outName(pages = store.pages, extra = '', ext = '.pdf') {
  if (safeName(getSetting('outName', ''))) return baseName(pages) + extra + ext;
  return baseName(pages) + (extra || outSuffix(pages)) + ext;
}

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
