// Trình chỉnh sửa trang: chữ ký, ô chữ, tô sáng, vẽ tay, che trắng, che đen, con dấu.
// Mọi thứ là "lớp phủ" (core/overlays.js): kéo để di chuyển, kéo chấm đỏ để đổi cỡ.
// Trong trình sửa có hoàn tác / làm lại riêng (Ctrl+Z, Ctrl+Y); bấm "Xong" = 1 bước hoàn tác trên bàn làm việc.
import { store, commit, getSetting, setSetting } from '../core/store.js';
import { pageToCanvas } from '../core/output.js';
import { RECT_STYLE } from '../core/overlays.js';
import { rotRect, unrotRect } from '../core/crop.js';
import { makeTextImage, registerInkImage } from '../core/textimg.js';
import { addSignatureFromFile } from '../core/signature.js';
import { t, getLang } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { openSheet } from './sheet.js';
import { toast, run } from './feedback.js';
import { openSigPad } from './sig-pad.js';
import { saveAllPdf } from './save-all.js';

const NEW_SIG = { cx: .72, cy: .84, w: .26, angle: -3, opacity: .95 };
const MODES = [
  ['select', '↖'], ['sig', '✍'], ['text', 'T'], ['highlight', '▬'], ['draw', '✎'], ['white', '◻'], ['redact', '■'], ['stamp', '◉'], ['crop', '⛶'],
];
const RECT_MODES = new Set(['highlight', 'white', 'redact', 'crop']);
// 'crop' = khung cắt lề: nằm chung trong `work` (để có hoàn tác, kéo, đổi cỡ) nhưng khi lưu thì tách ra p.crop
const CROP_STYLE = { css: 'transparent', opacity: 1 };
const rstyle = m => m === 'crop' ? CROP_STYLE : RECT_STYLE[m];
const COLORS = { black: '#18181c', blue: '#1c3f94', red: '#c8322b', green: '#1f7a4d' };
const STAMPS = {
  en: ['PAID', 'APPROVED', 'RECEIVED', 'COPY', 'CONFIDENTIAL', 'DRAFT'],
  fr: ['PAYÉ', 'APPROUVÉ', 'REÇU', 'COPIE CONFORME', 'CONFIDENTIEL', 'BROUILLON'],
  vi: ['ĐÃ THANH TOÁN', 'ĐÃ DUYỆT', 'ĐÃ NHẬN', 'BẢN SAO', 'MẬT', 'BẢN NHÁP'],
};
const today = () => new Date().toLocaleDateString(getLang() === 'en' ? 'en-GB' : getLang() === 'fr' ? 'fr-FR' : 'vi-VN');
const colorChips = (attr, cur) => Object.entries(COLORS).map(([k, v]) => `<button class="swatch${k === cur ? ' on' : ''}" data-${attr}="${k}" style="--c:${v}" aria-label="${k}"></button>`).join('');

/** Giữ tên cũ cho phần ký tên */
export const openSigEditor = (pageId, opts = {}) => openPageEditor(pageId, { ...opts, mode: 'sig' });

/**
 * @param opts.mode     công cụ mở sẵn
 * @param opts.add      (chế độ ký) thêm ngay chữ ký đang chọn
 * @param opts.alsoIds  các trang khác có thể áp dụng cùng bố trí
 */
export async function openPageEditor(pageId, { mode = 'select', add = false, alsoIds = [] } = {}) {
  const p = store.pages.find(x => x.id === pageId); if (!p) return;
  const work = (p.ov || []).map(o => ({ ...o }));
  if (p.crop) work.push({ type: 'rect', mode: 'crop', ...rotRect(p.crop, p.rot) });
  let cur = -1;
  if (mode === 'sig' && add && store.activeSig) { work.push({ type: 'sig', sig: store.activeSig, ...NEW_SIG }); cur = work.length - 1; }
  const others = alsoIds.filter(id => id !== pageId);
  const pos = store.pages.indexOf(p), total = store.pages.length, ov0 = JSON.stringify(work);
  const base = await pageToCanvas(p, 120, { overlays: false, crop: false });
  const ratio = base.height / base.width; // cao / rộng
  const st = { mode, textColor: getSetting('ed.textColor', 'black'), font: getSetting('ed.font', 'sans'), inkColor: getSetting('ed.inkColor', 'blue'), inkW: +getSetting('ed.inkW', 3), stampColor: getSetting('ed.stampColor', 'red'), stampDate: getSetting('ed.stampDate', true) };

  const sh = openSheet({ title: t('ed.title2', { n: store.pages.indexOf(p) + 1 }), wide: true, html: `
    <div class="sig-layout">
      <div class="stage-wrap">
        <div class="stage"><div class="paper" data-mode="${mode}"><canvas class="ink-layer" hidden></canvas></div></div>
        <div class="zoom-ctl" role="group" aria-label="Zoom"><button data-zout title="${esc(t('ed.zoomOut'))} (Ctrl −)">−</button><button data-zlvl title="${esc(t('ed.zoomFit'))} (Ctrl 0)">100%</button><button data-zin title="${esc(t('ed.zoomIn'))} (Ctrl +)">+</button></div>
      </div>
      <div class="sig-side">
        <div class="ed-modes" role="toolbar">${MODES.map(([m, i]) => `<button data-m="${m}" title="${esc(t('ed.m.' + m))}"><span aria-hidden="true">${i}</span><small>${t('ed.m.' + m)}</small></button>`).join('')}</div>
        <div data-panel="sig">
          <div class="need-sig" data-need hidden>
            <p>${t('ed.noSig')}</p>
            <div class="row"><button class="primary" data-mk="photo">📷 ${t('sign.photo')}</button><button class="primary" data-mk="draw">✎ ${t('sign.draw')}</button></div>
            <input type="file" accept="image/*" hidden data-mkfile>
          </div>
          <button data-add>＋ ${t('ed.add')}</button>
        </div>
        <div data-panel="text">
          <textarea data-newtext rows="2" placeholder="${esc(t('ed.textPh'))}"></textarea>
          <div class="row"><select data-font><option value="sans">${t('ed.f.sans')}</option><option value="serif">${t('ed.f.serif')}</option><option value="hand">${t('ed.f.hand')}</option></select></div>
          <div class="swatches">${colorChips('tc', st.textColor)}</div>
          <p class="hint">${t('ed.textHint')}</p>
        </div>
        <div data-panel="draw">
          <div class="swatches">${colorChips('ic', st.inkColor)}</div>
          <label class="f">${t('ed.inkW')}<input type="range" min="1" max="10" data-inkw></label>
          <p class="hint">${t('ed.drawHint')}</p>
        </div>
        <div data-panel="rect"><p class="hint" data-recthint></p></div>
        <div data-panel="stamp">
          <div class="stamps">${(STAMPS[getLang()] || STAMPS.en).map(s => `<button data-stamp="${esc(s)}">${esc(s)}</button>`).join('')}</div>
          <div class="row"><input type="text" data-stamptext placeholder="${esc(t('ed.stampPh'))}"><button data-stampcustom>＋</button></div>
          <label class="chk"><input type="checkbox" data-stampdate> ${t('ed.stampDate')}</label>
          <div class="swatches">${colorChips('sc', st.stampColor)}</div>
        </div>
        <div class="sig-ctl" data-ctl hidden>
          <textarea data-edittext rows="2" hidden></textarea>
          <label class="f" data-only="img">${t('ed.angle')} <output data-o="angle"></output><input type="range" min="-30" max="30" step="1" data-k="angle"></label>
          <label class="f">${t('ed.opacity')} <output data-o="opacity"></output><input type="range" min="10" max="100" step="1" data-k="opacity"></label>
          <label class="f" data-only="img">${t('ed.size')} <output data-o="w"></output><input type="range" min="2" max="90" step="1" data-k="w"></label>
          <label class="chk" data-decoall-row hidden><input type="checkbox" data-decoall checked> <span data-decoall-txt></span></label>
          <button data-del>✕ ${t('ed.delItem')}</button>
        </div>
        ${others.length ? `<label class="chk"><input type="checkbox" data-all checked> ${t('ed.all', { n: others.length })}</label>` : ''}
        <span class="grow"></span>
        ${total > 1 ? `<div class="row ed-nav"><button data-pgprev title="${esc(t('ed.prev'))} (PageUp)"${pos ? '' : ' disabled'}>‹</button><span>${pos + 1} / ${total}</span><button data-pgnext title="${esc(t('ed.next'))} (PageDown)"${pos < total - 1 ? '' : ' disabled'}>›</button></div>` : ''}
        <div class="row ed-hist"><button data-undo title="${esc(t('act.undo'))} (Ctrl+Z)">↶ ${t('act.undo')}</button><button data-redo title="${esc(t('act.redo'))} (Ctrl+Y)">↷ ${t('act.redo')}</button></div>
        <div class="row ed-actions"><button data-close>${t('ed.cancel')}</button><button data-ok>${t('ed.ok')}</button><button class="primary" data-oksave>⤓ ${t('ed.okSave')}</button></div>
      </div>
    </div>` });
  const $ = q => sh.$(q), $$ = q => sh.$$(q);
  const paper = $('.paper'), stage = $('.stage'), ink = $('.ink-layer');
  base.className = 'base'; paper.prepend(base);
  // ---------- thu phóng ----------
  // zoom = 1: vừa khung; lớn hơn thì cuộn / kéo nền để di chuyển. Ảnh trang được vẽ lại nét hơn khi phóng to.
  const ZOOMS = [1, 1.25, 1.5, 2, 2.5, 3, 4];
  let zoom = 1, baseDpi = 120, hiresTimer;
  const fit = () => {
    const r = stage.getBoundingClientRect();
    const w = Math.min(r.width, r.height / ratio) * zoom;
    paper.style.width = w + 'px'; paper.style.height = w * ratio + 'px';
    stage.classList.toggle('zoomed', zoom > 1);
    sh.$('[data-zlvl]').textContent = Math.round(zoom * 100) + '%';
    sh.$('[data-zout]').disabled = zoom <= 1; sh.$('[data-zin]').disabled = zoom >= ZOOMS[ZOOMS.length - 1];
    clearTimeout(hiresTimer); hiresTimer = setTimeout(() => sharpen(w), 250);
  };
  async function sharpen(w) { // vẽ lại trang ở độ phân giải đủ cho cỡ đang hiển thị
    const need = Math.min(300, Math.ceil(w * (devicePixelRatio || 1) / (base.width / baseDpi) / 10) * 10);
    if (need <= baseDpi * 1.1) return;
    const c = await pageToCanvas(p, need, { overlays: false, crop: false });
    if (!sh.el.isConnected) return;
    baseDpi = need; base.width = c.width; base.height = c.height; base.getContext('2d').drawImage(c, 0, 0);
  }
  /** Đổi mức zoom, giữ nguyên điểm (cx, cy) của khung nhìn (mặc định: giữa) */
  const setZoom = (z, cx, cy) => {
    z = Math.max(1, Math.min(ZOOMS[ZOOMS.length - 1], z)); if (z === zoom) return;
    const r = stage.getBoundingClientRect(), px = cx ?? r.width / 2, py = cy ?? r.height / 2;
    const pr = paper.getBoundingClientRect();
    const fx = (r.left + px - pr.left) / pr.width, fy = (r.top + py - pr.top) / pr.height; // điểm đang nhìn, theo tỉ lệ trang
    zoom = z; fit();
    const nr = paper.getBoundingClientRect();
    stage.scrollLeft += nr.left + fx * nr.width - (r.left + px);
    stage.scrollTop += nr.top + fy * nr.height - (r.top + py);
  };
  const step = d => setZoom(d > 0 ? ZOOMS.find(z => z > zoom + 1e-6) ?? zoom : [...ZOOMS].reverse().find(z => z < zoom - 1e-6) ?? 1);
  stage.addEventListener('wheel', e => { // Ctrl + lăn chuột, hoặc chụm 2 ngón trên touchpad
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    setZoom(zoom * Math.exp(-e.deltaY / 300), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  sh.$('[data-zin]').onclick = () => step(1);
  sh.$('[data-zout]').onclick = () => step(-1);
  sh.$('[data-zlvl]').onclick = () => setZoom(1);
  const ro = new ResizeObserver(fit); ro.observe(stage);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const sigOf = o => o.type === 'sig' ? store.signatures.get(o.sig) : null;

  // ---------- hoàn tác / làm lại trong trình sửa ----------
  // Mỗi bước lưu ảnh chụp JSON của `work`. Thao tác kéo/trượt: begin() lúc bắt đầu, end() lúc thả.
  const past = [], future = [];
  let pending = null, keyTimer;
  const state = () => ({ w: JSON.stringify(work), cur });
  const refreshHist = () => { $('[data-undo]').disabled = !past.length; $('[data-redo]').disabled = !future.length; };
  const begin = () => { pending ??= state(); };
  const end = () => {
    if (pending && pending.w !== JSON.stringify(work)) { past.push(pending); if (past.length > 200) past.shift(); future.length = 0; }
    pending = null; refreshHist();
  };
  const change = fn => { begin(); const r = fn(); if (r?.then) return r.finally(end); end(); return r; };
  const restore = sv => { work.splice(0, work.length, ...JSON.parse(sv.w)); cur = sv.cur < work.length ? sv.cur : -1; draw(); refreshHist(); };
  const undo = () => { if (stroke || drag) return; end(); if (!past.length) return; future.push(state()); restore(past.pop()); };
  const redo = () => { if (stroke || drag) return; end(); if (!future.length) return; past.push(state()); restore(future.pop()); };

  // ---------- vẽ các lớp phủ ----------
  const place = (el, o) => {
    el.style.left = o.cx * 100 + '%'; el.style.top = o.cy * 100 + '%'; el.style.width = o.w * 100 + '%';
    if (o.type === 'rect') el.style.height = o.h * 100 + '%';
    el.style.transform = `translate(-50%,-50%) rotate(${o.angle || 0}deg)`;
    el.style.opacity = o.opacity ?? (o.type === 'rect' ? rstyle(o.mode).opacity : .95);
  };
  const draw = () => {
    paper.querySelectorAll('.ov').forEach(n => n.remove());
    work.forEach((o, i) => {
      const el = document.createElement('div');
      el.className = 'ov' + (i === cur ? ' on' : '') + (o.type === 'rect' ? ' rect ' + o.mode : ''); el.dataset.i = i;
      if (o.type === 'rect') el.style.background = rstyle(o.mode).css;
      else { const s = sigOf(o); if (!s) return; el.innerHTML = `<img src="${s.url}" alt="" draggable="false">`; }
      el.insertAdjacentHTML('beforeend', `<span class="hdl" title="${esc(t('ed.resize'))}"></span>`);
      place(el, o); paper.appendChild(el);
    });
    const o = work[cur];
    $('[data-ctl]').hidden = !o || o.mode === 'crop'; // khung cắt: không xoay / làm mờ
    if (o) {
      const img = o.type !== 'rect', s = sigOf(o);
      $$('[data-only="img"]').forEach(x => { x.hidden = !img; });
      const editable = s && (s.kind === 'text' || s.kind === 'stamp') && s.text != null;
      $('[data-decoall-row]').hidden = !o.deco || store.pages.length < 2;
      if (o.deco) $('[data-decoall-txt]').textContent = t(o.deco === 'wm' ? 'ed.decoAllWm' : 'ed.decoAllNum');
      $('[data-edittext]').hidden = !editable;
      if (editable && document.activeElement !== $('[data-edittext]')) $('[data-edittext]').value = s.text;
      const v = { angle: o.angle || 0, opacity: Math.round((o.opacity ?? (img ? .95 : RECT_STYLE[o.mode].opacity)) * 100), w: Math.round(o.w * 100) };
      for (const k in v) { $(`[data-k="${k}"]`).value = v[k]; $(`[data-o="${k}"]`).textContent = k === 'angle' ? v[k] + '°' : v[k] + '%'; }
    }
  };

  // ---------- chọn công cụ ----------
  const setMode = m => {
    st.mode = m; paper.dataset.mode = m;
    $$('[data-m]').forEach(b => b.classList.toggle('on', b.dataset.m === m));
    $$('[data-panel]').forEach(x => { x.hidden = !(x.dataset.panel === m || (x.dataset.panel === 'rect' && RECT_MODES.has(m))); });
    if (RECT_MODES.has(m)) $('[data-recthint]').textContent = t('ed.rectHint.' + m);
    if (m === 'sig') showNeed(!store.activeSig);
  };
  $('.ed-modes').onclick = e => { const m = e.target.closest('[data-m]')?.dataset.m; if (m) setMode(m); };

  // ---------- chữ ký ----------
  const addCurrent = () => {
    if (!store.activeSig) { showNeed(true); return; }
    change(() => work.push({ type: 'sig', sig: store.activeSig, ...NEW_SIG, cy: NEW_SIG.cy - .06 * (work.length % 4) }));
    cur = work.length - 1; showNeed(false); draw();
  };
  const showNeed = on => { $('[data-need]').hidden = !on; $('[data-add]').hidden = on; };
  $('[data-add]').onclick = addCurrent;
  const mkFile = $('[data-mkfile]');
  $('[data-mk="photo"]').onclick = () => mkFile.click();
  $('[data-mk="draw"]').onclick = () => openSigPad(addCurrent);
  mkFile.onchange = async () => {
    const f = mkFile.files[0]; mkFile.value = ''; if (!f) return;
    await run(t('sign.busy'), async () => { await addSignatureFromFile(f); addCurrent(); });
  };

  // ---------- chữ ----------
  $('[data-font]').value = st.font;
  $('[data-font]').onchange = e => { st.font = e.target.value; setSetting('ed.font', st.font); };
  const pickChip = (attr, key, setting) => e => {
    const v = e.target.closest(`[data-${attr}]`)?.dataset[attr]; if (!v) return;
    st[key] = v; setSetting(setting, v);
    e.currentTarget.querySelectorAll('.swatch').forEach(b => b.classList.toggle('on', b.dataset[attr] === v));
  };
  $('[data-panel="text"] .swatches').onclick = pickChip('tc', 'textColor', 'ed.textColor');
  $('[data-panel="draw"] .swatches').onclick = pickChip('ic', 'inkColor', 'ed.inkColor');
  $('[data-panel="stamp"] .swatches').onclick = pickChip('sc', 'stampColor', 'ed.stampColor');
  $('[data-inkw]').value = st.inkW; $('[data-inkw]').oninput = e => { st.inkW = +e.target.value; setSetting('ed.inkW', st.inkW); };

  const TEXT_H = .026; // chiều cao 1 dòng chữ so với trang
  const addText = (cx, cy) => change(() => addTextRaw(cx, cy));
  async function addTextRaw(cx, cy) {
    const text = $('[data-newtext]').value.trim() || t('ed.textDefault');
    const id = await makeTextImage(text, { font: st.font, color: COLORS[st.textColor] });
    const s = store.signatures.get(id), lines = text.split('\n').length;
    const w = Math.min(.9, TEXT_H * lines * ratio * s.aspect); // cao = TEXT_H × số dòng
    work.push({ type: 'sig', sig: id, cx: clamp(cx + w / 2, w / 2, 1 - w / 2), cy, w, angle: 0, opacity: 1 });
    cur = work.length - 1; draw(); setMode('select');
  }
  // sửa chữ của lớp phủ đang chọn: tạo ảnh mới, giữ nguyên chiều cao chữ
  let editTimer;
  $('[data-edittext]').addEventListener('input', e => {
    clearTimeout(editTimer);
    begin();
    editTimer = setTimeout(async () => {
      const o = work[cur], s = sigOf(o), text = e.target.value.trim(); if (!s || !text) { end(); return; }
      const id = await makeTextImage(text, s.style || {}), n = store.signatures.get(id);
      o.w = Math.min(.95, o.w * n.aspect / s.aspect); o.sig = id; draw(); end();
    }, 300);
  });

  // ---------- con dấu ----------
  $('[data-stampdate]').checked = st.stampDate;
  $('[data-stampdate]').onchange = e => { st.stampDate = e.target.checked; setSetting('ed.stampDate', st.stampDate); };
  const addStamp = label => change(() => addStampRaw(label));
  async function addStampRaw(label) {
    const text = st.stampDate ? `${label}\n${today()}` : label;
    const id = await makeTextImage(text, { stamp: true, kind: 'stamp', color: COLORS[st.stampColor] });
    work.push({ type: 'sig', sig: id, cx: .5, cy: .3, w: .32, angle: -8, opacity: .85 });
    cur = work.length - 1; draw(); setMode('select');
  }
  $('.stamps').onclick = e => { const s = e.target.closest('[data-stamp]')?.dataset.stamp; if (s) addStamp(s); };
  $('[data-stampcustom]').onclick = () => { const v = $('[data-stamptext]').value.trim(); if (v) addStamp(v.toUpperCase()); };

  // ---------- con trỏ trên trang ----------
  let drag = null, stroke = null, pan = null;
  const rel = e => { const r = paper.getBoundingClientRect(); return { r, x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };

  paper.addEventListener('pointerdown', e => {
    const el = e.target.closest('.ov'), m = st.mode;
    e.preventDefault(); paper.setPointerCapture(e.pointerId);
    if (m === 'draw') { // vẽ tay: nét vẽ trên lớp canvas phủ kín trang
      ink.hidden = false; ink.width = base.width; ink.height = base.height;
      const g = ink.getContext('2d'); g.clearRect(0, 0, ink.width, ink.height);
      g.strokeStyle = COLORS[st.inkColor]; g.lineCap = g.lineJoin = 'round'; g.lineWidth = st.inkW * base.width / 600;
      const { x, y } = rel(e); stroke = { pts: [[x * ink.width, y * ink.height]], g };
      return;
    }
    if (el) { // chọn / kéo / đổi cỡ lớp phủ có sẵn
      begin(); cur = +el.dataset.i; const o = work[cur], { r } = rel(e);
      const cxp = r.left + o.cx * r.width, cyp = r.top + o.cy * r.height;
      drag = { mode: e.target.classList.contains('hdl') ? 'size' : 'move', x: e.clientX, y: e.clientY, o: { ...o }, r, d0: Math.hypot(e.clientX - cxp, e.clientY - cyp) || 1, cxp, cyp };
      draw(); return;
    }
    const { x, y, r } = rel(e);
    if (RECT_MODES.has(m)) { // tạo ô mới bằng cách kéo
      begin();
      if (m === 'crop') { const i = work.findIndex(o => o.mode === 'crop'); if (i >= 0) work.splice(i, 1); } // chỉ 1 khung cắt
      work.push({ type: 'rect', mode: m, cx: x, cy: y, w: 0, h: 0 }); cur = work.length - 1;
      drag = { mode: 'new', x0: x, y0: y, r }; draw(); return;
    }
    if (m === 'text') { addText(x, y); return; }
    cur = -1; draw();
    if (zoom > 1) pan = { x: e.clientX, y: e.clientY, sl: stage.scrollLeft, st: stage.scrollTop }; // kéo nền để di chuyển
  });

  paper.addEventListener('pointermove', e => {
    if (pan) { stage.scrollLeft = pan.sl - (e.clientX - pan.x); stage.scrollTop = pan.st - (e.clientY - pan.y); return; }
    if (stroke) {
      const { x, y } = rel(e), pt = [x * ink.width, y * ink.height], last = stroke.pts[stroke.pts.length - 1];
      stroke.g.beginPath(); stroke.g.moveTo(...last); stroke.g.lineTo(...pt); stroke.g.stroke(); stroke.pts.push(pt);
      return;
    }
    if (!drag) return;
    const o = work[cur], { r } = drag;
    if (drag.mode === 'new') {
      const { x, y } = rel(e);
      o.cx = (drag.x0 + x) / 2; o.cy = (drag.y0 + y) / 2; o.w = Math.abs(x - drag.x0); o.h = Math.abs(y - drag.y0);
    } else if (drag.mode === 'move') {
      o.cx = clamp(drag.o.cx + (e.clientX - drag.x) / r.width, 0, 1);
      o.cy = clamp(drag.o.cy + (e.clientY - drag.y) / r.height, 0, 1);
    } else if (o.type === 'rect') { // ô chữ nhật: đổi rộng và cao riêng
      o.w = clamp(Math.abs(e.clientX - drag.cxp) * 2 / r.width, .01, 1);
      o.h = clamp(Math.abs(e.clientY - drag.cyp) * 2 / r.height, .005, 1);
    } else o.w = clamp(drag.o.w * Math.hypot(e.clientX - drag.cxp, e.clientY - drag.cyp) / drag.d0, .02, .95);
    place(paper.querySelector(`.ov[data-i="${cur}"]`), o);
  });

  const up = () => {
    if (pan) { pan = null; return; }
    if (stroke) { finishStroke(); return; }
    if (drag?.mode === 'new') {
      const o = work[cur];
      if (o.w < .008 || o.h < .004) { work.splice(cur, 1); cur = -1; } // chỉ là một cú chạm
    }
    const was = drag; drag = null; draw();
    if (was) end();
  };
  paper.addEventListener('pointerup', up); paper.addEventListener('pointercancel', up);

  function finishStroke() {
    const pts = stroke.pts, lw = stroke.g.lineWidth; stroke = null;
    ink.hidden = true;
    if (pts.length < 2) return;
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), pad = lw * 2;
    const x0 = Math.max(0, Math.min(...xs) - pad), y0 = Math.max(0, Math.min(...ys) - pad);
    const x1 = Math.min(ink.width, Math.max(...xs) + pad), y1 = Math.min(ink.height, Math.max(...ys) + pad);
    const c = document.createElement('canvas'); c.width = Math.max(2, Math.round(x1 - x0)); c.height = Math.max(2, Math.round(y1 - y0));
    c.getContext('2d').drawImage(ink, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
    const id = registerInkImage(c);
    change(() => work.push({ type: 'sig', sig: id, cx: (x0 + x1) / 2 / ink.width, cy: (y0 + y1) / 2 / ink.height, w: (x1 - x0) / ink.width, angle: 0, opacity: 1 }));
    cur = -1; draw(); refreshHist();
  }

  // ---------- điều chỉnh lớp phủ đang chọn ----------
  $('[data-ctl]').addEventListener('input', e => {
    const k = e.target.dataset.k; if (!k || cur < 0) return;
    begin(); const v = +e.target.value, o = work[cur];
    if (k === 'angle') o.angle = v; else if (k === 'opacity') o.opacity = v / 100; else o.w = v / 100;
    place(paper.querySelector(`.ov[data-i="${cur}"]`), o);
    $(`[data-o="${k}"]`).textContent = k === 'angle' ? v + '°' : v + '%';
  });
  $('[data-ctl]').addEventListener('change', e => { if (e.target.dataset.k) end(); });
  const delCur = () => { if (cur >= 0) change(() => { work.splice(cur, 1); cur = -1; draw(); }); };
  $('[data-del]').onclick = delCur;
  $('[data-undo]').onclick = undo; $('[data-redo]').onclick = redo;
  // nghe trên document: nút hoàn tác bị tắt sẽ mất focus, phím vẫn phải chạy
  const onKey = e => {
    if (!sh.el.isConnected) { document.removeEventListener('keydown', onKey); return; }
    const backs = document.querySelectorAll('.sheet-back');
    if (backs[backs.length - 1] !== sh.el) return;              // một hộp thoại khác đang ở trên
    if (e.target.matches('input[type=text], textarea')) return; // để ô chữ tự hoàn tác
    if ((e.ctrlKey || e.metaKey) && ['=', '+', '-', '0'].includes(e.key)) { e.preventDefault(); if (e.key === '0') setZoom(1); else step(e.key === '-' ? -1 : 1); return; }
    if (e.key === 'PageDown' || e.key === 'PageUp') { e.preventDefault(); goto(e.key === 'PageDown' ? 1 : -1); return; }
    const k = (e.ctrlKey || e.metaKey) && e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
    if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); return; }
    if (cur < 0 || e.target.matches('input, select')) return;
    const o = work[cur], d = e.shiftKey ? .02 : .004;
    const mv = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key];
    if (mv) { e.preventDefault(); begin(); o.cx = clamp(o.cx + mv[0], 0, 1); o.cy = clamp(o.cy + mv[1], 0, 1); draw(); clearTimeout(keyTimer); keyTimer = setTimeout(end, 500); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); delCur(); }
  };
  document.addEventListener('keydown', onKey);
  sh.el.tabIndex = -1; sh.el.focus();

  // ---------- xong ----------
  const finish = async save => {
    clearTimeout(editTimer);
    const all = sh.$('[data-all]')?.checked ? others : [];
    const hasSig = work.some(o => { const s = sigOf(o); return s && (s.kind === undefined || s.kind === 'sig'); });
    commit(s => { for (const q of s.pages) if (q.id === pageId || all.includes(q.id)) q.ov = ovOnly(); setCrop(s); spreadDeco(s); });
    ro.disconnect(); sh.close();
    if (save) await saveAllPdf();
    else if (work.some(o => o.type === 'rect' && o.mode === 'redact')) toast(t('ed.redactNote'), 7000);
    else toast(hasSig ? t('ed.signed', { n: 1 + all.length }) : work.length ? t('ed.saved') : t('ed.removed'), 6000);
  };
  const ovOnly = () => work.filter(o => o.mode !== 'crop').map(o => ({ ...o }));
  const setCrop = s => { // khung cắt (theo trang đang hiển thị) -> p.crop (theo trang chưa xoay)
    const pp = s.pages.find(x => x.id === pageId), c = work.find(o => o.mode === 'crop'); if (!pp) return;
    if (c && c.w > .02 && c.h > .02) pp.crop = unrotRect({ cx: c.cx, cy: c.cy, w: c.w, h: c.h }, pp.rot); else delete pp.crop;
  };
  // Watermark / số trang được dời hoặc đổi cỡ trên trang này -> áp dụng cùng vị trí cho các trang khác
  // (watermark: vị trí, cỡ, góc, độ đậm; số trang: chỉ vị trí — mỗi trang một con số nên bề rộng khác nhau)
  const spreadDeco = s => {
    if (!sh.$('[data-decoall]')?.checked) return;
    const before = JSON.parse(ov0);
    for (const kind of ['wm', 'num']) {
      const a = before.find(o => o.deco === kind), b = work.find(o => o.deco === kind); if (!a || !b) continue;
      const keys = kind === 'wm' ? ['cx', 'cy', 'w', 'angle', 'opacity'] : ['cx', 'cy'];
      if (keys.every(k => a[k] === b[k])) continue;
      let n = 0;
      for (const q of s.pages) {
        if (q.id === pageId) continue;
        const d = q.ov?.find(o => o.deco === kind); if (!d) continue;
        for (const k of keys) d[k] = b[k];
        n++;
      }
      if (n) setTimeout(() => toast(t(kind === 'wm' ? 'ed.decoSpreadWm' : 'ed.decoSpreadNum', { n: n + 1 }), 5000), 50);
    }
  };

  // sang trang khác: lưu trang này (nếu có thay đổi) rồi mở trang kia, giữ công cụ đang dùng
  const goto = d => {
    const q = store.pages[store.pages.findIndex(x => x.id === pageId) + d]; if (!q) return;
    clearTimeout(editTimer);
    if (JSON.stringify(work) !== ov0) commit(s => { const pp = s.pages.find(x => x.id === pageId); if (pp) pp.ov = ovOnly(); setCrop(s); spreadDeco(s); });
    ro.disconnect(); sh.close();
    openPageEditor(q.id, { mode: st.mode });
  };
  sh.$('[data-pgprev]')?.addEventListener('click', () => goto(-1));
  sh.$('[data-pgnext]')?.addEventListener('click', () => goto(1));
  $('[data-ok]').onclick = () => finish(false);
  $('[data-oksave]').onclick = () => finish(true);

  setMode(mode); fit(); draw(); refreshHist();
}
