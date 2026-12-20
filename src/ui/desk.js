// Bàn làm việc: lưới thumbnail, chọn trang, kéo thả xếp lại, thả file từ máy, xem lớn.
import { store, subscribe, commit, update, getSetting } from '../core/store.js';
import { openViewer, viewerOpen, closeViewer } from './viewer.js';
import { thumbKey, getThumb, requestThumb, cancelThumb, onThumb, setThumbSize, thumbSize, aspectOf, onAspect } from '../core/thumbs.js';
import { importFiles, acceptAttr } from '../core/importers.js';
import { pageToCanvas } from '../core/output.js';
import { rotatePage } from '../core/overlays.js';
import { esc } from '../core/util.js';
import { toast, run } from './feedback.js';
import { openSigEditor, openPageEditor } from './page-editor.js';
import { showTool } from './panel.js';
import { openForm } from './xfa-form.js';
import { openPreview, mountPreview, previewOpen } from './preview.js';
import { t, onLangChange } from '../core/i18n.js';
import { bindPageDrag } from './page-drag.js';
import { openScanner } from './scanner.js';
import { icon } from './icons.js';

const p_hasOv = id => !!store.pages.find(p => p.id === id)?.ov?.length;

const $ = id => document.getElementById(id);
// Trang đã ký: thumbnail được vẽ lại KÈM chữ ký (và góc xoay) để nhìn thấy ngay là đã ký.
const comp = new Map(), compPending = new Set();
// cũng dùng cho trang đã cắt lề / đổi khổ
const needsComp = p => !!(p.ov?.length || p.crop || p.fit);
const compKey = p => thumbSize() + '|' + (store.sources.get(p.src)?.v || 0) + '|' + p.id + '|' + p.rot + '|' + JSON.stringify([p.ov, p.crop, p.fit]) + '|' + (p.ov || []).map(o => store.signatures.get(o.sig)?.v || 0).join(',');
async function makeComposite(p, ck) {
  if (compPending.has(ck)) return; compPending.add(ck);
  try {
    const sz = thumbSize(), c = await pageToCanvas(p, 45 * sz / 260), k = Math.min(1, sz * 1.15 / Math.max(c.width, c.height));
    const t2 = document.createElement('canvas'); t2.width = Math.round(c.width * k); t2.height = Math.round(c.height * k);
    t2.getContext('2d').drawImage(c, 0, 0, t2.width, t2.height);
    if (comp.size > 150) comp.delete(comp.keys().next().value);
    comp.set(ck, t2.toDataURL('image/jpeg', .85));
    const cur = store.pages.find(x => x.id === p.id);
    const el = cur && needsComp(cur) && compKey(cur) === ck && document.querySelector(`.pg[data-id="${p.id}"] .th`);
    if (el) { el.innerHTML = `<img src="${comp.get(ck)}" alt="">`; el.dataset.comp = '1'; el.parentElement._h = null; } // thẻ đã khác HTML lúc dựng
  } catch (e) { console.error(e); } finally { compPending.delete(ck); }
}

/** Trang có chữ ký thật (không tính chữ, con dấu, số trang…) */
const isSigned = p => p.ov.some(o => o.type === 'sig' && [undefined, 'sig'].includes(store.signatures.get(o.sig)?.kind));

// Ô thumbnail có tỉ lệ BOX_AR (rộng/cao) = tỉ lệ phổ biến của các trang, nên trang dọc không bị thừa 2 bên.
let BOX_AR = 1 / Math.SQRT2;
/** Trang xoay 90°: thu nhỏ ảnh để vừa ô sau khi xoay. r = tỉ lệ rộng/cao của ảnh gốc. */
const imgStyle = (rot, r) => {
  if (!(rot % 180)) return `transform:rotate(${rot}deg)`;
  r ||= 1 / Math.SQRT2;
  const h = Math.min(BOX_AR / r, 1), w = r * h; // cỡ ảnh khi chưa xoay (ô cao = 1)
  return `transform:rotate(${rot}deg) scale(${Math.min(BOX_AR / h, 1 / w).toFixed(3)})`;
};
const pageAr = p => aspectOf(p.src, p.idx);
function boxAspect() {
  const a = store.pages.map(p => { const r = pageAr(p); return r && (p.rot % 180 ? 1 / r : r); }).filter(Boolean).sort((x, y) => x - y);
  return a.length ? Math.min(1.6, Math.max(.5, a[a.length >> 1])) : 1 / Math.SQRT2;
}
let lastClick = { id: null, t: 0 }; // lưới vẽ lại sau mỗi click nên tự nhận nháy đúp
let lastPointer = 'mouse';          // chạm (touch/pen): chạm = bật/tắt chọn, không bỏ các trang khác

/** Chuyển các trang ids tới trước/sau trang target (null = cuối). */
/** Hiệu ứng FLIP: các trang trượt từ chỗ cũ sang chỗ mới thay vì nhảy (trang vừa thả: từ chỗ con trỏ) */
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
function animateFrom(before) {
  if (reduceMotion) return;
  const els = [...$('grid').querySelectorAll('.pg')];
  for (const el of els) {
    const a = before.get(el.dataset.id); if (!a) continue;
    const b = el.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    el.style.transition = 'none'; el.style.transform = `translate(${dx}px, ${dy}px)`;
  }
  requestAnimationFrame(() => requestAnimationFrame(() => els.forEach(el => {
    if (!el.style.transform) return;
    el.style.transition = 'transform .22s cubic-bezier(.2,.7,.3,1)'; el.style.transform = '';
    el.addEventListener('transitionend', () => { el.style.transition = ''; }, { once: true });
  })));
}

function moveIds(ids, target, after, from) {
  if (target && ids.has(target)) return render();
  const before = new Map([...$('grid').querySelectorAll('.pg')].map(el => [el.dataset.id, ids.has(el.dataset.id) && from ? from : el.getBoundingClientRect()]));
  commit(s => {
    const moving = s.pages.filter(p => ids.has(p.id)), rest = s.pages.filter(p => !ids.has(p.id));
    const at = target ? rest.findIndex(p => p.id === target) + (after ? 1 : 0) : rest.length;
    rest.splice(at, 0, ...moving); s.pages = rest;
  });
  animateFrom(before);
}

// ---------- việc người dùng chọn ở màn hình bắt đầu ----------
let pendingTask = null; // { task, at }
const takeTask = () => { const t0 = pendingTask; pendingTask = null; return t0 && Date.now() - t0.at < 10 * 60_000 ? t0.task : null; };
function routeTask(task, r) {
  const added = store.pages.slice(-r.added), first = added[0];
  const pick = () => update(s => { s.sel.clear(); s.sel.add(first.id); });
  if (task === 'view') openViewer();
  else if (task === 'sign') {
    if (r.forms?.length) openForm(r.forms[0]);
    else { pick(); openPageEditor(first.id, { mode: 'sig' }); toast(t('task.signHint'), 6000); }
  } else if (task === 'redact') { pick(); openPageEditor(first.id, { mode: 'redact' }); }
  else if (task === 'merge') { showTool('merge'); toast(t('task.mergeHint'), 7000); }
  else if (task === 'compress') { showTool('compress'); toast(t('task.compressHint'), 6000); }
}

export async function addFiles(list) {
  const files = [...list]; if (!files.length) return;
  if (viewerOpen()) closeViewer(); // thả file vào khi đang xem: về bàn trang để thấy file mới
  const wasEmpty = !store.pages.length;
  const r = await run(t('desk.opening'), () => importFiles(files));
  if (!r) return;
  const msgs = [...r.warnings, ...r.errors];
  if (msgs.length) toast(msgs.join(' · '), 8000);
  else if (r.added && !(wasEmpty && files.length === 1)) toast(t('desk.added', { n: r.added }));
  // mở 1 file vào bàn trống -> vào thẳng trình xem (có nút "Điền form" nếu file có form);
  // mở nhiều file (để ghép, sắp xếp) hoặc thêm vào việc đang làm -> ở lại bàn trang
  const task = takeTask();
  if (task && r.added) { routeTask(task, r); return; }
  if (wasEmpty && files.length === 1 && r.added && getSetting('openIn', 'viewer') === 'viewer') openViewer();
  else if (r.forms?.length === 1 && files.length === 1) openForm(r.forms[0]); // mở 1 file có form -> vào thẳng chế độ điền
}

// Cỡ thumbnail tự co giãn: chọn cỡ lớn nhất mà mọi trang vẫn vừa khung nhìn (1 trang → to, ở giữa).
// Nhiều trang quá thì quay về lưới cỡ tối thiểu và cuộn.
const CARD_X = 20, CARD_Y = 54; // phần viền + dòng tên quanh ô ảnh
function layout() {
  BOX_AR = boxAspect();
  const desk = $('desk'), grid = $('grid'), n = store.pages.length;
  if (!desk.clientWidth) return false; // bàn đang ẩn (trình xem mở): đo lại khi hiện ra
  const cs = getComputedStyle(desk), px = k => parseFloat(cs[k]) || 0;
  const W = desk.clientWidth - px('paddingLeft') - px('paddingRight');
  const H = desk.clientHeight - px('paddingTop') - px('paddingBottom') - 6;
  const gap = parseFloat(getComputedStyle(grid).columnGap) || 18;
  const min = innerWidth <= 820 ? 88 : 130, max = 1400;
  let best = 0;
  for (let c = 1; c <= n; c++) {
    const r = Math.ceil(n / c);
    const s = Math.min((W - gap * (c - 1)) / c - CARD_X, ((H - gap * (r - 1)) / r - CARD_Y) * BOX_AR, max); // s = bề rộng ô ảnh
    if ((W - gap * (c - 1)) / c - CARD_X < min) break;
    best = Math.max(best, s);
  }
  const fit = n > 0 && best >= min;
  grid.classList.toggle('fit', fit);
  grid.style.setProperty('--ar', BOX_AR.toFixed(3));
  if (fit) grid.style.setProperty('--tw', Math.floor(best + CARD_X) + 'px'); else grid.style.removeProperty('--tw');
  const side = (fit ? best : min * 1.4) * Math.max(1, 1 / BOX_AR); // cạnh dài của ô
  return setThumbSize(side * (devicePixelRatio || 1));
}

let dragging = false; // đang kéo trang: không dựng lại lưới (phần tử đang kéo phải còn)
function render() {
  if (dragging) return; // vẽ lại khi thả (end)
  const grid = $('grid');
  layout();
  $('empty').hidden = store.pages.length > 0;
  document.body.classList.toggle('is-empty', store.pages.length === 0);
  // Chỉ dựng lại thẻ nào thật sự đổi (so chuỗi HTML của thẻ); trạng thái chọn chỉ đổi class.
  // Bấm chọn 1 trang trong 1000 trang không còn phải dựng lại cả lưới.
  const old = new Map([...grid.children].map(el => [el.dataset.id, el]));
  let at = grid.firstElementChild;
  store.pages.forEach((p, n) => {
    const s = store.sources.get(p.src), key = thumbKey(p), url = getThumb(key);
    const ck = needsComp(p) ? compKey(p) : null, curl = ck && comp.get(ck);
    const h = `<div class="th" data-key="${key}" data-rot="${p.rot}"${curl ? ' data-comp="1"' : ''}>${curl ? `<img src="${curl}" alt="">` : url ? `<img src="${url}" alt="" style="${imgStyle(p.rot, pageAr(p))}">` : '<span class="ph">…</span>'}</div>
      <div class="meta"><span class="dot" style="background:${s.color}"></span><span class="num">${n + 1}</span><span class="src" title="${esc(s.name)}">${esc(s.name)} · ${t('desk.pageAbbr')}${p.idx + 1}</span></div>
      ${p.ov?.length ? (isSigned(p) ? `<span class="badge" title="${esc(t('desk.sigBadge', { n: p.ov.length }))}">${icon('sign', 12)}${esc(t('desk.signedBadge'))}</span>` : `<span class="badge edited">${icon('edit', 12)}${esc(t('desk.editedBadge'))}</span>`) : ''}
      <div class="tools"><button data-pa="sign" title="${esc(t('desk.signBtn'))}">${icon('sign', 15)}</button><button data-pa="rot" title="${esc(t('act.rotr'))}">${icon('rotr', 15)}</button><button data-pa="del" title="${esc(t('desk.delPage'))}">${icon('close', 15)}</button></div>`;
    let el = old.get(p.id);
    if (el) old.delete(p.id);
    if (!el || el._h !== h) {
      const fresh = document.createElement('div');
      fresh.className = 'pg'; fresh.dataset.id = p.id; fresh.setAttribute('role', 'option'); fresh.tabIndex = 0;
      fresh.innerHTML = h; fresh._h = h;
      if (el) { unwatch(el); el.replaceWith(fresh); if (at === el) at = fresh; }
      el = fresh;
      const th = el.firstElementChild; if (!getThumb(th.dataset.key)) io.observe(th);
    }
    const on = store.sel.has(p.id), hit = store.hits.has(p.id);
    if (el.classList.contains('sel') !== on) { el.classList.toggle('sel', on); el.setAttribute('aria-selected', on); }
    if (el.classList.contains('hit') !== hit) el.classList.toggle('hit', hit);
    if (el !== at) grid.insertBefore(el, at); else at = at.nextElementSibling;
  });
  for (const el of old.values()) { unwatch(el); el.remove(); } // trang đã bị xoá
  for (const p of store.pages) if (needsComp(p) && !comp.has(compKey(p))) makeComposite(p, compKey(p));
  const n = store.pages.length, k = store.sel.size;
  $('stat').textContent = n ? t('stat.pages', { n }) + (k ? ' · ' + t('stat.selected', { k }) : '') : '';
}

const unwatch = el => { const th = el.querySelector('.th'); if (th) { io.unobserve(th); cancelThumb(th.dataset.key); } };
const io = new IntersectionObserver(entries => {
  for (const e of entries) { // vào vùng nhìn: xin vẽ; ra khỏi trước khi tới lượt: huỷ (đã có ảnh thì thôi theo dõi)
    if (getThumb(e.target.dataset.key)) { io.unobserve(e.target); continue; }
    if (e.isIntersecting) requestThumb(e.target.dataset.key); else cancelThumb(e.target.dataset.key);
  }
}, { root: $('desk'), rootMargin: '400px' });

function onClick(e) {
  const card = e.target.closest('.pg'); if (!card || $('grid').dataset.suppressClick) return;
  const id = card.dataset.id, pa = e.target.closest('button')?.dataset.pa;
  if (pa === 'sign') return openSigEditor(id, { add: !p_hasOv(id) });
  if (pa === 'rot') return commit(s => { const p = s.pages.find(x => x.id === id); rotatePage(p, 90, aspectOf(p.src, p.idx)); });
  if (pa === 'del') return commit(s => { s.pages = s.pages.filter(x => x.id !== id); });
  const now = Date.now(), dbl = lastClick.id === id && now - lastClick.t < 400;
  lastClick = { id, t: dbl ? 0 : now };
  if (dbl) return openPreview(id);
  const multi = e.ctrlKey || e.metaKey || lastPointer !== 'mouse';
  update(s => {
    if (e.shiftKey && s.anchor) {
      const a = s.pages.findIndex(p => p.id === s.anchor), b = s.pages.findIndex(p => p.id === id);
      if (!multi) s.sel.clear();
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) s.sel.add(s.pages[i].id);
    } else if (multi) { s.sel.has(id) ? s.sel.delete(id) : s.sel.add(id); s.anchor = id; }
    else { const only = s.sel.size === 1 && s.sel.has(id); s.sel.clear(); if (!only) s.sel.add(id); s.anchor = id; }
  });
}

export const previewPage = (id, rects) => openPreview(id, rects);

function bindDrag(grid) {
  grid.addEventListener('pointerdown', e => { lastPointer = e.pointerType || 'mouse'; }, true);
  bindPageDrag(grid, $('desk'), {
    // không vẽ lại lúc bắt đầu kéo: phần tử đang được nhấn phải còn trong DOM
    begin: (id, type) => {
      if (!store.sel.has(id)) {
        if (type === 'mouse') { store.sel.clear(); grid.querySelectorAll('.pg.sel').forEach(c => c.classList.remove('sel')); }
        store.sel.add(id); grid.querySelector(`.pg[data-id="${id}"]`)?.classList.add('sel');
      }
      dragging = true;
      return new Set(store.sel);
    },
    end: () => { dragging = false; render(); },
    drop: (ids, target, after, from) => moveIds(ids, target, after, from),
  });
}

function bindFileDrop() {
  const body = document.body;
  body.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); body.classList.add('over'); } });
  body.addEventListener('dragleave', e => { if (!e.relatedTarget) body.classList.remove('over'); });
  body.addEventListener('drop', e => { body.classList.remove('over'); if (!e.dataTransfer.files.length) return; e.preventDefault(); addFiles(e.dataTransfer.files); });
  const input = $('fileIn');
  input.accept = acceptAttr();
  $('bAdd').onclick = $('bAdd2').onclick = () => { pendingTask = null; input.click(); };
  $('bScan2').onclick = () => openScanner();
  // màn hình bắt đầu: chọn việc cần làm -> chọn file -> vào thẳng đúng chỗ (routeTask)
  $('empty').addEventListener('click', e => {
    const task = e.target.closest('[data-task]')?.dataset.task; if (!task) return;
    if (task === 'scan') { pendingTask = null; openScanner(); return; }
    if (task === 'tools') { pendingTask = null; showTool(getSetting('ui.openTool', 'merge')); return; }
    pendingTask = { task, at: Date.now() };
    input.click();
  });
  input.addEventListener('cancel', () => { pendingTask = null; });
  input.onchange = () => { addFiles(input.files); input.value = ''; };
}

export function mountDesk() {
  const grid = $('grid');
  grid.addEventListener('click', onClick);
  $('desk').addEventListener('click', e => { if (grid.dataset.suppressClick) return; if (e.target.id === 'desk' || e.target.id === 'grid') update(s => s.sel.clear()); });
  mountPreview();
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !document.body.dataset.modal && !previewOpen()) update(s => s.sel.clear()); });
  bindDrag(grid);
  bindFileDrop();
  onThumb((key, url) => document.querySelectorAll(`.th[data-key="${key}"]:not([data-comp])`).forEach(el => {
    const p = store.pages.find(x => x.id === el.closest('.pg')?.dataset.id);
    el.innerHTML = `<img src="${url}" alt="" style="${imgStyle(+el.dataset.rot, p && pageAr(p))}">`;
    el.parentElement._h = null; // thẻ đã khác HTML lúc dựng -> lần vẽ sau so lại từ đầu (vd: thumbnail bị xoá vì nội dung đổi)
  }));
  // biết thêm tỉ lệ trang → có thể đổi tỉ lệ ô; gom lại 1 lần mỗi khung hình
  let arTimer = 0;
  onAspect(() => {
    if (arTimer) return;
    arTimer = requestAnimationFrame(() => {
      arTimer = 0;
      if (Math.abs(boxAspect() - BOX_AR) > .02) render();
      else document.querySelectorAll('.th:not([data-comp]) img').forEach(img => {
        const el = img.parentElement, p = store.pages.find(x => x.id === el.closest('.pg')?.dataset.id);
        if (p) img.style.cssText = imgStyle(p.rot, pageAr(p));
      });
    });
  });
  let lastW = 0, lastH = 0;
  new ResizeObserver(([e]) => {
    const { width, height } = e.contentRect;
    if (Math.abs(width - lastW) < 2 && Math.abs(height - lastH) < 2) return;
    lastW = width; lastH = height;
    if (layout()) render(); // đổi độ phân giải → vẽ lại thumbnail nét hơn
  }).observe($('desk'));
  subscribe(render);
  onLangChange(render);
  render();
}
