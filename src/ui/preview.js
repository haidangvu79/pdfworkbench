// Xem lớn một trang (nháy đúp vào trang): thu phóng 100–400 % (nút − +, Ctrl/⌘ + lăn chuột,
// chụm 2 ngón trên touchpad, phím + − 0), kéo để di chuyển, ← → sang trang khác, Esc để đóng.
// Khi phóng to, trang được vẽ lại nét hơn (tối đa 300 dpi).
import { store } from '../core/store.js';
import { pageToCanvas } from '../core/output.js';
import { toDesk } from '../core/textlayer.js';
import { t } from '../core/i18n.js';

const $ = id => document.getElementById(id);
const ZOOMS = [1, 1.25, 1.5, 2, 2.5, 3, 4];
let cur = null; // { id, rects, zoom, dpi, ratio, seq }

function draw(c, p, rects) { // tô các vùng tìm thấy (kết quả tìm kiếm)
  if (!rects.length) return;
  const g = c.getContext('2d'); g.fillStyle = 'rgba(255, 214, 0, .45)'; g.strokeStyle = '#e0a800'; g.lineWidth = 2;
  for (const r0 of rects) {
    const r = toDesk(r0, p.rot), x = r.x * c.width - 3, y = r.y * c.height - 3, w = r.w * c.width + 6, h = r.h * c.height + 6;
    g.fillRect(x, y, w, h); g.strokeRect(x, y, w, h);
  }
}

async function render(dpi) {
  const st = cur, p = store.pages.find(x => x.id === st.id); if (!p) return;
  const my = ++st.seq, c = await pageToCanvas(p, dpi, { crop: !st.rects.length }); // kết quả tìm kiếm: toạ độ theo trang đầy đủ
  if (cur !== st || my !== st.seq) return;
  draw(c, p, st.rects);
  st.dpi = dpi; st.ratio = c.height / c.width;
  $('mImg').src = c.toDataURL('image/jpeg', .9); c.width = c.height = 0;
  fit();
}

function fit() {
  const stage = $('mStage'), img = $('mImg'), st = cur; if (!st?.ratio) return;
  const W = stage.clientWidth - 32, H = stage.clientHeight - 32, w = Math.min(W, H / st.ratio) * st.zoom; // trừ lề 16px
  img.style.width = w + 'px'; img.style.height = w * st.ratio + 'px';
  stage.classList.toggle('zoomed', st.zoom > 1);
  $('mLvl').textContent = Math.round(st.zoom * 100) + '%';
  $('mOut').disabled = st.zoom <= 1; $('mIn').disabled = st.zoom >= ZOOMS[ZOOMS.length - 1];
  // độ nét: px thật trên màn hình / bề rộng trang (inch)
  clearTimeout(st.sharpTimer);
  st.sharpTimer = setTimeout(() => {
    const need = Math.min(300, Math.ceil(w * (devicePixelRatio || 1) / (img.naturalWidth / st.dpi || 1) / 10) * 10);
    if (need > st.dpi * 1.15) render(need);
  }, 250);
}

function setZoom(z, cx, cy) {
  const st = cur, stage = $('mStage'), img = $('mImg');
  z = Math.max(1, Math.min(ZOOMS[ZOOMS.length - 1], z)); if (!st || z === st.zoom) return;
  const r = stage.getBoundingClientRect(), px = cx ?? r.width / 2, py = cy ?? r.height / 2, ir = img.getBoundingClientRect();
  const fx = (r.left + px - ir.left) / ir.width, fy = (r.top + py - ir.top) / ir.height;
  st.zoom = z; fit();
  const nr = img.getBoundingClientRect();
  stage.scrollLeft += nr.left + fx * nr.width - (r.left + px);
  stage.scrollTop += nr.top + fy * nr.height - (r.top + py);
}
const step = d => setZoom(d > 0 ? ZOOMS.find(z => z > cur.zoom + 1e-6) ?? cur.zoom : [...ZOOMS].reverse().find(z => z < cur.zoom - 1e-6) ?? 1);

export async function openPreview(id, rects = []) {
  const p = store.pages.find(x => x.id === id); if (!p) return;
  const s = store.sources.get(p.src);
  cur = { id, rects, zoom: 1, dpi: 0, ratio: 0, seq: 0 };
  $('mCap').textContent = t('desk.caption', { n: store.pages.indexOf(p) + 1, name: s.name, o: p.idx + 1 });
  $('modal').classList.add('on');
  $('mStage').scrollTo(0, 0);
  await render(110);
}

export const closePreview = () => { $('modal').classList.remove('on'); cur = null; $('mImg').removeAttribute('src'); };
export const previewOpen = () => $('modal').classList.contains('on');

function go(d) { // trang trước / sau
  const i = store.pages.findIndex(x => x.id === cur?.id), q = store.pages[i + d];
  if (q) openPreview(q.id);
}

export function mountPreview() {
  $('modal').innerHTML = `
    <div class="pv-stage" id="mStage"><img id="mImg" alt=""></div>
    <div class="pv-bar">
      <button id="mPrev" title="${t('ed.prev')} (←)">‹</button>
      <div class="zoom-ctl pv-zoom"><button id="mOut" title="${t('ed.zoomOut')} (−)">−</button><button id="mLvl" title="${t('ed.zoomFit')} (0)">100%</button><button id="mIn" title="${t('ed.zoomIn')} (+)">+</button></div>
      <button id="mNext" title="${t('ed.next')} (→)">›</button>
      <p id="mCap"></p>
      <button id="mClose" title="Esc">✕</button>
    </div>`;
  const st2 = $('mStage');
  $('mIn').onclick = () => step(1); $('mOut').onclick = () => step(-1); $('mLvl').onclick = () => setZoom(1);
  $('mPrev').onclick = () => go(-1); $('mNext').onclick = () => go(1); $('mClose').onclick = closePreview;
  // bấm ra ngoài trang (nền tối) khi chưa phóng to = đóng
  st2.addEventListener('click', e => { if (e.target === st2 && !st2.classList.contains('zoomed') && !st2.dataset.panned) closePreview(); });
  st2.addEventListener('wheel', e => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const r = st2.getBoundingClientRect();
    setZoom(cur.zoom * Math.exp(-e.deltaY / 300), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  // kéo để di chuyển khi đã phóng to
  let pan = null;
  st2.addEventListener('pointerdown', e => {
    if (!cur || cur.zoom <= 1 || e.button > 0) return;
    pan = { x: e.clientX, y: e.clientY, sl: st2.scrollLeft, st: st2.scrollTop, moved: false };
    st2.setPointerCapture(e.pointerId); e.preventDefault();
  });
  st2.addEventListener('pointermove', e => {
    if (!pan) return;
    if (Math.hypot(e.clientX - pan.x, e.clientY - pan.y) > 3) pan.moved = true;
    st2.scrollLeft = pan.sl - (e.clientX - pan.x); st2.scrollTop = pan.st - (e.clientY - pan.y);
  });
  st2.addEventListener('pointerup', () => {
    if (pan?.moved) { st2.dataset.panned = '1'; setTimeout(() => delete st2.dataset.panned, 50); }
    pan = null;
  });
  addEventListener('resize', () => { if (cur) fit(); });
  document.addEventListener('keydown', e => {
    if (!previewOpen() || document.body.dataset.modal) return;
    const k = e.key;
    if (k === 'Escape') { e.stopPropagation(); closePreview(); }
    else if (k === '+' || k === '=') { e.preventDefault(); step(1); }
    else if (k === '-') { e.preventDefault(); step(-1); }
    else if (k === '0') { e.preventDefault(); setZoom(1); }
    else if (k === 'ArrowLeft' || k === 'PageUp') { e.preventDefault(); go(-1); }
    else if (k === 'ArrowRight' || k === 'PageDown') { e.preventDefault(); go(1); }
    else return;
    e.stopImmediatePropagation();
  }, true);
}
