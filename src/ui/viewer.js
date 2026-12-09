// Trình xem PDF: dùng bộ khung trình xem của pdf.js (cũng là trình xem PDF của Firefox):
// cuộn liên tục, chỉ vẽ các trang đang thấy, chọn / sao chép chữ, tìm kiếm, bấm link.
// Thêm: thanh điều hướng, thu phóng (nút, Ctrl + cuộn, 2 ngón), cột ảnh thu nhỏ + mục lục, in, tải về,
// nút "Chỉnh sửa / Công cụ" quay về bàn trang ở đúng trang đang xem.
//
// Tài liệu được xem:
//   - bàn trang = nguyên 1 file PDF, chưa đổi gì -> mở thẳng file gốc (giữ mục lục, link, form)
//   - còn lại (ghép nhiều file, đã ký / che / xoay / cắt / xoá trang…) -> dựng PDF từ bàn trang rồi xem,
//     nên thấy đúng như file sẽ lưu ra
import * as V from 'pdfjs-dist/web/pdf_viewer.js';
import viewerCss from 'pdfjs-dist/web/pdf_viewer.css?raw';
import { openPdf, pdfjsLib } from '../core/pdfjs.js';
import { store, update } from '../core/store.js';
import { buildPdf, baseName } from '../core/output.js';
import { t } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { run, toast } from './feedback.js';
import { saveAllPdf } from './save-all.js';
import { icon } from './icons.js';

let open = null; // trình xem đang mở
export const viewerOpen = () => !!open;

const ZOOMS = ['auto', 'page-width', 'page-fit', '0.5', '0.75', '1', '1.25', '1.5', '2', '3', '4'];
const MIN = .25, MAX = 6;

function injectCss() {
  if (document.getElementById('pdfjs-viewer-css')) return;
  const st = document.createElement('style'); st.id = 'pdfjs-viewer-css';
  st.textContent = viewerCss.replace(/url\("?images\/[^)]*\)/g, 'none'); // biểu tượng chú thích kiểu ghi chú: không cần
  document.head.prepend(st); // đặt trước CSS của app để app ghi đè được
}

/** Bàn trang có đúng là 1 file PDF nguyên vẹn không (thì xem file gốc) */
function pristineSource() {
  const pages = store.pages; if (!pages.length) return null;
  const id = pages[0].src, s = store.sources.get(id);
  if (!s || !['pdf', 'xfa'].includes(s.kind) || !s.js || s.js.numPages !== pages.length) return null;
  const ok = pages.every((p, i) => p.src === id && p.idx === i && !((p.rot || 0) % 360) && !p.ov?.length && !p.crop && !p.fit);
  return ok ? s : null;
}

export async function openViewer({ page: startPage = 1 } = {}) {
  if (open || !store.pages.length) return;
  injectCss();
  const src = pristineSource();
  const bytes = src ? src.bytes.slice() : await run(t('vw.building'), () => buildPdf(store.pages));
  if (!bytes) return;
  let doc;
  try { doc = await openPdf({ data: bytes, enableXfa: src?.kind === 'xfa' }); }
  catch (e) { toast(t('vw.error') + ' ' + (e?.message || e), 6000); return; }
  const n = doc.numPages, title = src?.name || baseName() + '.pdf';
  const hasForm = [...store.sources.values()].some(s => s.form || s.kind === 'xfa');

  const root = document.createElement('div');
  root.className = 'viewer'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', t('vw.title'));
  const zoomOpts = ZOOMS.map(z => `<option value="${z}">${isNaN(z) ? t('vw.z.' + z) : Math.round(z * 100) + '%'}</option>`).join('') + '<option value="custom" hidden></option>';
  root.innerHTML = `
    <header class="vw-bar">
      <button class="vw-btn" data-side title="${t('vw.side')}" aria-pressed="false">${icon('sidebar')}</button>
      <span class="vw-name" title="${esc(title)}">${esc(title)}</span>
      <div class="vw-nav">
        <button class="vw-btn" data-prev title="${t('vw.prev')}">‹</button>
        <input data-pg type="text" inputmode="numeric" value="1" aria-label="${t('vw.page')}"><span class="vw-of">/ ${n}</span>
        <button class="vw-btn" data-next title="${t('vw.next')}">›</button>
      </div>
      <div class="vw-zoom">
        <button class="vw-btn" data-zout title="${t('vw.zout')}">−</button>
        <select data-zsel aria-label="${t('vw.zoom')}">${zoomOpts}</select>
        <button class="vw-btn" data-zin title="${t('vw.zin')}">+</button>
      </div>
      <div class="vw-actions">
        <button class="vw-btn" data-find title="${t('vw.find')} (Ctrl+F)">${icon('search')}</button>
        ${hasForm ? `<button class="vw-btn" data-form title="${t('act.form.t')}">${icon('form')}</button>` : ''}
        <button class="vw-btn" data-print title="${t('vw.print')}">${icon('print')}</button>
        <button class="vw-btn" data-dl title="${t('act.save.t')}">${icon('save')}</button>
        <button class="vw-edit" data-edit title="${t('vw.edit.t')}">${icon('edit')}<span>${t('vw.edit')}</span></button>
      </div>
    </header>
    <div class="vw-findbar" hidden>
      <input data-q type="search" placeholder="${t('vw.findPh')}" aria-label="${t('vw.find')}">
      <span data-res class="vw-res"></span>
      <button class="vw-btn" data-fprev title="${t('vw.fprev')}">↑</button>
      <button class="vw-btn" data-fnext title="${t('vw.fnext')}">↓</button>
      <button class="vw-btn" data-fclose title="${t('vw.close')}">×</button>
    </div>
    <div class="vw-body">
      <aside class="vw-side" hidden>
        <div class="vw-tabs"><button data-tab="thumbs" class="on">${t('vw.thumbs')}</button><button data-tab="outline" hidden>${t('vw.outline')}</button></div>
        <div class="vw-thumbs" data-pane="thumbs"></div>
        <div class="vw-outline" data-pane="outline" hidden></div>
      </aside>
      <div class="vw-container" tabindex="0"><div class="pdfViewer"></div></div>
    </div>`;
  document.body.appendChild(root);
  document.body.classList.add('viewing'); document.body.dataset.modal = '1'; // phím tắt của bàn trang tạm nghỉ
  const $ = s => root.querySelector(s), container = $('.vw-container');

  // ---------- bộ khung pdf.js ----------
  const eventBus = new V.EventBus();
  const linkService = new V.PDFLinkService({ eventBus, externalLinkTarget: V.LinkTarget.BLANK, externalLinkRel: 'noopener noreferrer nofollow' });
  const findController = new V.PDFFindController({ eventBus, linkService });
  const viewer = new V.PDFViewer({
    container, viewer: $('.pdfViewer'), eventBus, linkService, findController,
    textLayerMode: 1, annotationMode: pdfjsLib.AnnotationMode.ENABLE, removePageBorders: false,
  });
  linkService.setViewer(viewer);
  viewer.setDocument(doc); linkService.setDocument(doc, null);
  open = { root, doc, viewer };

  const pgIn = $('[data-pg]'), zsel = $('[data-zsel]');
  eventBus.on('pagesinit', () => {
    viewer.currentScaleValue = innerWidth < 700 ? 'page-width' : 'auto';
    if (startPage > 1) viewer.currentPageNumber = Math.min(n, startPage);
    container.focus({ preventScroll: true });
  });
  eventBus.on('pagechanging', ({ pageNumber }) => { pgIn.value = pageNumber; markThumb(pageNumber); });
  eventBus.on('scalechanging', ({ scale, presetValue }) => {
    if (presetValue && ZOOMS.includes(presetValue)) zsel.value = presetValue;
    else { const o = zsel.querySelector('[value=custom]'); o.textContent = Math.round(scale * 100) + '%'; zsel.value = ZOOMS.find(z => Math.abs(+z - scale) < .001) || 'custom'; }
  });

  // ---------- điều hướng ----------
  const go = k => { viewer.currentPageNumber = Math.max(1, Math.min(n, k)); };
  $('[data-prev]').onclick = () => go(viewer.currentPageNumber - 1);
  $('[data-next]').onclick = () => go(viewer.currentPageNumber + 1);
  pgIn.onchange = () => { const k = parseInt(pgIn.value, 10); if (k) go(k); pgIn.value = viewer.currentPageNumber; };
  pgIn.onfocus = () => pgIn.select();

  // ---------- thu phóng ----------
  const clamp = v => Math.max(MIN, Math.min(MAX, v));
  /** đổi tỉ lệ, giữ nguyên điểm (cx, cy) trên màn hình (mặc định: giữa khung) */
  function zoomTo(scale, cx, cy) {
    const r = container.getBoundingClientRect(); cx ??= r.left + r.width / 2; cy ??= r.top + r.height / 2;
    const before = viewer.currentScale, x = container.scrollLeft + cx - r.left, y = container.scrollTop + cy - r.top;
    viewer.currentScale = clamp(scale);
    const k = viewer.currentScale / before;
    container.scrollLeft = x * k - (cx - r.left); container.scrollTop = y * k - (cy - r.top);
  }
  $('[data-zin]').onclick = () => zoomTo(viewer.currentScale * 1.25);
  $('[data-zout]').onclick = () => zoomTo(viewer.currentScale / 1.25);
  zsel.onchange = () => { if (zsel.value !== 'custom') viewer.currentScaleValue = zsel.value; };
  container.addEventListener('wheel', e => {
    if (!e.ctrlKey && !e.metaKey) return; // Ctrl + cuộn (cả chụm 2 ngón trên touchpad)
    e.preventDefault();
    zoomTo(viewer.currentScale * Math.exp(-e.deltaY * (e.deltaMode ? .05 : .0025)), e.clientX, e.clientY);
  }, { passive: false });
  // chụm 2 ngón (điện thoại): phóng tạm bằng CSS cho mượt, thả tay mới vẽ lại ở cỡ mới
  let pinch = null;
  const dist = ts => Math.hypot(ts[0].clientX - ts[1].clientX, ts[0].clientY - ts[1].clientY);
  container.addEventListener('touchstart', e => {
    if (e.touches.length !== 2) return;
    const mx = (e.touches[0].clientX + e.touches[1].clientX) / 2, my = (e.touches[0].clientY + e.touches[1].clientY) / 2;
    const r = container.getBoundingClientRect(), vr = $('.pdfViewer').getBoundingClientRect();
    pinch = { d0: dist(e.touches), k: 1, mx, my, ox: mx - vr.left, oy: my - vr.top, r };
    $('.pdfViewer').style.transformOrigin = `${pinch.ox}px ${pinch.oy}px`;
  }, { passive: true });
  container.addEventListener('touchmove', e => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    pinch.k = Math.max(MIN / viewer.currentScale, Math.min(MAX / viewer.currentScale, dist(e.touches) / pinch.d0));
    $('.pdfViewer').style.transform = `scale(${pinch.k})`;
  }, { passive: false });
  const endPinch = () => {
    if (!pinch) return;
    const { k, mx, my } = pinch; pinch = null;
    $('.pdfViewer').style.transform = ''; $('.pdfViewer').style.transformOrigin = '';
    if (Math.abs(k - 1) > .02) zoomTo(viewer.currentScale * k, mx, my);
  };
  container.addEventListener('touchend', e => { if (e.touches.length < 2) endPinch(); });
  container.addEventListener('touchcancel', endPinch);

  // ---------- cột bên: ảnh thu nhỏ + mục lục ----------
  const side = $('.vw-side'), thumbsEl = $('.vw-thumbs');
  const setSide = on => { side.hidden = !on; $('[data-side]').setAttribute('aria-pressed', on); root.classList.toggle('with-side', on); if (on) markThumb(viewer.currentPageNumber, true); };
  $('[data-side]').onclick = () => setSide(side.hidden);
  root.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
    root.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('on', x === b));
    root.querySelectorAll('[data-pane]').forEach(p => p.hidden = p.dataset.pane !== b.dataset.tab);
  });
  const first = await doc.getPage(1), vp1 = first.getViewport({ scale: 1 });
  thumbsEl.innerHTML = Array.from({ length: n }, (_, i) =>
    `<button class="vw-th" data-th="${i + 1}" title="${t('vw.page')} ${i + 1}"><canvas width="1" height="1" style="aspect-ratio:${vp1.width}/${vp1.height}"></canvas><span>${i + 1}</span></button>`).join('');
  thumbsEl.onclick = e => { const b = e.target.closest('[data-th]'); if (b) { go(+b.dataset.th); if (innerWidth < 700) setSide(false); } };
  const io = new IntersectionObserver(es => es.forEach(async en => {
    if (!en.isIntersecting || en.target.dataset.done) return;
    en.target.dataset.done = 1; io.unobserve(en.target);
    try {
      const pg = await doc.getPage(+en.target.dataset.th), vp0 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: 220 / vp0.width });
      const c = en.target.querySelector('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height); c.style.aspectRatio = `${vp.width}/${vp.height}`;
      await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    } catch { /* trình xem đã đóng */ }
  }), { root: thumbsEl, rootMargin: '400px 0px' });
  thumbsEl.querySelectorAll('[data-th]').forEach(b => io.observe(b));
  function markThumb(k, scroll) {
    thumbsEl.querySelector('.vw-th.on')?.classList.remove('on');
    const b = thumbsEl.querySelector(`[data-th="${k}"]`); if (!b) return;
    b.classList.add('on'); if (!side.hidden) b.scrollIntoView({ block: scroll ? 'center' : 'nearest' });
  }
  doc.getOutline().then(outline => {
    if (!open || open.doc !== doc || !outline?.length) return;
    const tree = items => `<ul>${items.map(it => `<li><button data-dest="${esc(JSON.stringify(it.dest ?? null))}" ${it.url ? `data-url="${esc(it.url)}"` : ''} class="${it.bold ? 'b' : ''}">${esc(it.title || '—')}</button>${it.items?.length ? tree(it.items) : ''}</li>`).join('')}</ul>`;
    const pane = $('.vw-outline'); pane.innerHTML = tree(outline);
    $('[data-tab=outline]').hidden = false;
    pane.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.url) { window.open(b.dataset.url, '_blank', 'noopener'); return; }
      const dest = JSON.parse(b.dataset.dest); if (dest) linkService.goToDestination(dest);
      if (innerWidth < 700) setSide(false);
    };
  }).catch(() => {});
  if (innerWidth >= 900 && n > 1) setSide(true);

  // ---------- tìm kiếm (không phân biệt hoa thường, không phân biệt dấu) ----------
  const fb = $('.vw-findbar'), q = $('[data-q]'), res = $('[data-res]');
  const find = (type, prev = false) => eventBus.dispatch('find', { source: null, type, query: q.value, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: prev, matchDiacritics: false });
  const openFind = () => { fb.hidden = false; q.focus(); q.select(); };
  const closeFind = () => { fb.hidden = true; eventBus.dispatch('findbarclose', { source: null }); container.focus({ preventScroll: true }); };
  $('[data-find]').onclick = () => (fb.hidden ? openFind() : closeFind());
  q.oninput = () => find('');
  q.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); find('again', e.shiftKey); } if (e.key === 'Escape') { e.stopPropagation(); closeFind(); } };
  $('[data-fnext]').onclick = () => find('again');
  $('[data-fprev]').onclick = () => find('again', true);
  $('[data-fclose]').onclick = closeFind;
  const showCount = ({ current, total }) => { res.textContent = !q.value ? '' : total ? t('vw.found', { i: current || 1, n: total }) : t('vw.notFound'); res.classList.toggle('none', !!q.value && !total); };
  eventBus.on('updatefindmatchescount', e => showCount(e.matchesCount));
  eventBus.on('updatefindcontrolstate', e => { if (e.state === V.FindState.NOT_FOUND) showCount({ current: 0, total: 0 }); else if (e.matchesCount) showCount(e.matchesCount); });

  // ---------- in, tải về, chỉnh sửa, điền form ----------
  $('[data-print]').onclick = () => printDoc(doc);
  $('[data-dl]').onclick = () => saveAllPdf();
  $('[data-edit]').onclick = () => {
    const p = store.pages[viewer.currentPageNumber - 1];
    closeViewer();
    if (p) { update(s => { s.sel.clear(); s.sel.add(p.id); }); requestAnimationFrame(() => document.querySelector(`.pg[data-id="${p.id}"]`)?.scrollIntoView({ block: 'center' })); }
  };
  $('[data-form]')?.addEventListener('click', async () => { closeViewer(); (await import('./xfa-form.js')).openForm(); });

  // ---------- phím ----------
  root.addEventListener('keydown', e => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); openFind(); return; }
    if (mod && e.key.toLowerCase() === 'p') { e.preventDefault(); printDoc(doc); return; }
    if (mod && (e.key === '+' || e.key === '=')) { e.preventDefault(); zoomTo(viewer.currentScale * 1.25); return; }
    if (mod && e.key === '-') { e.preventDefault(); zoomTo(viewer.currentScale / 1.25); return; }
    if (mod && e.key === '0') { e.preventDefault(); viewer.currentScaleValue = 'auto'; return; }
    if (e.target.matches('input, select, textarea')) return;
    if (e.key === 'Home') { e.preventDefault(); go(1); }
    else if (e.key === 'End') { e.preventDefault(); go(n); }
    else if (e.key === 'Escape' && !fb.hidden) closeFind();
  });
  root.addEventListener('keydown', e => e.stopPropagation()); // không để phím tắt của bàn trang chạy khi đang xem
}

export function closeViewer() {
  if (!open) return;
  const { root, doc, viewer } = open; open = null;
  try { viewer.setDocument(null); } catch { /* đã đóng */ }
  doc.destroy();
  root.remove();
  document.body.classList.remove('viewing'); delete document.body.dataset.modal;
}

// In: vẽ từng trang thành ảnh (150 dpi) vào một vùng chỉ hiện khi in. Chạy được ở mọi trình duyệt, cả file://.
async function printDoc(doc) {
  const box = document.createElement('div'); box.id = 'print-pages';
  const urls = [];
  const ok = await run(t('vw.printing'), async () => {
    for (let i = 1; i <= doc.numPages; i++) {
      const pg = await doc.getPage(i), vp = pg.getViewport({ scale: 150 / 72 });
      const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      await pg.render({ canvasContext: g, viewport: vp, intent: 'print', annotationMode: pdfjsLib.AnnotationMode.ENABLE_STORAGE }).promise;
      const url = URL.createObjectURL(await new Promise(r => c.toBlob(r, 'image/jpeg', .92)));
      c.width = c.height = 0; urls.push(url);
      const im = new Image(); im.src = url; im.className = vp.width > vp.height ? 'land' : 'port'; box.appendChild(im);
    }
    document.body.appendChild(box);
    await Promise.all([...box.images ?? box.querySelectorAll('img')].map(im => im.decode().catch(() => {})));
    return true;
  });
  if (!ok) { urls.forEach(URL.revokeObjectURL); return; }
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); box.remove(); urls.forEach(URL.revokeObjectURL); removeEventListener('afterprint', done); };
  addEventListener('afterprint', done);
  window.print();
  setTimeout(() => { if (document.body.contains(box) && !matchMedia('print').matches) done(); }, 60_000);
}
