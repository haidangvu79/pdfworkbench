// Bàn làm việc: lưới thumbnail, chọn trang, kéo thả xếp lại, thả file từ máy, xem lớn.
import { store, subscribe, commit, update } from '../core/store.js';
import { thumbKey, getThumb, requestThumb, onThumb } from '../core/thumbs.js';
import { importFiles, acceptAttr } from '../core/importers.js';
import { pageToCanvas } from '../core/output.js';
import { esc } from '../core/util.js';
import { toast, run } from './feedback.js';
import { openSigEditor } from './page-editor.js';
import { t, onLangChange } from '../core/i18n.js';
import { bindTouchDrag } from './touch-drag.js';
import { openScanner } from './scanner.js';
import { toDesk } from '../core/textlayer.js';

const p_hasOv = id => !!store.pages.find(p => p.id === id)?.ov?.length;

const $ = id => document.getElementById(id);
const finePointer = matchMedia('(pointer: fine)').matches; // chuột: dùng kéo thả HTML5; cảm ứng: touch-drag.js
// Trang đã ký: thumbnail được vẽ lại KÈM chữ ký (và góc xoay) để nhìn thấy ngay là đã ký.
const comp = new Map(), compPending = new Set();
const compKey = p => p.id + '|' + p.rot + '|' + JSON.stringify(p.ov) + '|' + p.ov.map(o => store.signatures.get(o.sig)?.v || 0).join(',');
async function makeComposite(p, ck) {
  if (compPending.has(ck)) return; compPending.add(ck);
  try {
    const c = await pageToCanvas(p, 45), k = Math.min(1, 300 / Math.max(c.width, c.height));
    const t2 = document.createElement('canvas'); t2.width = Math.round(c.width * k); t2.height = Math.round(c.height * k);
    t2.getContext('2d').drawImage(c, 0, 0, t2.width, t2.height);
    if (comp.size > 150) comp.delete(comp.keys().next().value);
    comp.set(ck, t2.toDataURL('image/jpeg', .85));
    const cur = store.pages.find(x => x.id === p.id);
    const el = cur?.ov?.length && compKey(cur) === ck && document.querySelector(`.pg[data-id="${p.id}"] .th`);
    if (el) { el.innerHTML = `<img src="${comp.get(ck)}" alt="">`; el.dataset.comp = '1'; }
  } catch (e) { console.error(e); } finally { compPending.delete(ck); }
}

/** Trang có chữ ký thật (không tính chữ, con dấu, số trang…) */
const isSigned = p => p.ov.some(o => o.type === 'sig' && [undefined, 'sig'].includes(store.signatures.get(o.sig)?.kind));

const imgStyle = rot => `transform:rotate(${rot}deg)${rot % 180 ? ' scale(.72)' : ''}`;
let dragIds = null;
let lastClick = { id: null, t: 0 }; // lưới vẽ lại sau mỗi click nên tự nhận nháy đúp
let lastPointer = 'mouse';          // chạm (touch/pen): chạm = bật/tắt chọn, không bỏ các trang khác

/** Chuyển các trang ids tới trước/sau trang target (null = cuối). */
function moveIds(ids, target, after) {
  if (target && ids.has(target)) return render();
  commit(s => {
    const moving = s.pages.filter(p => ids.has(p.id)), rest = s.pages.filter(p => !ids.has(p.id));
    const at = target ? rest.findIndex(p => p.id === target) + (after ? 1 : 0) : rest.length;
    rest.splice(at, 0, ...moving); s.pages = rest;
  });
}

export async function addFiles(list) {
  const files = [...list]; if (!files.length) return;
  const r = await run(t('desk.opening'), () => importFiles(files));
  if (!r) return;
  const msgs = [...r.warnings, ...r.errors];
  if (msgs.length) toast(msgs.join(' · '), 6000);
  else if (r.added) toast(t('desk.added', { n: r.added }));
}

function render() {
  const grid = $('grid');
  $('empty').hidden = store.pages.length > 0;
  grid.innerHTML = store.pages.map((p, n) => {
    const s = store.sources.get(p.src), key = thumbKey(p), url = getThumb(key), on = store.sel.has(p.id);
    const ck = p.ov?.length ? compKey(p) : null, curl = ck && comp.get(ck);
    return `<div class="pg${on ? ' sel' : ''}${store.hits.has(p.id) ? ' hit' : ''}" draggable="${finePointer}" data-id="${p.id}" role="option" aria-selected="${on}" tabindex="0">
      <div class="th" data-key="${key}" data-rot="${p.rot}"${curl ? ' data-comp="1"' : ''}>${curl ? `<img src="${curl}" alt="">` : url ? `<img src="${url}" alt="" style="${imgStyle(p.rot)}">` : '<span class="ph">…</span>'}</div>
      <div class="meta"><span class="dot" style="background:${s.color}"></span><span class="num">${n + 1}</span><span class="src" title="${esc(s.name)}">${esc(s.name)} · ${t('desk.pageAbbr')}${p.idx + 1}</span></div>
      ${p.ov?.length ? (isSigned(p) ? `<span class="badge" title="${esc(t('desk.sigBadge', { n: p.ov.length }))}">✍ ${esc(t('desk.signedBadge'))}</span>` : `<span class="badge edited">✎ ${esc(t('desk.editedBadge'))}</span>`) : ''}
      <div class="tools"><button data-pa="sign" title="${esc(t('desk.signBtn'))}">✍</button><button data-pa="rot" title="${esc(t('act.rotr'))}">⟳</button><button data-pa="del" title="${esc(t('desk.delPage'))}">✕</button></div>
    </div>`;
  }).join('');
  grid.querySelectorAll('.th').forEach(el => { if (!getThumb(el.dataset.key)) io.observe(el); });
  for (const p of store.pages) if (p.ov?.length && !comp.has(compKey(p))) makeComposite(p, compKey(p));
  const n = store.pages.length, k = store.sel.size;
  $('stat').textContent = n ? t('stat.pages', { n }) + (k ? ' · ' + t('stat.selected', { k }) : '') : '';
}

const io = new IntersectionObserver(entries => {
  for (const e of entries) if (e.isIntersecting) { io.unobserve(e.target); requestThumb(e.target.dataset.key); }
}, { root: $('desk'), rootMargin: '400px' });

function onClick(e) {
  const card = e.target.closest('.pg'); if (!card || $('grid').dataset.suppressClick) return;
  const id = card.dataset.id, pa = e.target.closest('button')?.dataset.pa;
  if (pa === 'sign') return openSigEditor(id, { add: !p_hasOv(id) });
  if (pa === 'rot') return commit(s => { const p = s.pages.find(x => x.id === id); p.rot = (p.rot + 90) % 360; });
  if (pa === 'del') return commit(s => { s.pages = s.pages.filter(x => x.id !== id); });
  const now = Date.now(), dbl = lastClick.id === id && now - lastClick.t < 400;
  lastClick = { id, t: dbl ? 0 : now };
  if (dbl) return preview(id);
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

export const previewPage = (id, rects) => preview(id, rects);

/** Xem lớn một trang; rects (khung trang gốc, 0..1) được tô vàng — dùng cho kết quả tìm kiếm. */
async function preview(id, rects = []) {
  const p = store.pages.find(x => x.id === id), s = store.sources.get(p.src);
  const c = await pageToCanvas(p, 110);
  if (rects.length) {
    const g = c.getContext('2d'); g.fillStyle = 'rgba(255, 214, 0, .45)'; g.strokeStyle = '#e0a800'; g.lineWidth = 2;
    for (const r0 of rects) { const r = toDesk(r0, p.rot); g.fillRect(r.x * c.width - 3, r.y * c.height - 3, r.w * c.width + 6, r.h * c.height + 6); g.strokeRect(r.x * c.width - 3, r.y * c.height - 3, r.w * c.width + 6, r.h * c.height + 6); }
  }
  $('mImg').src = c.toDataURL('image/jpeg', .9);
  $('mCap').textContent = t('desk.caption', { n: store.pages.indexOf(p) + 1, name: s.name, o: p.idx + 1 });
  $('modal').classList.add('on');
}

function bindDrag(grid) {
  grid.addEventListener('dragstart', e => {
    const card = e.target.closest('.pg'); if (!card) return;
    const id = card.dataset.id;
    if (!store.sel.has(id)) { store.sel.clear(); store.sel.add(id); }
    dragIds = new Set(store.sel);
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-page', id);
    requestAnimationFrame(() => grid.querySelectorAll('.pg').forEach(c => { if (dragIds?.has(c.dataset.id)) c.classList.add('dragging', 'sel'); }));
  });
  grid.addEventListener('dragover', e => {
    if (!dragIds) return; e.preventDefault();
    grid.querySelectorAll('.drop-l,.drop-r').forEach(c => c.classList.remove('drop-l', 'drop-r'));
    const card = e.target.closest('.pg');
    if (card) { const r = card.getBoundingClientRect(); card.classList.add(e.clientX < r.left + r.width / 2 ? 'drop-l' : 'drop-r'); }
  });
  grid.addEventListener('drop', e => {
    if (!dragIds) return; e.preventDefault(); e.stopPropagation();
    const card = e.target.closest('.pg'), ids = dragIds; dragIds = null;
    moveIds(ids, card?.dataset.id, card ? card.classList.contains('drop-r') : true);
  });
  grid.addEventListener('dragend', () => { if (dragIds) { dragIds = null; render(); } });

  grid.addEventListener('pointerdown', e => { lastPointer = e.pointerType || 'mouse'; }, true);
  bindTouchDrag(grid, $('desk'), {
    // không vẽ lại lúc bắt đầu kéo: phần tử đang được chạm phải còn trong DOM
    begin: id => { store.sel.add(id); grid.querySelector(`.pg[data-id="${id}"]`)?.classList.add('sel'); return new Set(store.sel); },
    drop: (ids, target, after) => target ? moveIds(ids, target, after) : render(),
  });
}

function bindFileDrop() {
  const body = document.body;
  body.addEventListener('dragover', e => { if (!dragIds && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); body.classList.add('over'); } });
  body.addEventListener('dragleave', e => { if (!e.relatedTarget) body.classList.remove('over'); });
  body.addEventListener('drop', e => { body.classList.remove('over'); if (dragIds || !e.dataTransfer.files.length) return; e.preventDefault(); addFiles(e.dataTransfer.files); });
  const input = $('fileIn');
  input.accept = acceptAttr();
  $('bAdd').onclick = $('bAdd2').onclick = () => input.click();
  $('bScan2').onclick = () => openScanner();
  input.onchange = () => { addFiles(input.files); input.value = ''; };
}

export function mountDesk() {
  const grid = $('grid');
  grid.addEventListener('click', onClick);
  $('desk').addEventListener('click', e => { if (e.target.id === 'desk' || e.target.id === 'grid') update(s => s.sel.clear()); });
  $('modal').addEventListener('click', () => $('modal').classList.remove('on'));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !document.body.dataset.modal) { $('modal').classList.remove('on'); update(s => s.sel.clear()); } });
  bindDrag(grid);
  bindFileDrop();
  onThumb((key, url) => document.querySelectorAll(`.th[data-key="${key}"]:not([data-comp])`).forEach(el => {
    el.innerHTML = `<img src="${url}" alt="" style="${imgStyle(+el.dataset.rot)}">`;
  }));
  subscribe(render);
  onLangChange(render);
  render();
}
