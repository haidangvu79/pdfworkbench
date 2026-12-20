// Trình chỉnh sửa trang — mọi trang của bàn làm việc trong MỘT màn hình cuộn liên tục (như Adobe Reader):
// chữ ký, chữ (gõ thẳng trên trang), tô sáng (bám theo dòng chữ), vẽ tay, che trắng, che đen, con dấu, cắt lề.
// Mọi thứ là "lớp phủ" (core/overlays.js): kéo để di chuyển (có đường gióng), kéo chấm đỏ để đổi cỡ.
// Hoàn tác / làm lại dùng chung cho mọi trang; bấm "Xong" = 1 bước hoàn tác trên bàn làm việc.
// Phím: V S T H D W R M K chọn công cụ · Ctrl+C/X/V/D · Delete · mũi tên · Ctrl+Z/Y · PageUp/PageDown · Ctrl ± 0.
import { store, commit, getSetting, setSetting } from '../core/store.js';
import { pageToCanvas } from '../core/output.js';
import { RECT_STYLE, rectCss } from '../core/overlays.js';
import { ensureFonts } from '../core/lazyfonts.js';
import { resolveFont, canUseLocalFonts, localFontsAllowed, allowLocalFonts } from '../core/fontmatch.js';
import { rotRect, unrotRect } from '../core/crop.js';
import { makeTextImage, registerInkImage, FONTS } from '../core/textimg.js';
import { addSignatureFromFile } from '../core/signature.js';
import { pageLines, toDesk, xAt } from '../core/textlayer.js';
import { aspectOf } from '../core/thumbs.js';
import { t, getLang } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { openSheet } from './sheet.js';
import { toast, run } from './feedback.js';
import { openSigPad } from './sig-pad.js';
import { saveAllPdf } from './save-all.js';
import { icon } from './icons.js';

const NEW_SIG = { cx: .72, cy: .84, w: .26, angle: -3, opacity: .95 };
const NOTE_COLOR = '#ffc83d';
const MODES = [ // [mode, tên icon SVG, phím tắt]
  ['select', 'cursor', 'v'], ['sig', 'sign', 's'], ['text', 'textAdd', 't'], ['edit', 'textEdit', 'e'], ['highlight', 'marker', 'h'], ['note', 'note', 'n'], ['draw', 'draw', 'd'],
  ['white', 'whiteout', 'w'], ['redact', 'redact', 'r'], ['stamp', 'stamp', 'm'], ['crop', 'crop', 'k'],
];
const KEY2MODE = Object.fromEntries(MODES.map(([m, , k]) => [k, m]));
const RECT_MODES = new Set(['highlight', 'white', 'redact', 'crop']);
// 'crop' = khung cắt lề: nằm chung trong danh sách lớp phủ (để có hoàn tác, kéo, đổi cỡ) nhưng khi lưu thì tách ra p.crop
const CROP_STYLE = { css: 'transparent', opacity: 1 };
const rstyle = m => m === 'crop' ? CROP_STYLE : RECT_STYLE[m];
const COLORS = { black: '#18181c', blue: '#1c3f94', red: '#c8322b', green: '#1f7a4d' };
const STAMPS = {
  en: ['PAID', 'APPROVED', 'RECEIVED', 'COPY', 'CONFIDENTIAL', 'DRAFT'],
  fr: ['PAYÉ', 'APPROUVÉ', 'REÇU', 'COPIE CONFORME', 'CONFIDENTIEL', 'BROUILLON'],
  vi: ['ĐÃ THANH TOÁN', 'ĐÃ DUYỆT', 'ĐÃ NHẬN', 'BẢN SAO', 'MẬT', 'BẢN NHÁP'],
};
const TEXT_H = .026;   // chiều cao 1 dòng chữ mới so với chiều cao trang
const SNAP_PX = 6;     // khoảng hít đường gióng (px màn hình)
const today = () => new Date().toLocaleDateString(getLang() === 'en' ? 'en-GB' : getLang() === 'fr' ? 'fr-FR' : 'vi-VN');
const colorChips = (attr, cur) => Object.entries(COLORS).map(([k, v]) => `<button class="swatch${k === cur ? ' on' : ''}" data-${attr}="${k}" style="--c:${v}" aria-label="${k}"></button>`).join('');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const isTyping = el => el?.matches?.('input[type=text], input:not([type]), textarea, [contenteditable]');

let clipboard = null; // lớp phủ đã sao chép (giữ qua các lần mở trình sửa)

/** Giữ tên cũ cho phần ký tên */
export const openSigEditor = (pageId, opts = {}) => openPageEditor(pageId, { ...opts, mode: 'sig' });

/**
 * @param pageId        trang mở sẵn (cuộn tới)
 * @param opts.mode     công cụ mở sẵn
 * @param opts.add      (chế độ ký) thêm ngay chữ ký đang chọn vào trang đó
 * @param opts.alsoIds  các trang khác có thể áp dụng cùng bố trí với trang mở sẵn
 */
export async function openPageEditor(pageId, { mode = 'select', add = false, alsoIds = [] } = {}) {
  const start = store.pages.find(x => x.id === pageId); if (!start) return;
  const pages = store.pages.slice(), byId = new Map(pages.map(p => [p.id, p]));
  // lớp phủ đang sửa của từng trang (bản sao) + bản gốc để biết trang nào đổi
  const works = new Map(), init = new Map();
  for (const p of pages) {
    const w = (p.ov || []).map(o => ({ ...o }));
    if (p.crop) w.push({ type: 'rect', mode: 'crop', ...rotRect(p.crop, p.rot) });
    works.set(p.id, w); init.set(p.id, JSON.stringify(w));
  }
  let cur = null; // { pid, i } lớp phủ đang chọn
  if (mode === 'sig' && add && store.activeSig) { const w = works.get(pageId); w.push({ type: 'sig', sig: store.activeSig, ...NEW_SIG }); cur = { pid: pageId, i: w.length - 1 }; }
  const others = alsoIds.filter(id => id !== pageId && byId.has(id));
  const st = { mode, textColor: getSetting('ed.textColor', 'black'), font: getSetting('ed.font', 'sans'), inkColor: getSetting('ed.inkColor', 'blue'), inkW: +getSetting('ed.inkW', 3), stampColor: getSetting('ed.stampColor', 'red'), stampDate: getSetting('ed.stampDate', true) };
  const tip = (m, k) => `${t('ed.m.' + m)} (${k.toUpperCase()})`;

  const sh = openSheet({ title: t('ed.titleAll', { n: pages.length }), wide: true, html: `
    <div class="sig-layout">
      <div class="stage-wrap">
        <div class="stage ed-pages" data-mode="${mode}" tabindex="-1">${pages.map((p, n) => `<div class="paper" data-pid="${p.id}"><canvas class="base"></canvas><span class="pg-no">${n + 1}</span></div>`).join('')}</div>
        <div class="zoom-ctl" role="group" aria-label="Zoom"><button data-zout title="${esc(t('ed.zoomOut'))} (Ctrl −)">−</button><button data-zlvl title="${esc(t('ed.zoomFit'))} (Ctrl 0)">100%</button><button data-zin title="${esc(t('ed.zoomIn'))} (Ctrl +)">+</button></div>
      </div>
      <div class="sig-side">
        <div class="ed-modes" role="toolbar">${MODES.map(([m, ic, k]) => `<button data-m="${m}" title="${esc(tip(m, k))}"><span class="ed-ic" aria-hidden="true">${icon(ic, 18)}</span><small>${t('ed.m.' + m)}</small></button>`).join('')}</div>
        <div data-panel="select"><p class="hint">${t('ed.selectHint')}</p></div>
        <div data-panel="sig">
          <div class="need-sig" data-need hidden>
            <p>${t('ed.noSig')}</p>
            <div class="row"><button class="primary" data-mk="photo">📷 ${t('sign.photo')}</button><button class="primary" data-mk="draw">✎ ${t('sign.draw')}</button></div>
            <input type="file" accept="image/*" hidden data-mkfile>
          </div>
          <button data-add>＋ ${t('ed.add')}</button>
        </div>
        <div data-panel="text">
          <div class="row"><select data-font><option value="sans">${t('ed.f.sans')}</option><option value="serif">${t('ed.f.serif')}</option><option value="hand">${t('ed.f.hand')}</option></select></div>
          <div class="swatches">${colorChips('tc', st.textColor)}</div>
          <p class="hint">${t('ed.textHint2')}</p>
        </div>
        <div data-panel="edit">
          <p class="hint">${t('ed.editHint')}</p>
          <label class="chk"><input type="checkbox" data-editpara${getSetting('ed.para', false) ? ' checked' : ''}><span>${t('ed.editPara')}</span></label>
          <p class="font-info" data-fontinfo hidden></p>
          ${canUseLocalFonts() ? `<button data-localfonts hidden>🖥 ${t('ed.localFonts')}</button>` : ''}
          <label class="chk"><input type="checkbox" data-erase${getSetting('ed.erase', true) ? ' checked' : ''}><span>${t('ed.erase')}</span></label>
        </div>
        <div data-panel="draw">
          <div class="swatches">${colorChips('ic', st.inkColor)}</div>
          <label class="f">${t('ed.inkW')}<input type="range" min="1" max="10" data-inkw></label>
          <p class="hint">${t('ed.drawHint')}</p>
        </div>
        <div data-panel="rect"><p class="hint" data-recthint></p></div>
        <div data-panel="note"><p class="hint">${t('vw.noteHint')}</p></div>
        <div data-panel="stamp">
          <div class="stamps">${(STAMPS[getLang()] || STAMPS.en).map(s => `<button data-stamp="${esc(s)}">${esc(s)}</button>`).join('')}</div>
          <div class="row"><input type="text" data-stamptext placeholder="${esc(t('ed.stampPh'))}"><button data-stampcustom>＋</button></div>
          <label class="chk"><input type="checkbox" data-stampdate> ${t('ed.stampDate')}</label>
          <div class="swatches">${colorChips('sc', st.stampColor)}</div>
        </div>
        <div class="sig-ctl" data-ctl hidden>
          <label class="f" data-only="note" hidden>${t('vw.note')}<textarea rows="3" data-notetext placeholder="${esc(t('vw.notePh'))}"></textarea></label>
          <label class="f" data-only="img">${t('ed.angle')} <output data-o="angle"></output><input type="range" min="-30" max="30" step="1" data-k="angle"></label>
          <label class="f" data-only="op">${t('ed.opacity')} <output data-o="opacity"></output><input type="range" min="10" max="100" step="1" data-k="opacity"></label>
          <label class="f" data-only="img">${t('ed.size')} <output data-o="w"></output><input type="range" min="2" max="90" step="1" data-k="w"></label>
          <label class="chk" data-decoall-row hidden><input type="checkbox" data-decoall checked> <span data-decoall-txt></span></label>
          <div class="row"><button data-dup title="Ctrl+D">⧉ ${t('ed.ctx.dup')}</button><button data-del title="Delete">✕ ${t('ed.delItem')}</button></div>
        </div>
        ${others.length ? `<label class="chk"><input type="checkbox" data-all checked> ${t('ed.all', { n: others.length })}</label>` : ''}
        <span class="grow"></span>
        <details class="ed-keys-box"><summary>${t('ed.keysTitle')}</summary><p class="hint ed-keys">${t('ed.keysHint')}</p></details>
        ${pages.length > 1 ? `<div class="row ed-nav"><button data-pgprev title="${esc(t('ed.prev'))} (PageUp)">‹</button><span data-pgnum>1 / ${pages.length}</span><button data-pgnext title="${esc(t('ed.next'))} (PageDown)">›</button></div>` : ''}
        <div class="row ed-hist"><button data-undo title="${esc(t('act.undo'))} (Ctrl+Z)">↶ ${t('act.undo')}</button><button data-redo title="${esc(t('act.redo'))} (Ctrl+Y)">↷ ${t('act.redo')}</button></div>
        <div class="row ed-actions"><button data-close>${t('ed.cancel')}</button><button data-ok>${t('ed.ok')}</button><button class="primary" data-oksave>⤓ ${t('ed.okSave')}</button></div>
      </div>
    </div>` });
  const $ = q => sh.$(q), $$ = q => sh.$$(q);
  const view = $('.ed-pages'), paperOf = pid => view.querySelector(`.paper[data-pid="${pid}"]`);
  const sigOf = o => o?.type === 'sig' ? store.signatures.get(o.sig) : null;
  const curO = () => cur && works.get(cur.pid)?.[cur.i];

  // ---------- kích thước trang, thu phóng ----------
  // ratio = cao / rộng của trang đang hiển thị (ước theo thumbnail, chính xác sau khi vẽ)
  const ratio = new Map(pages.map(p => { const a = aspectOf(p.src, p.idx); return [p.id, a ? (p.rot % 180 ? a : 1 / a) : Math.SQRT2]; }));
  const ZOOMS = [1, 1.25, 1.5, 2, 2.5, 3, 4];
  let zoom = 1, sharpTimer;
  const pageW = pid => { // bề rộng hiển thị của trang ở mức zoom hiện tại
    const W = view.clientWidth - 48, H = view.clientHeight - 40;
    return Math.max(120, Math.min(W, H / ratio.get(pid))) * zoom;
  };
  const sizePaper = pid => { const el = paperOf(pid), w = pageW(pid); el.style.width = w + 'px'; el.style.height = w * ratio.get(pid) + 'px'; };
  const layout = () => {
    for (const p of pages) sizePaper(p.id);
    $('[data-zlvl]').textContent = Math.round(zoom * 100) + '%';
    $('[data-zout]').disabled = zoom <= 1; $('[data-zin]').disabled = zoom >= ZOOMS[ZOOMS.length - 1];
    view.classList.toggle('zoomed', zoom > 1);
    clearTimeout(sharpTimer); sharpTimer = setTimeout(sharpenVisible, 250);
  };
  const setZoom = (z, cx, cy) => { // giữ nguyên điểm (cx, cy) của khung nhìn
    z = clamp(z, 1, ZOOMS[ZOOMS.length - 1]); if (z === zoom) return;
    const r = view.getBoundingClientRect(), px = cx ?? r.width / 2, py = cy ?? r.height / 2;
    const anchor = document.elementFromPoint(r.left + px, r.top + py)?.closest?.('.paper') || activePaper();
    const ar = anchor.getBoundingClientRect(), fx = (r.left + px - ar.left) / ar.width, fy = (r.top + py - ar.top) / ar.height;
    zoom = z; layout();
    const nr = anchor.getBoundingClientRect();
    view.scrollLeft += nr.left + fx * nr.width - (r.left + px);
    view.scrollTop += nr.top + fy * nr.height - (r.top + py);
  };
  const step = d => setZoom(d > 0 ? ZOOMS.find(z => z > zoom + 1e-6) ?? zoom : [...ZOOMS].reverse().find(z => z < zoom - 1e-6) ?? 1);
  view.addEventListener('wheel', e => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const r = view.getBoundingClientRect();
    setZoom(zoom * Math.exp(-e.deltaY / 300), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  $('[data-zin]').onclick = () => step(1); $('[data-zout]').onclick = () => step(-1); $('[data-zlvl]').onclick = () => setZoom(1);

  // ---------- vẽ trang (chỉ trang gần vùng nhìn; trang ở xa được giải phóng để đỡ tốn bộ nhớ) ----------
  const dpiOf = new Map(); // pid -> dpi đã vẽ (số) | Symbol đang vẽ
  async function renderPage(pid, dpi) {
    const p = byId.get(pid), my = Symbol(); dpiOf.set(pid, my);
    const c = await pageToCanvas(p, dpi, { overlays: false, crop: false });
    if (!sh.el.isConnected || dpiOf.get(pid) !== my) return;
    const base = paperOf(pid).querySelector('.base');
    base.width = c.width; base.height = c.height; base.getContext('2d').drawImage(c, 0, 0); c.width = c.height = 0;
    dpiOf.set(pid, dpi);
    const r = base.height / base.width;
    if (Math.abs(r - ratio.get(pid)) > .003) { ratio.set(pid, r); sizePaper(pid); }
  }
  const neededDpi = pid => { // dpi đủ nét cho cỡ đang hiển thị (bề rộng trang ~ 8,3 inch nếu chưa biết)
    const base = paperOf(pid).querySelector('.base'), d = dpiOf.get(pid);
    const inches = typeof d === 'number' && base.width ? base.width / d : 8.27;
    return clamp(Math.ceil(pageW(pid) * (devicePixelRatio || 1) / inches / 10) * 10, 60, 300);
  };
  const visible = new Set();
  const io = new IntersectionObserver(entries => {
    for (const e of entries) {
      const pid = e.target.dataset.pid;
      if (e.isIntersecting) { visible.add(pid); if (typeof dpiOf.get(pid) !== 'number') renderPage(pid, neededDpi(pid)); }
      else { // ra xa: giải phóng ảnh trang
        visible.delete(pid); dpiOf.delete(pid);
        const b = e.target.querySelector('.base'); b.width = b.height = 0;
      }
    }
  }, { root: view, rootMargin: '1200px 0px' });
  view.querySelectorAll('.paper').forEach(el => io.observe(el));
  function sharpenVisible() { for (const pid of visible) { const d = dpiOf.get(pid); if (typeof d === 'number' && neededDpi(pid) > d * 1.15) renderPage(pid, neededDpi(pid)); } }

  // trang "đang làm việc": trang ở giữa khung nhìn (dán, thêm chữ ký, con dấu… vào trang này)
  let activeId = pageId;
  const activePaper = () => paperOf(activeId);
  const setActive = pid => {
    paperOf(activeId)?.classList.remove('active'); activeId = pid; paperOf(pid).classList.add('active');
    const n = pages.findIndex(p => p.id === pid);
    const num = $('[data-pgnum]'); if (num) num.textContent = `${n + 1} / ${pages.length}`;
    const prev = $('[data-pgprev]'), next = $('[data-pgnext]'); if (prev) prev.disabled = n <= 0; if (next) next.disabled = n >= pages.length - 1;
  };
  const updateActive = () => {
    const r = view.getBoundingClientRect(), mid = r.top + r.height / 2;
    let best = null, bd = Infinity;
    for (const pid of visible.size ? visible : [activeId]) {
      const b = paperOf(pid).getBoundingClientRect(), d = mid < b.top ? b.top - mid : mid > b.bottom ? mid - b.bottom : 0;
      if (d < bd) { bd = d; best = pid; }
    }
    if (best && best !== activeId) setActive(best);
  };
  let scrollRaf = 0;
  view.addEventListener('scroll', () => { if (!scrollRaf) scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; updateActive(); }); });
  const gotoPage = d => {
    const n = pages.findIndex(p => p.id === activeId) + d, q = pages[n]; if (!q) return;
    setActive(q.id); paperOf(q.id).scrollIntoView({ block: 'start' });
  };
  $('[data-pgprev]')?.addEventListener('click', () => gotoPage(-1));
  $('[data-pgnext]')?.addEventListener('click', () => gotoPage(1));

  // ---------- hoàn tác / làm lại (mọi trang) ----------
  const past = [], future = [];
  let pending = null, keyTimer, asyncWork = Promise.resolve();
  const state = () => ({ w: JSON.stringify([...works]), cur: cur && { ...cur } });
  const refreshHist = () => { $('[data-undo]').disabled = !past.length; $('[data-redo]').disabled = !future.length; };
  const begin = () => { pending ??= state(); };
  const end = () => {
    if (pending && pending.w !== JSON.stringify([...works])) { past.push(pending); if (past.length > 200) past.shift(); future.length = 0; }
    pending = null; refreshHist();
  };
  const change = fn => {
    begin(); const r = fn();
    if (r?.then) { asyncWork = r.finally(end); return asyncWork; }
    end(); return r;
  };
  const restore = sv => {
    for (const [pid, w] of JSON.parse(sv.w)) works.set(pid, w);
    cur = sv.cur && works.get(sv.cur.pid)?.[sv.cur.i] ? sv.cur : null;
    drawAll(); refreshHist();
  };
  const busy = () => drag || stroke || hl || inline;
  const undo = () => { if (busy()) return; end(); if (!past.length) return; future.push(state()); restore(past.pop()); };
  const redo = () => { if (busy()) return; end(); if (!future.length) return; past.push(state()); restore(future.pop()); };

  // ---------- vẽ các lớp phủ ----------
  const place = (el, o) => {
    if (o.type === 'note') {
      el.style.left = o.cx * 100 + '%'; el.style.top = o.cy * 100 + '%';
      return;
    }
    el.style.left = o.cx * 100 + '%'; el.style.top = o.cy * 100 + '%'; el.style.width = o.w * 100 + '%';
    if (o.type === 'rect') el.style.height = o.h * 100 + '%';
    el.style.transform = `translate(-50%,-50%) rotate(${o.angle || 0}deg)`;
    el.style.opacity = o.opacity ?? (o.type === 'rect' ? rstyle(o.mode).opacity : .95);
  };
  const drawPage = pid => {
    const paper = paperOf(pid);
    paper.querySelectorAll('.ov:not(.hl-preview)').forEach(n => n.remove());
    works.get(pid).forEach((o, i) => {
      const el = document.createElement('div');
      el.className = 'ov' + (cur?.pid === pid && cur.i === i ? ' on' : '') + (o.type === 'rect' ? ' rect ' + o.mode : o.type === 'note' ? ' note' : '');
      el.dataset.i = i;
      if (o.type === 'note') {
        el.style.setProperty('--c', o.color || NOTE_COLOR);
        el.title = o.text || '';
        el.innerHTML = icon('note');
      } else {
        if (o.type === 'rect') el.style.background = o.mode === 'crop' ? CROP_STYLE.css : rectCss(o);
        else { const s = sigOf(o); if (!s) return; el.innerHTML = `<img src="${s.url}" alt="" draggable="false">`; if (s.kind === 'text') el.classList.add('txt'); if (o.blend === 'normal') el.classList.add('normal'); }
        el.insertAdjacentHTML('beforeend', `<span class="hdl" title="${esc(t('ed.resize'))}"></span>`);
      }
      place(el, o); paper.appendChild(el);
    });
  };
  const showCtl = () => {
    const o = curO();
    $('[data-ctl]').hidden = !o || o.mode === 'crop'; // khung cắt: không xoay / làm mờ
    if (!o) return;
    const isNote = o.type === 'note', img = o.type === 'sig';
    $$('[data-only="img"]').forEach(x => { x.hidden = !img; });
    $$('[data-only="op"]').forEach(x => { x.hidden = isNote; });
    $$('[data-only="note"]').forEach(x => { x.hidden = !isNote; });
    $('[data-decoall-row]').hidden = !o.deco || pages.length < 2;
    if (o.deco) $('[data-decoall-txt]').textContent = t(o.deco === 'wm' ? 'ed.decoAllWm' : 'ed.decoAllNum');
    if (isNote) {
      const ta = $('[data-notetext]');
      if (document.activeElement !== ta) ta.value = o.text || '';
      return;
    }
    const v = { angle: o.angle || 0, opacity: Math.round((o.opacity ?? (img ? .95 : rstyle(o.mode).opacity)) * 100), w: Math.round(o.w * 100) };
    for (const k in v) { $(`[data-k="${k}"]`).value = v[k]; $(`[data-o="${k}"]`).textContent = k === 'angle' ? v[k] + '°' : v[k] + '%'; }
  };
  const drawAll = () => { for (const p of pages) drawPage(p.id); showCtl(); };
  const redraw = (...pids) => { for (const pid of new Set(pids)) if (pid) drawPage(pid); showCtl(); };
  const select = (pid, i) => { // chỉ đổi class (không dựng lại phần tử: để nháy đúp vẫn nhận đúng phần tử)
    view.querySelectorAll('.ov.on').forEach(el => el.classList.remove('on'));
    cur = pid != null && i >= 0 ? { pid, i } : null;
    if (cur) paperOf(pid).querySelector(`.ov[data-i="${i}"]:not(.hl-preview)`)?.classList.add('on');
    showCtl();
  };

  // ---------- inline: gõ chữ thẳng trên trang ----------
  // inline = { pid, ta, i (lớp phủ đang sửa, -1 nếu mới), x, y (góc trên-trái, phần trang), lineH (phần chiều cao trang), style }
  let inline = null;
  const closeInline = () => { const v = inline; inline = null; v.ta.remove(); paperOf(v.pid).querySelector('.ov.editing')?.classList.remove('editing'); return v; };
  const cancelInline = () => {
    if (!inline) return;
    const v = closeInline();
    if (v.edit) { const w = works.get(v.pid), k = w.indexOf(v.edit.cover); if (k >= 0) w.splice(k, 1); cur = null; redraw(v.pid); end(); } // bỏ sửa: gỡ ô che
  };
  function commitInline() {
    if (!inline) return;
    if (inline.edit) { commitEdit(); return; }
    const { pid, ta, i, x, y, lineH, style } = closeInline(), text = ta.value.replace(/\s+$/, '');
    const w = works.get(pid), o = i >= 0 ? w[i] : null, s = sigOf(o);
    if (!text) { if (o) change(() => { w.splice(i, 1); cur = null; redraw(pid); }); return; } // xoá hết chữ = xoá ô
    if (o && s?.text === text) return;
    change(async () => {
      const id = await makeTextImage(text, style), n = store.signatures.get(id), lines = text.split('\n').length;
      if (o && s?.fit && n.fit) { // chữ đã sửa theo font PDF: giữ cỡ chữ, lề trái và đường chân chữ
        const h0 = (o.w / s.aspect) / ratio.get(pid), em = h0 * s.fit.em, left = o.cx - o.w / 2 + s.fit.left * o.w, base = o.cy - h0 / 2 + s.fit.base * h0;
        w[i] = { ...o, sig: id, ...fitBox(pid, n, em, left, base) }; cur = { pid, i }; redraw(pid); return;
      }
      const nw = Math.min(.95, lineH * lines * ratio.get(pid) * n.aspect); // giữ chiều cao 1 dòng
      const no = { type: 'sig', sig: id, cx: clamp(x + nw / 2, nw / 2, 1 - nw / 2), cy: y + lineH * lines / 2, w: nw, angle: o?.angle || 0, opacity: o?.opacity ?? 1 };
      if (o) { w[i] = no; cur = { pid, i }; } else { w.push(no); cur = { pid, i: w.length - 1 }; }
      redraw(pid);
    });
  }
  function openInline(pid, x, y, i = -1) {
    if (inline) commitInline();
    const paper = paperOf(pid), r = paper.getBoundingClientRect(), o = i >= 0 ? works.get(pid)[i] : null, s = sigOf(o);
    const lines = s?.text ? s.text.split('\n').length : 1;
    const hTot = o ? (o.w / s.aspect) / ratio.get(pid) : TEXT_H; // chiều cao cả ô (phần chiều cao trang)
    const lineH = o ? hTot / lines : TEXT_H, style = s?.style || { font: st.font, color: COLORS[st.textColor] };
    const left = o ? o.cx - o.w / 2 : x, top = o ? o.cy - hTot / 2 : y - lineH / 2;
    const ta = document.createElement('textarea');
    ta.className = 'ed-inline'; ta.rows = lines; ta.value = s?.text || ''; ta.spellcheck = false; ta.placeholder = t('ed.textPh2');
    if (style.font === 'hand') ensureFonts('hand');
    if (style.family) ensureFonts('pdf');
    Object.assign(ta.style, { left: left * 100 + '%', top: top * 100 + '%', fontSize: (s?.fit ? hTot * s.fit.em : lineH * .78) * r.height + 'px', lineHeight: lineH * r.height + 'px',
      fontFamily: style.family || FONTS[style.font || 'sans'] || 'sans-serif', fontWeight: style.weight || '', fontStyle: style.style || '', color: style.color || COLORS.black });
    paper.appendChild(ta);
    if (o) paper.querySelector(`.ov[data-i="${i}"]`)?.classList.add('editing');
    const grow = () => { ta.style.width = '0px'; ta.style.width = Math.max(40, ta.scrollWidth + 6) + 'px'; ta.rows = Math.max(1, ta.value.split('\n').length); };
    ta.addEventListener('input', grow);
    ta.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitInline(); }
    });
    ta.addEventListener('blur', () => setTimeout(() => { if (inline?.ta === ta) commitInline(); }));
    inline = { pid, ta, i, x: left, y: top, lineH, style };
    grow(); requestAnimationFrame(() => ta.focus());
  }

  // ---------- sửa chữ có sẵn: che chữ cũ, gõ lại bằng đúng font / cỡ / màu của PDF ----------
  // vị trí ảnh chữ (đã biết baseline) để chữ mới nằm đúng chỗ chữ cũ: em = cỡ chữ (phần chiều cao trang)
  const fitBox = (pid, n, em, left, base) => {
    const h = em / n.fit.em, w = h * n.aspect * ratio.get(pid), x = left - n.fit.left * w, y = base - n.fit.base * h;
    return { cx: x + w / 2, cy: y + h / 2, w };
  };
  // mảnh chữ dưới con trỏ, gộp các mảnh liền nhau cùng font và cỡ trên cùng dòng (hoặc cả đoạn nếu asPara)
  const makeRowRun = (part, lines, hit) => {
    const em = hit.size * ratio.get(hit._pid);
    let str = '';
    part.forEach((l, k) => { if (k && l.x - (part[k - 1].x + part[k - 1].w) > em * .15 && !/\s$/.test(str) && !/^\s/.test(l.str)) str += ' '; str += l.str; });
    const x0 = Math.min(...part.map(l => l.x)), x1 = Math.max(...part.map(l => l.x + l.w));
    const near = lines.filter(l => !part.includes(l) && l.x < x1 && l.x + l.w > x0);
    const above = near.filter(l => l.base < hit.base - hit.size * .3).map(l => l.base + l.size * .28);
    const below = near.filter(l => l.base > hit.base + hit.size * .3).map(l => l.base - l.size * .8);
    const top = Math.max(hit.base - hit.size * 1.02, ...above), bottom = Math.min(hit.base + hit.size * .3, ...below);
    return { str: str.replace(/\s+$/, ''), font: hit.font, size: hit.size, base: hit.base, left: part[0].x0 ?? x0, x0, x1, top, bottom, part };
  };
  const runAt = async (pid, x, y, asPara = false) => {
    const p = byId.get(pid); if (((p.rot % 360) + 360) % 360) return null;
    const lines = (await linesOf(pid)).filter(l => l.horiz && l.font && l.size);
    const hit = lines.find(l => x >= l.x - .003 && x <= l.x + l.w + .003 && y >= l.base - l.size * 1.05 && y <= l.base + l.size * .3);
    if (!hit) return null;
    const rat = ratio.get(pid), em = hit.size * rat; // cỡ chữ theo bề rộng trang
    const splitRow = items => {
      const sorted = items.slice().sort((a, b) => a.x - b.x), groups = [];
      for (const it of sorted) {
        const g = groups[groups.length - 1];
        if (!g || it.x - (g[g.length - 1].x + g[g.length - 1].w) >= em * 1.2) groups.push([it]);
        else g.push(it);
      }
      return groups;
    };
    const sameRow = lines.filter(l => l.font === hit.font && Math.abs(l.size - hit.size) < hit.size * .05 && Math.abs(l.base - hit.base) < hit.size * .3);
    const hitGroup = splitRow(sameRow).find(g => g.includes(hit));
    if (!hitGroup) return null;
    const seed = makeRowRun(hitGroup, lines, { ...hit, _pid: pid });
    if (!asPara) return seed;

    // gom mọi dòng cùng font & gần cùng cỡ chữ trong tài liệu, tách cột theo khoảng hở ngang
    const sameFont = lines.filter(l => l.font === hit.font && Math.abs(l.size - hit.size) <= hit.size * .08).sort((a, b) => a.base - b.base);
    const buckets = [];
    for (const l of sameFont) {
      const b = buckets[buckets.length - 1];
      if (!b || Math.abs(l.base - b.base) >= hit.size * .3) buckets.push({ base: l.base, items: [l] });
      else b.items.push(l);
    }
    const rowRuns = [];
    for (const b of buckets) {
      for (const g of splitRow(b.items)) {
        const ref = g[0];
        rowRuns.push(makeRowRun(g, lines, { ...ref, base: b.base, _pid: pid }));
      }
    }
    const si = rowRuns.findIndex(r => r.part.includes(hit));
    if (si < 0) return seed;
    const picked = [rowRuns[si]];
    let px0 = seed.x0, px1 = seed.x1, lead = null;
    const colOk = c => c.x0 < px1 && c.x1 > px0 && Math.abs(c.x0 - px0) <= em * 3.5;
    const dyOk = dy => dy > hit.size * .7 && dy <= hit.size * 1.9 && (!lead || dy <= lead * 1.38);
    // mở rộng xuống dưới
    for (let k = si + 1; k < rowRuns.length; k++) {
      const prev = picked[picked.length - 1], c = rowRuns[k], dy = c.base - prev.base;
      if (dy > hit.size * 2.2) break;
      if (dy < hit.size * .3 || !colOk(c) || !dyOk(dy)) continue;
      const curW = px1 - px0;
      if (picked.length > 1 && curW > em * 10 && prev.x1 < px1 - em * 5 && (prev.x1 - prev.x0) < curW * .75) break;
      picked.push(c); px0 = Math.min(px0, c.x0); px1 = Math.max(px1, c.x1); lead ??= dy;
    }
    // mở rộng lên trên
    for (let k = si - 1; k >= 0; k--) {
      const next = picked[0], c = rowRuns[k], dy = next.base - c.base;
      if (dy > hit.size * 2.2) break;
      if (dy < hit.size * .3 || !colOk(c) || !dyOk(dy)) continue;
      const curW = px1 - px0;
      if (curW > em * 10 && c.x1 < px1 - em * 5 && (c.x1 - c.x0) < curW * .75) break;
      picked.unshift(c); px0 = Math.min(px0, c.x0); px1 = Math.max(px1, c.x1); lead ??= dy;
    }
    if (picked.length <= 1) return seed;
    const gaps = [];
    for (let i = 1; i < picked.length; i++) gaps.push(picked[i].base - picked[i - 1].base);
    gaps.sort((a, b) => a - b);
    const medLead = gaps[gaps.length >> 1] || hit.size * 1.25;
    const allParts = new Set(picked.flatMap(r => r.part));
    const x0 = Math.min(...picked.map(r => r.x0)), x1 = Math.max(...picked.map(r => r.x1)), paraW = x1 - x0;
    const near = lines.filter(l => !allParts.has(l) && l.x < x1 && l.x + l.w > x0);
    const first = picked[0], last = picked[picked.length - 1];
    const above = near.filter(l => l.base < first.base - hit.size * .3).map(l => l.base + l.size * .28);
    const below = near.filter(l => l.base > last.base + hit.size * .3).map(l => l.base - l.size * .8);
    const top = Math.max(first.base - hit.size * 1.02, ...above);
    const bottom = Math.min(last.base + hit.size * .3, ...below);
    // nối dòng đầy chiều ngang thành đoạn tự động xuống dòng; giữ \n sau dòng ngắn (địa chỉ, gạch đầu dòng…)
    let str = '';
    picked.forEach((r, i) => {
      if (!i) { str = r.str; return; }
      const prev = picked[i - 1], full = (prev.x1 - prev.x0) >= paraW * .78 && !/[:•]$/.test(prev.str);
      if (full && /[a-zA-ZÀ-ỹ]-$/.test(prev.str)) str = str.slice(0, -1) + r.str;
      else str += (full ? ' ' : '\n') + r.str;
    });
    return { str, font: hit.font, size: hit.size, base: first.base, left: x0, x0, x1, top, bottom, multi: true, lead: medLead, paraW };
  };
  // màu nền và màu chữ quanh vùng đó (lấy từ ảnh trang đang hiển thị)
  const sampleColors = (pid, r) => {
    const c = paperOf(pid).querySelector('.base'), out = { bg: '#ffffff', ink: '#000000' };
    if (!c?.width) return out;
    const X0 = Math.max(0, Math.floor(r.x0 * c.width) - 2), Y0 = Math.max(0, Math.floor(r.top * c.height) - 2);
    const X1 = Math.min(c.width, Math.ceil(r.x1 * c.width) + 2), Y1 = Math.min(c.height, Math.ceil(r.bottom * c.height) + 2), W = X1 - X0, H = Y1 - Y0;
    if (W < 3 || H < 3) return out;
    const d = c.getContext('2d', { willReadFrequently: true }).getImageData(X0, Y0, W, H).data, px = (x, y) => { const i = (y * W + x) * 4; return [d[i], d[i + 1], d[i + 2]]; };
    const ring = [];
    for (let x = 0; x < W; x++) ring.push(px(x, 0), px(x, H - 1));
    for (let y = 0; y < H; y++) ring.push(px(0, y), px(W - 1, y));
    const med = k => ring.map(v => v[k]).sort((a, b) => a - b)[ring.length >> 1], bg = [med(0), med(1), med(2)];
    const all = []; let max = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const v = px(x, y), dd = Math.abs(v[0] - bg[0]) + Math.abs(v[1] - bg[1]) + Math.abs(v[2] - bg[2]); all.push([dd, v]); if (dd > max) max = dd; }
    const hex = v => '#' + v.map(n => Math.round(n).toString(16).padStart(2, '0')).join('');
    out.bg = hex(bg);
    if (max > 60) {
      // nét chữ mảnh bị khử răng cưa nên nhạt hơn màu thật: lấy các điểm đậm nhất
      const ink = all.filter(([dd]) => dd >= max * .9), avg = k => ink.reduce((a, [, v]) => a + v[k], 0) / ink.length;
      let col = [avg(0), avg(1), avg(2)];
      const chroma = Math.max(...col) - Math.min(...col);
      if (chroma < 28 && Math.max(...col) < 140) { const darkest = all.reduce((m, [dd, v]) => dd > m[0] ? [dd, v] : m, [0, col])[1]; col = darkest.map(v => v < 70 ? v * .4 : v); } // chữ đen / xám đậm
      out.ink = hex(col);
    }
    return out;
  };
  let lastFont = null;
  const showFontInfo = f => {
    lastFont = f;
    const el = $('[data-fontinfo]'); if (!el) return;
    el.hidden = !f; if (!f) return;
    el.className = 'font-info ' + (f.source === 'similar' ? 'approx' : 'exact');
    el.textContent = f.source === 'pdf' ? t('ed.font.pdf', { f: f.name }) : f.source === 'local' ? t('ed.font.local', { f: f.local || f.name })
      : t(f.embeddedMissing ? 'ed.font.missing' : 'ed.font.similar', { f: f.name, s: f.similar, m: (f.missing || '').slice(0, 12) });
    const lb = $('[data-localfonts]'); if (lb) lb.hidden = f.source !== 'similar' || localFontsAllowed();
  };
  async function editRun(pid, run) {
    if (inline) commitInline();
    await asyncWork;
    const p = byId.get(pid), font = await resolveFont(p, run.font, run.str);
    const { bg, ink } = sampleColors(pid, run);
    showFontInfo(font);
    begin();
    const pad = run.size * .08 * ratio.get(pid); // lề che thêm theo chiều ngang
    const cover = { type: 'rect', mode: 'white', fill: bg, cx: (run.x0 + run.x1) / 2, cy: (run.top + run.bottom) / 2, w: run.x1 - run.x0 + pad * 2, h: run.bottom - run.top, opacity: 1,
      edit: true, erase: !!getSetting('ed.erase', true) }; // erase: khi lưu, trang này thành ảnh -> chữ cũ bị xoá thật
    works.get(pid).push(cover); cur = null; redraw(pid);
    const paper = paperOf(pid), r = paper.getBoundingClientRect(), fs = run.size * r.height;
    const ta = document.createElement('textarea');
    ta.className = 'ed-inline fit' + (run.multi ? ' para' : ''); ta.rows = 1; ta.value = run.str; ta.spellcheck = false;
    const lhPx = (run.lead ? run.lead * r.height : fs * 1.25);
    Object.assign(ta.style, { left: `calc(${run.left * 100}% - 3px)`, top: (run.base * r.height - fs * 1.0) + 'px', fontSize: fs + 'px', lineHeight: lhPx + 'px',
      fontFamily: font.css, fontWeight: font.weight, fontStyle: font.style, color: ink });
    if (run.multi) ta.style.width = Math.max(80, run.paraW * r.width + 10) + 'px';
    paper.appendChild(ta);
    const grow = () => {
      if (run.multi) { ta.style.height = 'auto'; ta.style.height = Math.max(lhPx, ta.scrollHeight + 2) + 'px'; return; }
      ta.style.width = '0px'; ta.style.width = Math.max(40, ta.scrollWidth + 6) + 'px'; ta.rows = Math.max(1, ta.value.split('\n').length);
    };
    // gõ ký tự mà font gốc không có -> đổi sang font thay thế ngay (và nói rõ)
    let refontTimer;
    const refont = async () => {
      const f = await resolveFont(p, run.font, ta.value || run.str);
      if (inline?.ta !== ta) return;
      inline.edit.font = f; Object.assign(ta.style, { fontFamily: f.css, fontWeight: f.weight, fontStyle: f.style }); showFontInfo(f); grow();
    };
    ta.addEventListener('input', () => { grow(); clearTimeout(refontTimer); refontTimer = setTimeout(refont, 200); });
    ta.addEventListener('keydown', e => {
      if (run.multi) { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commitInline(); } }
      else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitInline(); }
    });
    ta.addEventListener('blur', () => setTimeout(() => { if (inline?.ta === ta) commitInline(); }));
    inline = { pid, ta, i: -1, edit: { run, cover, font, ink } };
    grow(); requestAnimationFrame(() => { ta.focus(); ta.select(); });
  }
  function commitEdit() {
    const { pid, ta, edit } = closeInline(), text = ta.value.replace(/\s+$/, ''), w = works.get(pid);
    if (text === edit.run.str) { const k = w.indexOf(edit.cover); if (k >= 0) w.splice(k, 1); redraw(pid); end(); return; } // không đổi gì
    if (!text) { cur = { pid, i: w.indexOf(edit.cover) }; redraw(pid); end(); return; } // xoá hết = chỉ còn ô che
    const { ink, run } = edit;
    change(async () => {
      const font = await resolveFont(byId.get(pid), run.font, text); // kiểm tra lại với chữ cuối cùng
      showFontInfo(font);
      const fitOpts = { family: font.css, weight: font.weight, style: font.style, color: ink, fontName: font.name, source: font.source };
      if (run.multi) { fitOpts.lineH = run.lead / run.size; fitOpts.maxW = (run.paraW / (run.size * ratio.get(pid))) * 1.02; }
      const id = await makeTextImage(text, fitOpts);
      const n = store.signatures.get(id);
      const eid = 'e' + Math.random().toString(36).slice(2, 9);
      edit.cover.eid = eid;
      // sửa 1 dòng: khi lưu thử thay thẳng ký tự trong file (đúng font / cỡ gốc); sửa cả đoạn thì che + vẽ đoạn chữ thật
      if (!run.multi && !text.includes('\n')) edit.cover.inplace = { old: run.str, text };
      w.push({ type: 'sig', sig: id, ...fitBox(pid, n, run.size, run.left, run.base), angle: 0, opacity: 1, blend: 'normal', eid });
      cur = { pid, i: w.length - 1 }; redraw(pid);
    });
  }
  // rê chuột: khung quanh đoạn chữ sẽ được sửa
  let hoverRaf = 0, hoverEl = null;
  const hideHover = () => { hoverEl?.remove(); hoverEl = null; };
  view.addEventListener('pointermove', e => {
    if (st.mode !== 'edit' || drag || inline || hoverRaf || e.pointerType === 'touch') return;
    hoverRaf = requestAnimationFrame(async () => {
      hoverRaf = 0;
      const paper = e.target.closest?.('.paper'); if (!paper || e.target.closest('.ov')) { hideHover(); return; }
      const asPara = !!$('[data-editpara]')?.checked || e.shiftKey;
      const r = paper.getBoundingClientRect(), run = await runAt(paper.dataset.pid, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, asPara);
      if (!run || st.mode !== 'edit' || inline) { hideHover(); return; }
      if (hoverEl?.parentElement !== paper) { hideHover(); hoverEl = document.createElement('div'); hoverEl.className = 'edit-hover'; paper.appendChild(hoverEl); }
      Object.assign(hoverEl.style, { left: run.x0 * 100 + '%', top: run.top * 100 + '%', width: (run.x1 - run.x0) * 100 + '%', height: (run.bottom - run.top) * 100 + '%' });
    });
  });
  view.addEventListener('pointerleave', hideHover);
  $('[data-editpara]').onchange = e => { setSetting('ed.para', e.target.checked); hideHover(); };
  // bật / tắt "xoá hẳn chữ cũ": áp dụng cho mọi chỗ đã sửa chữ trong lần mở này
  $('[data-erase]').onchange = e => {
    setSetting('ed.erase', e.target.checked);
    change(() => { for (const [pid, w] of works) { let hit = false; for (const o of w) if (o.edit) { o.erase = e.target.checked; hit = true; } if (hit) redraw(pid); } });
  };
  $('[data-localfonts]')?.addEventListener('click', async () => {
    if (!(await allowLocalFonts())) { toast(t('ed.localFontsNo')); return; }
    toast(t('ed.localFontsOk'));
    $('[data-localfonts]').hidden = true;
    if (inline?.edit) { // đang sửa: tìm lại font
      const f = await resolveFont(byId.get(inline.pid), inline.edit.run.font, inline.ta.value || inline.edit.run.str);
      inline.edit.font = f; Object.assign(inline.ta.style, { fontFamily: f.css, fontWeight: f.weight, fontStyle: f.style }); showFontInfo(f);
    } else if (lastFont) showFontInfo(lastFont);
  });

  // ---------- tô sáng bám theo dòng chữ ----------
  const lineCache = new Map(); // pid -> Promise<dòng chữ, toạ độ theo trang đang hiển thị, theo thứ tự đọc>
  const linesOf = pid => {
    if (!lineCache.has(pid)) {
      const p = byId.get(pid);
      lineCache.set(pid, pageLines(p).then(ls => ls.map(l => ({ ...l, d: toDesk(l, p.rot) })).sort((a, b) => a.d.y - b.d.y || a.d.x - b.d.x)).catch(() => []));
    }
    return lineCache.get(pid);
  };
  // vị trí (dòng, ký tự) gần điểm (x, y) nhất. Chỉ dùng cho trang không xoay thêm (vị trí ký tự theo trục ngang)
  const hitText = (lines, x, y, near = .03) => {
    let best = null, bd = Infinity;
    for (const [li, l] of lines.entries()) {
      const { d } = l, dy = y < d.y ? d.y - y : y > d.y + d.h ? y - d.y - d.h : 0, dx = x < d.x ? d.x - x : x > d.x + d.w ? x - d.x - d.w : 0;
      const dist = dy * 4 + dx; // ưu tiên đúng dòng
      if (dist < bd) { bd = dist; best = li; }
    }
    if (best == null || bd > near) return null;
    const l = lines[best];
    let ci = 0; while (ci < l.str.length && (xAt(l, ci) + xAt(l, ci + 1)) / 2 < x) ci++;
    return { li: best, ci };
  };
  const hlRects = (lines, a, b) => { // các ô tô sáng từ vị trí a tới b (theo thứ tự đọc), gộp theo dòng
    if (a.li > b.li || (a.li === b.li && a.ci > b.ci)) [a, b] = [b, a];
    const out = [];
    for (let li = a.li; li <= b.li; li++) {
      const l = lines[li], x0 = li === a.li ? xAt(l, a.ci) : l.x, x1 = li === b.li ? xAt(l, b.ci) : l.x + l.w;
      if (x1 - x0 < .002) continue;
      const pad = l.h * .12, prev = out[out.length - 1], r = { x0, x1, y0: l.y - pad, y1: l.y + l.h + pad };
      if (prev && Math.abs(prev.y0 - r.y0) < l.h * .5) { prev.x0 = Math.min(prev.x0, r.x0); prev.x1 = Math.max(prev.x1, r.x1); prev.y1 = Math.max(prev.y1, r.y1); }
      else out.push(r);
    }
    return out.map(r => ({ type: 'rect', mode: 'highlight', cx: (r.x0 + r.x1) / 2, cy: (r.y0 + r.y1) / 2, w: r.x1 - r.x0, h: r.y1 - r.y0 }));
  };
  let hl = null; // { pid, lines, a, b, prev: [phần tử xem trước] }
  const showHl = (pid, rects) => {
    hl.prev.forEach(el => el.remove());
    hl.prev = rects.map(o => { const el = document.createElement('div'); el.className = 'ov rect highlight hl-preview'; el.style.background = rstyle('highlight').css; place(el, o); paperOf(pid).appendChild(el); return el; });
  };

  // ---------- chọn công cụ ----------
  const showNeed = on => { $('[data-need]').hidden = !on; $('[data-add]').hidden = on; };
  const setMode = m => {
    if (inline) commitInline();
    st.mode = m; view.dataset.mode = m;
    $$('[data-m]').forEach(b => b.classList.toggle('on', b.dataset.m === m));
    $$('[data-panel]').forEach(x => { x.hidden = !(x.dataset.panel === m || (x.dataset.panel === 'rect' && RECT_MODES.has(m))); });
    if (RECT_MODES.has(m)) $('[data-recthint]').textContent = t(m === 'highlight' ? 'ed.rectHint.highlight2' : 'ed.rectHint.' + m);
    if (m === 'sig') showNeed(!store.activeSig);
    if (m === 'highlight' || m === 'edit') for (const pid of visible) linesOf(pid); // nạp sẵn dòng chữ
    if (m !== 'edit') hideHover();
  };
  $('.ed-modes').onclick = e => { const m = e.target.closest('[data-m]')?.dataset.m; if (m) setMode(m); };

  // ---------- thêm / sao chép / xếp lớp ----------
  const push = (pid, o) => { const w = works.get(pid); w.push(o); cur = { pid, i: w.length - 1 }; redraw(pid); };
  const addCurrentSig = () => {
    if (!store.activeSig) { showNeed(true); return; }
    const n = works.get(activeId).length;
    change(() => push(activeId, { type: 'sig', sig: store.activeSig, ...NEW_SIG, cy: NEW_SIG.cy - .06 * (n % 4) }));
    showNeed(false);
  };
  $('[data-add]').onclick = addCurrentSig;
  const mkFile = $('[data-mkfile]');
  $('[data-mk="photo"]').onclick = () => mkFile.click();
  $('[data-mk="draw"]').onclick = () => openSigPad(addCurrentSig);
  mkFile.onchange = async () => {
    const f = mkFile.files[0]; mkFile.value = ''; if (!f) return;
    await run(t('sign.busy'), async () => { await addSignatureFromFile(f); addCurrentSig(); });
  };
  const copyOf = (o, d = 0) => { const c = { ...o, cx: clamp(o.cx + d, 0, 1), cy: clamp(o.cy + d, 0, 1) }; delete c.deco; return c; };
  const duplicate = () => { const o = curO(); if (!o || o.mode === 'crop') return; const { pid } = cur; change(() => push(pid, copyOf(o, .02))); };
  const copySel = () => { const o = curO(); if (!o || o.mode === 'crop') return false; clipboard = { o: { ...o }, from: cur.pid }; toast(t('ed.copied')); return true; };
  const paste = () => {
    if (!clipboard) return;
    const pid = activeId, same = works.get(pid).some(o => Math.abs(o.cx - clipboard.o.cx) < 1e-6 && Math.abs(o.cy - clipboard.o.cy) < 1e-6);
    change(() => push(pid, copyOf(clipboard.o, same ? .02 : 0)));
  };
  const delCur = () => { if (!cur) return; const { pid, i } = cur; change(() => { works.get(pid).splice(i, 1); cur = null; redraw(pid); }); };
  const toFront = back => {
    if (!cur) return;
    const { pid, i } = cur, w = works.get(pid);
    change(() => { const [o] = w.splice(i, 1); if (back) w.unshift(o); else w.push(o); cur = { pid, i: back ? 0 : w.length - 1 }; redraw(pid); });
  };
  const toAllPages = () => { // chép lớp phủ đang chọn sang mọi trang khác, cùng vị trí
    const o = curO(); if (!o || o.mode === 'crop') return;
    const from = cur.pid;
    change(() => { for (const p of pages) if (p.id !== from) works.get(p.id).push(copyOf(o)); drawAll(); });
    toast(t('ed.toAllDone', { n: pages.length - 1 }));
  };
  $('[data-dup]').onclick = duplicate; $('[data-del]').onclick = delCur;

  // ---------- chữ: phông, màu ----------
  $('[data-font]').value = st.font;
  const restyleCur = () => { // đang chọn ô chữ: đổi phông / màu ngay
    const o = curO(), s = sigOf(o); if (!s || s.kind !== 'text' || s.text == null) return;
    const { pid } = cur;
    change(async () => {
      const id = await makeTextImage(s.text, { ...s.style, font: st.font, color: COLORS[st.textColor] }), n = store.signatures.get(id);
      o.w = o.w * n.aspect / s.aspect; o.sig = id; redraw(pid);
    });
  };
  $('[data-font]').onchange = e => { st.font = e.target.value; setSetting('ed.font', st.font); restyleCur(); };
  const pickChip = (attr, key, setting, after) => e => {
    const v = e.target.closest(`[data-${attr}]`)?.dataset[attr]; if (!v) return;
    st[key] = v; setSetting(setting, v);
    e.currentTarget.querySelectorAll('.swatch').forEach(b => b.classList.toggle('on', b.dataset[attr] === v));
    after?.();
  };
  $('[data-panel="text"] .swatches').onclick = pickChip('tc', 'textColor', 'ed.textColor', restyleCur);
  $('[data-panel="draw"] .swatches').onclick = pickChip('ic', 'inkColor', 'ed.inkColor');
  $('[data-panel="stamp"] .swatches').onclick = pickChip('sc', 'stampColor', 'ed.stampColor');
  $('[data-inkw]').value = st.inkW; $('[data-inkw]').oninput = e => { st.inkW = +e.target.value; setSetting('ed.inkW', st.inkW); };

  // ---------- con dấu ----------
  $('[data-stampdate]').checked = st.stampDate;
  $('[data-stampdate]').onchange = e => { st.stampDate = e.target.checked; setSetting('ed.stampDate', st.stampDate); };
  const addStamp = label => change(async () => {
    const text = st.stampDate ? `${label}\n${today()}` : label;
    const id = await makeTextImage(text, { stamp: true, kind: 'stamp', color: COLORS[st.stampColor] });
    push(activeId, { type: 'sig', sig: id, cx: .5, cy: .3, w: .32, angle: -8, opacity: .85 }); setMode('select');
  });
  $('.stamps').onclick = e => { const s = e.target.closest('[data-stamp]')?.dataset.stamp; if (s) addStamp(s); };
  $('[data-stampcustom]').onclick = () => { const v = $('[data-stamptext]').value.trim(); if (v) addStamp(v.toUpperCase()); };

  // ---------- đường gióng khi kéo ----------
  const guides = [];
  const clearGuides = () => { guides.forEach(g => g.remove()); guides.length = 0; };
  const snap = (pid, i, o, r, off) => {
    clearGuides(); if (off) return;
    const box = q => {
      if (q.type === 'note') return { x: [q.cx], y: [q.cy] };
      const h = q.type === 'rect' ? q.h : (q.w / (sigOf(q)?.aspect || 1)) / ratio.get(pid);
      return { x: [q.cx - q.w / 2, q.cx, q.cx + q.w / 2], y: [q.cy - h / 2, q.cy, q.cy + h / 2] };
    };
    const me = box(o), tx = [.5], ty = [.5];
    works.get(pid).forEach((q, j) => { if (j !== i && q.mode !== 'crop') { const b = box(q); tx.push(...b.x); ty.push(...b.y); } });
    const best = (mine, targets, tol) => { let b = null; for (const m of mine) for (const tg of targets) { const d = tg - m; if (Math.abs(d) <= tol && (!b || Math.abs(d) < Math.abs(b.d))) b = { d, at: tg }; } return b; };
    const bx = best(me.x, tx, SNAP_PX / r.width), by = best(me.y, ty, SNAP_PX / r.height), paper = paperOf(pid);
    if (bx) { o.cx += bx.d; const g = document.createElement('div'); g.className = 'guide v'; g.style.left = bx.at * 100 + '%'; paper.appendChild(g); guides.push(g); }
    if (by) { o.cy += by.d; const g = document.createElement('div'); g.className = 'guide h'; g.style.top = by.at * 100 + '%'; paper.appendChild(g); guides.push(g); }
  };

  // ---------- menu chuột phải ----------
  let menu = null;
  const closeMenu = () => { menu?.remove(); menu = null; };
  view.addEventListener('contextmenu', e => {
    const el = e.target.closest('.ov:not(.hl-preview)'), paper = e.target.closest('.paper');
    e.preventDefault(); closeMenu(); if (!el || !paper) return;
    select(paper.dataset.pid, +el.dataset.i);
    const crop = curO()?.mode === 'crop';
    const items = [
      ['dup', '⧉', 'Ctrl+D', duplicate], ['copy', '⎘', 'Ctrl+C', copySel], ['front', '⤒', '', () => toFront(false)], ['back', '⤓', '', () => toFront(true)],
      ['all', '⇶', '', toAllPages], ['del', '✕', 'Del', delCur],
    ].filter(([k]) => !crop || k === 'del');
    menu = document.createElement('div'); menu.className = 'ctx-menu'; menu.setAttribute('role', 'menu');
    menu.innerHTML = items.map(([k, i, key]) => `<button role="menuitem" data-ctx="${k}"><span>${i}</span>${esc(t('ed.ctx.' + k))}${key ? `<kbd>${key}</kbd>` : ''}</button>`).join('');
    sh.el.appendChild(menu);
    menu.style.left = Math.min(e.clientX, innerWidth - menu.offsetWidth - 8) + 'px'; menu.style.top = Math.min(e.clientY, innerHeight - menu.offsetHeight - 8) + 'px';
    menu.onclick = ev => { const k = ev.target.closest('[data-ctx]')?.dataset.ctx, it = items.find(x => x[0] === k); closeMenu(); it?.[3](); };
  });
  sh.el.addEventListener('pointerdown', e => { if (menu && !e.target.closest('.ctx-menu')) closeMenu(); }, true);

  // ---------- con trỏ trên trang ----------
  let drag = null, stroke = null, pan = null, lastDown = null;
  const rel = (paper, e) => { const r = paper.getBoundingClientRect(); return { r, x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };

  view.addEventListener('pointerdown', async e => {
    if (e.button > 0 || e.target.closest('.ed-inline')) return;
    const paper = e.target.closest('.paper'), m = st.mode;
    if (!paper) { if (inline) commitInline(); select(null); if (zoom > 1) pan = { x: e.clientX, y: e.clientY, sl: view.scrollLeft, st: view.scrollTop }; return; }
    const pid = paper.dataset.pid, el = e.target.closest('.ov:not(.hl-preview)');
    if (pid !== activeId) setActive(pid);
    if (inline) { const wasEdit = !!inline.edit; commitInline(); if ((m === 'text' || (m === 'edit' && wasEdit)) && !el) return; } // bấm ra ngoài ô đang gõ = xong
    e.preventDefault(); view.setPointerCapture(e.pointerId);
    if (m === 'draw') { // vẽ tay: nét vẽ trên lớp canvas phủ kín trang
      const r = paper.getBoundingClientRect(), k = devicePixelRatio || 1, ink = document.createElement('canvas');
      ink.className = 'ink-layer'; ink.width = Math.round(r.width * k); ink.height = Math.round(r.height * k); paper.appendChild(ink);
      const g = ink.getContext('2d'); g.strokeStyle = COLORS[st.inkColor]; g.lineCap = g.lineJoin = 'round'; g.lineWidth = st.inkW * ink.width / 600;
      const { x, y } = rel(paper, e); stroke = { pid, paper, ink, pts: [[x * ink.width, y * ink.height]], g };
      return;
    }
    if (el) { // chọn / kéo / đổi cỡ lớp phủ có sẵn
      const i = +el.dataset.i, now = performance.now(), o0 = works.get(pid)[i], s = sigOf(o0);
      // nháy đúp vào ô chữ / ghi chú: sửa ngay
      if (lastDown?.pid === pid && lastDown.i === i && now - lastDown.t < 450) {
        if (s?.kind === 'text' && s.text != null) { lastDown = null; select(pid, i); openInline(pid, 0, 0, i); return; }
        if (o0.type === 'note') { lastDown = null; select(pid, i); $('[data-notetext]')?.focus(); return; }
      }
      lastDown = { pid, i, t: now };
      begin(); select(pid, i);
      const o = works.get(pid)[i], { r } = rel(paper, e), cxp = r.left + o.cx * r.width, cyp = r.top + o.cy * r.height;
      drag = { pid, i, paper, mode: e.target.classList.contains('hdl') ? 'size' : 'move', x: e.clientX, y: e.clientY, o: { ...o }, r, d0: Math.hypot(e.clientX - cxp, e.clientY - cyp) || 1, cxp, cyp };
      return;
    }
    const { x, y, r } = rel(paper, e);
    if (m === 'highlight' && byId.get(pid).rot % 360 === 0) { // bắt đầu trên chữ -> tô bám theo chữ
      hl = { pid, lines: [], a: null, prev: [], wait: true };
      const lines = await linesOf(pid), a = lines.length && hitText(lines, x, y);
      if (hl?.wait) {
        if (a) { Object.assign(hl, { lines, a, wait: false }); showHl(pid, hlRects(lines, a, a)); return; }
        hl = null;
      } else return;
    }
    if (RECT_MODES.has(m)) { // tạo ô mới bằng cách kéo
      begin();
      const w = works.get(pid);
      if (m === 'crop') { const j = w.findIndex(o => o.mode === 'crop'); if (j >= 0) w.splice(j, 1); } // chỉ 1 khung cắt mỗi trang
      w.push({ type: 'rect', mode: m, cx: x, cy: y, w: 0, h: 0 }); cur = { pid, i: w.length - 1 };
      drag = { pid, i: cur.i, paper, mode: 'new', x0: x, y0: y, r }; redraw(pid); return;
    }
    if (m === 'text') { select(null); openInline(pid, x, y); return; }
    if (m === 'note') {
      change(() => push(pid, { type: 'note', cx: clamp(x, 0, .97), cy: clamp(y, 0, .97), text: '', color: NOTE_COLOR }));
      requestAnimationFrame(() => $('[data-notetext]')?.focus());
      return;
    }
    if (m === 'edit') {
      select(null); hideHover();
      const asPara = !!$('[data-editpara]')?.checked || e.shiftKey;
      const run = await runAt(pid, x, y, asPara);
      if (run) editRun(pid, run);
      else toast(t(byId.get(pid).rot % 360 ? 'ed.editRot' : (await linesOf(pid)).some(l => l.font) ? 'ed.editNone' : 'ed.editNoText'), 4000);
      return;
    }
    select(null);
    if (zoom > 1) pan = { x: e.clientX, y: e.clientY, sl: view.scrollLeft, st: view.scrollTop }; // kéo nền để di chuyển
  });

  view.addEventListener('pointermove', e => {
    if (pan) { view.scrollLeft = pan.sl - (e.clientX - pan.x); view.scrollTop = pan.st - (e.clientY - pan.y); return; }
    if (stroke) {
      const { x, y } = rel(stroke.paper, e), pt = [x * stroke.ink.width, y * stroke.ink.height], last = stroke.pts[stroke.pts.length - 1];
      stroke.g.beginPath(); stroke.g.moveTo(...last); stroke.g.lineTo(...pt); stroke.g.stroke(); stroke.pts.push(pt);
      return;
    }
    if (hl) {
      if (hl.wait) return;
      const { x, y } = rel(paperOf(hl.pid), e), b = hitText(hl.lines, clamp(x, 0, 1), clamp(y, 0, 1), 1);
      if (b) { hl.b = b; showHl(hl.pid, hlRects(hl.lines, hl.a, b)); }
      return;
    }
    if (!drag) return;
    const o = works.get(drag.pid)[drag.i], { r } = drag;
    drag.moved = true;
    if (drag.mode === 'new') {
      const { x, y } = rel(drag.paper, e);
      o.cx = (drag.x0 + x) / 2; o.cy = (drag.y0 + y) / 2; o.w = Math.abs(x - drag.x0); o.h = Math.abs(y - drag.y0);
    } else if (drag.mode === 'move') {
      o.cx = clamp(drag.o.cx + (e.clientX - drag.x) / r.width, 0, 1);
      o.cy = clamp(drag.o.cy + (e.clientY - drag.y) / r.height, 0, 1);
      if (o.mode !== 'crop') snap(drag.pid, drag.i, o, r, e.altKey); // giữ Alt: không hít
    } else if (o.type === 'rect') { // ô chữ nhật: đổi rộng và cao riêng
      o.w = clamp(Math.abs(e.clientX - drag.cxp) * 2 / r.width, .01, 1);
      o.h = clamp(Math.abs(e.clientY - drag.cyp) * 2 / r.height, .005, 1);
    } else o.w = clamp(drag.o.w * Math.hypot(e.clientX - drag.cxp, e.clientY - drag.cyp) / drag.d0, .02, .95);
    place(drag.paper.querySelector(`.ov[data-i="${drag.i}"]`), o);
  });

  const up = () => {
    if (pan) { pan = null; return; }
    if (stroke) { finishStroke(); return; }
    if (hl) {
      const { pid, lines, a, b, prev, wait } = hl; hl = null; prev.forEach(el => el.remove());
      if (wait || !a) return;
      const rects = hlRects(lines, a, b || a);
      if (rects.length) change(() => { const w = works.get(pid); w.push(...rects); cur = { pid, i: w.length - 1 }; redraw(pid); });
      return;
    }
    clearGuides();
    if (drag?.mode === 'new') {
      const w = works.get(drag.pid), o = w[drag.i];
      if (o.w < .008 || o.h < .004) { w.splice(drag.i, 1); cur = null; } // chỉ là một cú chạm
    }
    const was = drag; drag = null;
    if (was) { // chỉ bấm (không kéo): không dựng lại phần tử, để nháy đúp vẫn nhận được
      if (was.moved || was.mode === 'new') { if (was.mode !== 'new') spreadDeco(was.pid, was.i); redraw(was.pid); }
      end();
    }
  };
  view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);

  function finishStroke() {
    const { pid, ink, pts, g } = stroke, lw = g.lineWidth; stroke = null;
    ink.remove();
    if (pts.length < 2) return;
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), pad = lw * 2;
    const x0 = Math.max(0, Math.min(...xs) - pad), y0 = Math.max(0, Math.min(...ys) - pad);
    const x1 = Math.min(ink.width, Math.max(...xs) + pad), y1 = Math.min(ink.height, Math.max(...ys) + pad);
    const c = document.createElement('canvas'); c.width = Math.max(2, Math.round(x1 - x0)); c.height = Math.max(2, Math.round(y1 - y0));
    c.getContext('2d').drawImage(ink, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
    const id = registerInkImage(c);
    change(() => { works.get(pid).push({ type: 'sig', sig: id, cx: (x0 + x1) / 2 / ink.width, cy: (y0 + y1) / 2 / ink.height, w: (x1 - x0) / ink.width, angle: 0, opacity: 1 }); cur = null; redraw(pid); });
  }

  // Watermark / số trang được dời hoặc đổi cỡ trên một trang -> cùng vị trí trên mọi trang có nó
  // (watermark: vị trí, cỡ, góc, độ đậm; số trang: chỉ vị trí — mỗi trang một con số nên bề rộng khác nhau)
  function spreadDeco(pid, i) {
    const o = works.get(pid)[i]; if (!o?.deco || !$('[data-decoall]')?.checked) return;
    const keys = o.deco === 'wm' ? ['cx', 'cy', 'w', 'angle', 'opacity'] : ['cx', 'cy'];
    let n = 0;
    for (const p of pages) {
      if (p.id === pid) continue;
      const d = works.get(p.id).find(q => q.deco === o.deco); if (!d) continue;
      for (const k of keys) d[k] = o[k];
      drawPage(p.id); n++;
    }
    if (n) toast(t(o.deco === 'wm' ? 'ed.decoSpreadWm' : 'ed.decoSpreadNum', { n: n + 1 }), 3000);
  }

  // ---------- điều chỉnh lớp phủ đang chọn ----------
  $('[data-ctl]').addEventListener('input', e => {
    const o = curO(); if (!o) return;
    if (e.target.matches('[data-notetext]')) {
      begin(); o.text = e.target.value;
      const el = paperOf(cur.pid)?.querySelector(`.ov[data-i="${cur.i}"]`); if (el) el.title = o.text;
      return;
    }
    const k = e.target.dataset.k; if (!k) return;
    begin(); const v = +e.target.value;
    if (k === 'angle') o.angle = v; else if (k === 'opacity') o.opacity = v / 100; else o.w = v / 100;
    place(paperOf(cur.pid).querySelector(`.ov[data-i="${cur.i}"]`), o);
    $(`[data-o="${k}"]`).textContent = k === 'angle' ? v + '°' : v + '%';
  });
  $('[data-ctl]').addEventListener('change', e => {
    if (e.target.matches('[data-notetext]')) { end(); return; }
    if (e.target.dataset.k && cur) { spreadDeco(cur.pid, cur.i); end(); }
  });
  $('[data-undo]').onclick = undo; $('[data-redo]').onclick = redo;

  // ---------- bàn phím (nghe ở window, pha bắt: chạy trước phím Esc đóng hộp thoại) ----------
  const changed = () => pages.some(p => JSON.stringify(works.get(p.id)) !== init.get(p.id));
  const onKey = e => {
    if (!sh.el.isConnected) { removeEventListener('keydown', onKey, true); return; }
    const backs = document.querySelectorAll('.sheet-back');
    if (backs[backs.length - 1] !== sh.el) return;              // một hộp thoại khác đang ở trên
    const typing = isTyping(e.target), mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (e.key === 'Escape') {
      if (typing && !inline) return;
      if (menu) closeMenu(); else if (inline) cancelInline(); else if (cur) select(null); else if (st.mode !== 'select') setMode('select');
      else if (changed()) toast(t('ed.escHint'), 4000);
      else return; // không có gì để huỷ: để Esc đóng trình sửa
      e.preventDefault(); e.stopPropagation(); return;
    }
    if (typing) return; // đang gõ chữ: để ô chữ tự xử lý (kể cả Ctrl+Z)
    if (mod && ['=', '+', '-', '0'].includes(e.key)) { e.preventDefault(); if (e.key === '0') setZoom(1); else step(e.key === '-' ? -1 : 1); return; }
    if (e.key === 'PageDown' || e.key === 'PageUp') { e.preventDefault(); gotoPage(e.key === 'PageDown' ? 1 : -1); return; }
    if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
    if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return; }
    if (mod && k === 'c') { if (copySel()) e.preventDefault(); return; }
    if (mod && k === 'x') { if (copySel()) { e.preventDefault(); delCur(); } return; }
    if (mod && k === 'v') { if (clipboard) { e.preventDefault(); paste(); } return; }
    if (mod && k === 'd') { e.preventDefault(); duplicate(); return; }
    if (!mod && !e.altKey && KEY2MODE[k] && !e.repeat) { e.preventDefault(); setMode(KEY2MODE[k]); return; }
    const o = curO(); if (!o) return;
    const d = e.shiftKey ? .02 : .004;
    const mv = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key];
    if (mv) { e.preventDefault(); begin(); o.cx = clamp(o.cx + mv[0], 0, 1); o.cy = clamp(o.cy + mv[1], 0, 1); redraw(cur.pid); clearTimeout(keyTimer); keyTimer = setTimeout(() => { if (cur) spreadDeco(cur.pid, cur.i); end(); }, 500); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); delCur(); }
    else if (e.key === 'Enter') {
      const s = sigOf(o);
      if (s?.kind === 'text' && s.text != null) { e.preventDefault(); openInline(cur.pid, 0, 0, cur.i); }
      else if (o.type === 'note') { e.preventDefault(); $('[data-notetext]')?.focus(); }
    }
  };
  addEventListener('keydown', onKey, true);
  sh.el.tabIndex = -1; sh.el.focus();

  // ---------- xong ----------
  const ovOnly = pid => works.get(pid).filter(o => o.mode !== 'crop').map(o => ({ ...o }));
  const cleanup = () => { io.disconnect(); ro.disconnect(); removeEventListener('keydown', onKey, true); closeMenu(); };
  const finish = async save => {
    if (inline) commitInline();
    await asyncWork; // ảnh chữ vừa gõ có thể đang tạo
    end();
    const all = $('[data-all]')?.checked ? others : [];
    const touched = pages.filter(p => JSON.stringify(works.get(p.id)) !== init.get(p.id)).map(p => p.id);
    const isSig = o => { const s = sigOf(o); return s && (s.kind === undefined || s.kind === 'sig'); };
    if (touched.length || all.length) commit(s => {
      for (const q of s.pages) {
        const src = all.includes(q.id) ? pageId : touched.includes(q.id) ? q.id : null; if (!src) continue;
        q.ov = ovOnly(src);
        if (src !== q.id) continue;
        const c = works.get(q.id).find(o => o.mode === 'crop'); // khung cắt (theo trang đang hiển thị) -> p.crop (theo trang chưa xoay)
        if (c && c.w > .02 && c.h > .02) q.crop = unrotRect({ cx: c.cx, cy: c.cy, w: c.w, h: c.h }, q.rot); else delete q.crop;
      }
    });
    cleanup(); sh.close();
    const done = [...new Set([...touched, ...all])];
    if (save) await saveAllPdf();
    else if (touched.some(pid => works.get(pid).some(o => o.type === 'rect' && o.mode === 'redact'))) toast(t('ed.redactNote'), 7000);
    else if (done.length) {
      const signed = done.filter(pid => works.get(all.includes(pid) ? pageId : pid).some(isSig)).length;
      toast(signed ? t('ed.signed', { n: signed }) : t('ed.savedN', { n: done.length }), 6000);
    }
  };
  $('[data-ok]').onclick = () => finish(false);
  $('[data-oksave]').onclick = () => finish(true);
  $('[data-close]').addEventListener('click', cleanup);

  const ro = new ResizeObserver(() => layout()); ro.observe(view);
  setMode(mode); layout(); drawAll(); refreshHist(); setActive(pageId);
  if (pageId !== pages[0].id) paperOf(pageId).scrollIntoView({ block: 'start' });
}
