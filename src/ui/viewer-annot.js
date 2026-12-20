// Tô sáng + ghi chú NGAY TRONG TRÌNH XEM (không phải sang chế độ chỉnh sửa).
//   - Bôi đen chữ -> hiện nút nhanh [Tô sáng] [Ghi chú] [Sao chép]; bật bút tô (H) thì bôi là tô luôn;
//     bút tô kéo trên chỗ không có chữ (bản scan có OCR, hình…) -> tô theo khung kéo.
//   - Ghi chú (N): bấm vào trang để đặt; bấm vào biểu tượng để đọc / sửa / xoá; kéo để dời.
//   - Chữ (T): bấm vào trang rồi gõ — chữ hiện thẳng trên trang (3 cỡ, 3 màu); bấm vào chữ để sửa, kéo để dời.
//     Khi lưu là chữ thật trong PDF (font chuẩn / Arimo có dấu tiếng Việt), như chữ gõ ở trình sửa trang.
//   - Bấm vào chỗ đã tô -> đổi màu / xoá.  Ctrl+Z / Ctrl+Y: hoàn tác / làm lại.
// Lưu vào lớp phủ của trang (như trình sửa trang): chỗ tô được in vào PDF khi lưu, ghi chú thành chú thích
// PDF thật (biểu tượng ghi chú, mở ra đọc được trong Acrobat, trình xem của trình duyệt…).
// Trình xem vẽ các lớp này bằng HTML chồng lên trang (không dựng lại PDF) -> hiện ngay, thu phóng vẫn khớp.
import { store, commit, subscribe, undo, redo, getSetting, setSetting } from '../core/store.js';
import { rotRect, PAPER } from '../core/crop.js';
import { layoutOptions } from '../core/output.js';
import { aspectOf } from '../core/thumbs.js';
import { t } from '../core/i18n.js';
import { esc, A4, LETTER } from '../core/util.js';
import { toast } from './feedback.js';
import { icon } from './icons.js';
import { makeTextImage, FONTS } from '../core/textimg.js';

export const HL_COLORS = ['#ffe033', '#7be07b', '#ff8fc8', '#7cc4ff'];
export const NOTE_COLOR = '#ffc83d';
/** lớp phủ trình xem vẽ trực tiếp (không cần dựng lại PDF) */
export const isLive = o => (o.type === 'rect' && o.mode === 'highlight') || o.type === 'note' || (o.type === 'sig' && !!o.vt);
const TEXT_SIZES = { s: .018, m: .026, l: .036 };   // chiều cao 1 dòng / chiều cao trang
const TEXT_COLORS = ['#18181c', '#1c3f94', '#c8322b'];
/** hỗ trợ vẽ trực tiếp trên mọi loại trang (PDF, scan, ảnh, XFA, trang trắng, kể cả đã cắt lề / đổi khổ) */
export const liveOk = p => !!p && !!store.sources.get(p.src);

/** Phép biến đổi tuyến tính từ hệ toạ độ lớp phủ (0..1 của contentFrame) sang trang hiển thị trong trình xem (0..1). */
function viewFrame(p) {
  const s = store.sources.get(p?.src);
  if (!s) return { ax: 1, bx: 0, ay: 1, by: 0 };
  let ax = 1, bx = 0, ay = 1, by = 0;
  const rot = (((p.rot || 0) % 360) + 360) % 360;
  let pageAr = aspectOf(p.src, p.idx) || (A4[0] / A4[1]);
  if (s.kind === 'image' && s.w && s.h) {
    const opts = s.scan ? { size: 'a4', margin: 0 } : layoutOptions();
    const m = +opts.margin || 0;
    let W, H, k;
    if (opts.size === 'fit') { k = 72 / 96; W = s.w * k + 2 * m; H = s.h * k + 2 * m; }
    else {
      const base = opts.size === 'letter' ? LETTER : A4;
      [W, H] = s.w > s.h ? [base[1], base[0]] : base;
      k = Math.min((W - 2 * m) / s.w, (H - 2 * m) / s.h);
    }
    const fx0 = (s.w * k) / W, fy0 = (s.h * k) / H;
    const [fx, fy] = rot % 180 ? [fy0, fx0] : [fx0, fy0];
    if (!p.crop) { ax = fx; bx = (1 - fx) / 2; ay = fy; by = (1 - fy) / 2; }
    pageAr = W / H;
  }
  let dw = rot % 180 ? 1 / pageAr : pageAr, dh = 1;
  if (s.kind === 'image' && s.w && s.h && p.crop) dw = rot % 180 ? s.h / s.w : s.w / s.h;
  if (p.crop) {
    const r = rotRect(p.crop, rot);
    const x0 = r.cx - r.w / 2, y0 = r.cy - r.h / 2;
    ax = 1 / r.w; bx = -x0 / r.w;
    ay = 1 / r.h; by = -y0 / r.h;
    dw *= r.w; dh *= r.h;
  }
  if (p.fit && PAPER[p.fit]) {
    let [PW, PH] = PAPER[p.fit];
    if (dw > dh) [PW, PH] = [PH, PW];
    const sc = Math.min(PW / dw, PH / dh), fx = (dw * sc) / PW, fy = (dh * sc) / PH;
    ax *= fx; bx = bx * fx + (1 - fx) / 2;
    ay *= fy; by = by * fy + (1 - fy) / 2;
  }
  return { ax, bx, ay, by };
}
const o2vPt = (p, ox, oy) => { const f = viewFrame(p); return [f.ax * ox + f.bx, f.ay * oy + f.by]; };
const v2oPt = (p, vx, vy) => { const f = viewFrame(p); return [(vx - f.bx) / f.ax, (vy - f.by) / f.ay]; };
const o2vRect = (p, o) => { const f = viewFrame(p); return { cx: f.ax * o.cx + f.bx, cy: f.ay * o.cy + f.by, w: o.w * f.ax, h: (o.h || 0) * f.ay }; };
const v2oRect = (p, r) => {
  const f = viewFrame(p), ox0 = (r.x0 - f.bx) / f.ax, ox1 = (r.x1 - f.bx) / f.ax, oy0 = (r.y0 - f.by) / f.ay, oy1 = (r.y1 - f.by) / f.ay;
  return { cx: (ox0 + ox1) / 2, cy: (oy0 + oy1) / 2, w: ox1 - ox0, h: oy1 - oy0 };
};

export function toolsHtml() {
  return `<div class="vw-tools" role="group">
    <button class="vw-btn" data-tool="highlight" aria-pressed="false" title="${t('vw.hl')} (H)">${icon('marker')}<i class="vw-swatch"></i></button>
    <button class="vw-btn" data-tool="text" aria-pressed="false" title="${t('vw.text')} (T)"><b class="vw-t">T</b></button>
    <button class="vw-btn" data-tool="note" aria-pressed="false" title="${t('vw.note')} (N)">${icon('note')}</button>
  </div>`;
}

/**
 * Gắn vào trình xem đang mở. ctx: { root, viewer, eventBus, container }. Trả về { cleanup, onKey(e) -> true nếu đã xử lý }.
 */
export function mountAnnot({ root, eventBus, container }) {
  let tool = null, color = HL_COLORS[0], chip = null, pop = null, drag = null, txt = null;
  const pages = () => store.pages;
  const pageDivs = () => [...root.querySelectorAll('.pdfViewer .page[data-page-number]')];
  const pageOfEl = el => el?.closest?.('.page[data-page-number]');
  const idxOf = div => +div.dataset.pageNumber - 1;
  const boxOf = div => (div.querySelector('.canvasWrapper') || div).getBoundingClientRect();
  const swatch = root.querySelector('.vw-swatch'); if (swatch) swatch.style.background = color;

  // ---------- vẽ lớp ----------
  function layer(div) {
    let L = div.querySelector(':scope > .vw-ov');
    if (!L) { L = document.createElement('div'); L.className = 'vw-ov'; div.appendChild(L); }
    return L;
  }
  function draw(div) {
    const i = idxOf(div), p = pages()[i], L = layer(div);
    if (!p || !liveOk(p)) { L.innerHTML = ''; return; }
    const f = viewFrame(p);
    L.innerHTML = (p.ov || []).map((o, k) => {
      if (o.type === 'rect' && o.mode === 'highlight') {
        const vr = o2vRect(p, o);
        return `<div class="vw-hl" data-k="${k}" style="left:${(vr.cx - vr.w / 2) * 100}%;top:${(vr.cy - vr.h / 2) * 100}%;width:${vr.w * 100}%;height:${vr.h * 100}%;background:${esc(o.fill || HL_COLORS[0])};${o.angle ? `transform:rotate(${o.angle}deg)` : ''}"></div>`;
      }
      if (o.type === 'sig' && o.vt) {
        const sg = store.signatures.get(o.sig); if (!sg) return '';
        const [vx, vy] = o2vPt(p, o.cx, o.cy), vw = o.w * f.ax;
        return `<img class="vw-txt" data-k="${k}" src="${sg.url}" alt="${esc(sg.text || '')}" draggable="false" style="left:${vx * 100}%;top:${vy * 100}%;width:${vw * 100}%;transform:translate(-50%,-50%)${o.angle ? ` rotate(${o.angle}deg)` : ''};opacity:${o.opacity ?? 1}${txt?.i === i && txt.k === k ? ';visibility:hidden' : ''}">`;
      }
      if (o.type === 'note') {
        const [vx, vy] = o2vPt(p, o.cx, o.cy);
        return `<button class="vw-note" data-k="${k}" style="left:${vx * 100}%;top:${vy * 100}%;--c:${esc(o.color || NOTE_COLOR)}" title="${esc(o.text || '')}" aria-label="${t('vw.note')}">${icon('note')}</button>`;
      }
      return '';
    }).join('');
  }
  const drawAll = () => pageDivs().forEach(draw);
  const onRendered = e => { const d = e.source?.div; if (d) draw(d); };
  eventBus.on('pagerendered', onRendered);
  eventBus.on('pagesinit', drawAll);
  const unsub = subscribe(() => { drawAll(); });
  drawAll();

  // ---------- thay đổi lớp phủ (có hoàn tác) ----------
  const change = (i, fn) => commit(s => { const p = s.pages[i]; if (p) { p.ov = p.ov ? [...p.ov] : []; fn(p.ov, p); } });
  const notHere = () => toast(t('vw.annNotHere'), 4500);

  // ---------- chọn chữ -> khung tô ----------
  /** các khung chữ đang bôi đen, theo trang: Map(i -> [{x0,y0,x1,y1}] phần của trang) */
  function selectionRects() {
    const sel = getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const out = new Map(), divs = pageDivs();
    for (let r = 0; r < sel.rangeCount; r++) {
      const range = sel.getRangeAt(r);
      if (!root.contains(range.commonAncestorContainer)) continue;
      for (const cr of range.getClientRects()) {
        if (cr.width < 1 || cr.height < 1) continue;
        const cx = cr.left + cr.width / 2, cy = cr.top + cr.height / 2;
        const div = divs.find(d => { const b = d.getBoundingClientRect(); return cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom; });
        if (!div) continue;
        const b = boxOf(div);
        if (cr.height > b.height * .2 || (cr.width > b.width * .97 && cr.height > 40)) continue; // khung "cuối nội dung" của pdf.js
        const i = idxOf(div), list = out.get(i) || [];
        list.push({ x0: (cr.left - b.left) / b.width, y0: (cr.top - b.top) / b.height, x1: (cr.right - b.left) / b.width, y1: (cr.bottom - b.top) / b.height });
        out.set(i, list);
      }
    }
    for (const [i, list] of out) out.set(i, mergeLines(list));
    return out.size ? out : null;
  }
  /** gộp các khung cùng dòng, liền nhau */
  function mergeLines(list) {
    list.sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1) || a.x0 - b.x0);
    const res = [];
    for (const r of list) {
      const h = r.y1 - r.y0, last = res[res.length - 1];
      if (last) {
        const lh = last.y1 - last.y0, overlapY = Math.min(last.y1, r.y1) - Math.max(last.y0, r.y0);
        if (overlapY > Math.min(h, lh) * .5 && r.x0 - last.x1 < Math.max(h, lh) * 1.2) {
          last.x0 = Math.min(last.x0, r.x0); last.x1 = Math.max(last.x1, r.x1); last.y0 = Math.min(last.y0, r.y0); last.y1 = Math.max(last.y1, r.y1); continue;
        }
      }
      res.push({ ...r });
    }
    return res.filter(r => r.x1 - r.x0 > .002);
  }
  const toRect = (p, r, fill) => ({ type: 'rect', mode: 'highlight', fill, ...v2oRect(p, r) });

  /** tô phần đang bôi đen; trả về chỗ cuối (để gắn ghi chú) */
  function highlightSelection() {
    const m = selectionRects(); if (!m) return null;
    let bad = false, end = null;
    commit(s => {
      for (const [i, rects] of m) {
        const p = s.pages[i]; if (!liveOk(p)) { bad = true; continue; }
        p.ov = [...(p.ov || []), ...rects.map(r => toRect(p, r, color))];
        const r = rects[rects.length - 1]; end = { i, x: r.x1, y: r.y0 };
      }
    });
    if (bad) notHere();
    getSelection().removeAllRanges(); hideChip();
    return end;
  }

  // ---------- nút nhanh cạnh chỗ bôi đen / chỗ đã tô ----------
  function hideChip() { chip?.remove(); chip = null; }
  function showChip(x, y, html, onClick) {
    hideChip();
    chip = document.createElement('div'); chip.className = 'vw-chip'; chip.innerHTML = html;
    root.appendChild(chip);
    const r = root.getBoundingClientRect(), w = chip.offsetWidth, h = chip.offsetHeight;
    chip.style.left = Math.max(6, Math.min(r.width - w - 6, x - r.left - w / 2)) + 'px';
    chip.style.top = Math.max(54, y - r.top - h - 10) + 'px';
    chip.addEventListener('pointerdown', e => e.preventDefault()); // giữ nguyên phần bôi đen
    chip.addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) onClick(b.dataset.c, b); });
  }
  function selectionChip() {
    const sel = getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    const range = sel.getRangeAt(0); if (!root.querySelector('.pdfViewer').contains(range.commonAncestorContainer)) return;
    const rs = [...range.getClientRects()].filter(r => r.width > 1), r = rs[0] || range.getBoundingClientRect();
    showChip(r.left + Math.min(r.width, 200) / 2, r.top,
      `<button data-c="hl">${icon('marker')}<span>${t('vw.hl')}</span></button><button data-c="note">${icon('note')}<span>${t('vw.note')}</span></button><button data-c="copy">${t('vw.copy')}</button>`,
      c => {
        if (c === 'copy') { navigator.clipboard?.writeText(getSelection().toString()).then(() => toast(t('ed.copied'))).catch(() => document.execCommand('copy')); hideChip(); return; }
        const end = highlightSelection();
        if (c === 'note' && end) addNote(end.i, Math.min(.97, end.x + .005), Math.max(0, end.y - .02));
      });
  }
  function rectChip(i, k, x, y) {
    showChip(x, y, HL_COLORS.map(c => `<button data-c="${c}" class="sw" style="background:${c}" aria-label="${c}"></button>`).join('') + `<button data-c="del">${icon('trash')}<span>${t('vw.del')}</span></button>`,
      c => { change(i, ov => { if (c === 'del') ov.splice(k, 1); else ov[k] = { ...ov[k], fill: c }; }); if (c !== 'del') color = c; hideChip(); });
  }

  // ---------- ghi chú ----------
  function closePop(save = true) {
    if (!pop) return;
    const { i, k, ta, fresh } = pop; pop.el.remove(); pop = null;
    const text = ta.value.trim(), o = pages()[i]?.ov?.[k];
    if (!o || o.type !== 'note') return;
    if (!text && fresh) { change(i, ov => ov.splice(k, 1)); return; } // ghi chú mới mà để trống: bỏ
    if (save && text !== (o.text || '')) change(i, ov => { ov[k] = { ...ov[k], text }; });
  }
  function openPop(i, k, fresh = false) {
    closePop(); hideChip();
    const o = pages()[i]?.ov?.[k]; if (!o) return;
    const div = pageDivs().find(d => idxOf(d) === i); if (!div) return;
    const b = boxOf(div), r = root.getBoundingClientRect();
    const el = document.createElement('div'); el.className = 'vw-pop';
    el.innerHTML = `<textarea rows="4" placeholder="${t('vw.notePh')}">${esc(o.text || '')}</textarea>
      <div class="row"><button data-del>${icon('trash')}<span>${t('vw.del')}</span></button><span class="grow"></span><button data-ok class="primary">${t('vw.done')}</button></div>`;
    root.appendChild(el);
    const p = pages()[i], [vx, vy] = o2vPt(p, o.cx, o.cy);
    const x = b.left + vx * b.width, y = b.top + vy * b.height;
    el.style.left = Math.max(6, Math.min(r.width - el.offsetWidth - 6, x - r.left + 16)) + 'px';
    el.style.top = Math.max(54, Math.min(r.height - el.offsetHeight - 6, y - r.top + 16)) + 'px';
    const ta = el.querySelector('textarea');
    pop = { el, i, k, ta, fresh };
    el.querySelector('[data-ok]').onclick = () => closePop();
    el.querySelector('[data-del]').onclick = () => { const p = pop; pop.el.remove(); pop = null; change(p.i, ov => ov.splice(p.k, 1)); };
    ta.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.stopPropagation(); closePop(); }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); closePop(); }
    });
    setTimeout(() => ta.focus(), 0);
  }
  function addNote(i, vx, vy) {
    const p = pages()[i];
    if (!liveOk(p)) { notHere(); return; }
    const [ox, oy] = v2oPt(p, Math.max(0, Math.min(.97, vx)), Math.max(0, Math.min(.97, vy)));
    let k = -1;
    change(i, ov => { ov.push({ type: 'note', cx: ox, cy: oy, text: '', color: NOTE_COLOR }); k = ov.length - 1; });
    requestAnimationFrame(() => openPop(i, k, true));
  }

  // ---------- chữ gõ trên trang ----------
  // txt = { i, k (-1: mới), x, y (góc trên-trái, phần trang), size, color, el, ta }
  function textStyle() { return { size: getSetting('vw.textSize', 'm'), color: getSetting('vw.textColor', TEXT_COLORS[0]) }; }
  function placeText() {
    if (!txt) return;
    const div = pageDivs().find(d => idxOf(d) === txt.i); if (!div) return;
    const b = boxOf(div), r = root.getBoundingClientRect(), lh = TEXT_SIZES[txt.size] * b.height;
    Object.assign(txt.ta.style, { fontSize: lh * .78 + 'px', lineHeight: lh + 'px', color: txt.color });
    txt.el.style.left = b.left - r.left + txt.x * b.width + 'px';
    txt.el.style.top = b.top - r.top + txt.y * b.height - lh * .1 + 'px';
  }
  function openText(i, x, y, k) {
    commitText(); closePop(); hideChip();
    const p = pages()[i]; if (!liveOk(p)) { notHere(); return; }
    const o = k >= 0 ? p.ov?.[k] : null, sg = o && store.signatures.get(o.sig);
    const st = o?.vt ? { size: o.vt.size || 'm', color: sg?.style?.color || TEXT_COLORS[0] } : textStyle();
    if (o) { // góc trên-trái của chữ đang có (toạ độ trình xem)
      const f = viewFrame(p), [vcx, vcy] = o2vPt(p, o.cx, o.cy), vw = o.w * f.ax;
      const div = pageDivs().find(d => idxOf(d) === i), b = div && boxOf(div), hf = b ? (vw * b.width / sg.aspect) / b.height : 0;
      x = vcx - vw / 2; y = vcy - hf / 2;
    } else y -= TEXT_SIZES[st.size] / 2;
    const el = document.createElement('div'); el.className = 'vw-tedit';
    el.innerHTML = `<div class="vw-tbar">${Object.keys(TEXT_SIZES).map(z => `<button data-size="${z}" class="${z === st.size ? 'on' : ''}" title="${t('vw.tsize.' + z)}">${{ s: 'A', m: 'A', l: 'A' }[z]}</button>`).join('')}
      ${TEXT_COLORS.map(c => `<button data-color="${c}" class="sw ${c === st.color ? 'on' : ''}" style="background:${c}" aria-label="${c}"></button>`).join('')}
      ${o ? `<button data-del title="${t('vw.del')}">${icon('trash')}</button>` : ''}</div>
      <textarea rows="${Math.max(1, (sg?.text || '').split('\n').length)}" spellcheck="false" placeholder="${t('vw.textPh')}"></textarea>`;
    root.appendChild(el);
    const ta = el.querySelector('textarea'); ta.value = sg?.text || ''; ta.style.fontFamily = FONTS.sans;
    txt = { i, k, x: Math.max(0, x), y: Math.max(0, y), size: st.size, color: st.color, el, ta };
    placeText(); drawAll();
    const grow = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; ta.style.width = 'auto'; ta.style.width = Math.max(120, ta.scrollWidth + 8) + 'px'; };
    ta.addEventListener('input', grow); grow();
    el.addEventListener('pointerdown', e => { if (e.target.closest('button')) e.preventDefault(); });
    el.querySelector('.vw-tbar').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.size) { txt.size = b.dataset.size; setSetting('vw.textSize', txt.size); }
      if (b.dataset.color) { txt.color = b.dataset.color; setSetting('vw.textColor', txt.color); }
      if (b.dataset.del) { ta.value = ''; commitText(); return; }
      el.querySelectorAll('[data-size]').forEach(x => x.classList.toggle('on', x.dataset.size === txt.size));
      el.querySelectorAll('[data-color]').forEach(x => x.classList.toggle('on', x.dataset.color === txt.color));
      placeText(); grow(); ta.focus();
    });
    ta.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); cancelText(); }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commitText(); }
    });
    setTimeout(() => ta.focus(), 0);
  }
  function cancelText() { if (!txt) return; txt.el.remove(); txt = null; drawAll(); }
  function commitText() {
    if (!txt) return;
    const { i, k, x, y, size, color, el, ta } = txt; txt = null; el.remove();
    const text = ta.value.replace(/\s+$/, ''), p = pages()[i], o = k >= 0 ? p?.ov?.[k] : null, sg = o && store.signatures.get(o.sig);
    if (!text) { if (o) change(i, ov => ov.splice(k, 1)); else drawAll(); return; }
    if (o && sg?.text === text && o.vt?.size === size && sg?.style?.color === color) { drawAll(); return; }
    const div = pageDivs().find(d => idxOf(d) === i), b = div ? boxOf(div) : { width: 1, height: 1.414 };
    makeTextImage(text, { font: 'sans', color }).then(id => {
      const n = store.signatures.get(id), lines = text.split('\n').length;
      const hf = TEXT_SIZES[size] * lines, wf = Math.min(.98, hf * (b.height / b.width) * n.aspect);
      const f = viewFrame(p), [ocx, ocy] = v2oPt(p, Math.min(1 - wf / 2, x + wf / 2), y + hf / 2);
      const no = { type: 'sig', sig: id, cx: ocx, cy: ocy, w: wf / f.ax, angle: 0, opacity: 1, blend: 'normal', vt: { size } };
      change(i, ov => { if (o && ov[k] === o) ov[k] = no; else ov.push(no); });
    });
  }

  // ---------- con trỏ ----------
  const fracAt = (div, e) => { const b = boxOf(div); return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]; };
  const onDown = e => {
    if (e.button !== 0) return;
    if (pop && !e.target.closest('.vw-pop')) closePop();
    if (e.target.closest('.vw-chip, .vw-pop')) return;
    if (txt && !e.target.closest('.vw-tedit')) commitText();
    if (e.target.closest('.vw-tedit')) return;
    const timg = e.target.closest('.vw-txt'), tdiv = pageOfEl(e.target);
    if (timg && tdiv) { // bấm / kéo chữ
      e.preventDefault();
      drag = { kind: 'text', div: tdiv, i: idxOf(tdiv), k: +timg.dataset.k, el: timg, x: e.clientX, y: e.clientY, moved: false };
      return;
    }
    const note = e.target.closest('.vw-note'), div = pageOfEl(e.target);
    if (note && div) { // bấm / kéo ghi chú
      e.preventDefault();
      drag = { kind: 'note', div, i: idxOf(div), k: +note.dataset.k, el: note, x: e.clientX, y: e.clientY, moved: false };
      note.setPointerCapture?.(e.pointerId); return;
    }
    if (!div) { hideChip(); return; }
    if (tool === 'note') { e.preventDefault(); const [x, y] = fracAt(div, e); addNote(idxOf(div), x, y); return; }
    if (tool === 'text') { e.preventDefault(); const [x, y] = fracAt(div, e); openText(idxOf(div), x, y, -1); return; }
    if (tool === 'highlight' && e.pointerType !== 'touch' && !e.target.closest('.textLayer span')) {
      // bút tô trên chỗ không có chữ: kéo khung
      e.preventDefault();
      if (!liveOk(pages()[idxOf(div)])) { notHere(); return; }
      const [x, y] = fracAt(div, e), el = document.createElement('div');
      el.className = 'vw-hl drawing'; el.style.background = color; layer(div).appendChild(el);
      drag = { kind: 'box', div, i: idxOf(div), x0: x, y0: y, x1: x, y1: y, el };
      return;
    }
    drag = { kind: 'click', div, x: e.clientX, y: e.clientY };
    hideChip();
  };
  const onMove = e => {
    if (!drag) return;
    if (drag.kind === 'text') {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) drag.moved = true;
      if (!drag.moved) return;
      const b = boxOf(drag.div), p = pages()[drag.i], o = p?.ov?.[drag.k]; if (!o) return;
      const [vx0, vy0] = o2vPt(p, o.cx, o.cy);
      drag.to = [vx0 + (e.clientX - drag.x) / b.width, vy0 + (e.clientY - drag.y) / b.height];
      drag.el.style.left = drag.to[0] * 100 + '%'; drag.el.style.top = drag.to[1] * 100 + '%';
      return;
    }
    if (drag.kind === 'note') {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) drag.moved = true;
      if (!drag.moved) return;
      const [x, y] = fracAt(drag.div, e);
      drag.el.style.left = Math.max(0, Math.min(.97, x)) * 100 + '%'; drag.el.style.top = Math.max(0, Math.min(.97, y)) * 100 + '%';
      drag.to = [Math.max(0, Math.min(.97, x)), Math.max(0, Math.min(.97, y))];
    } else if (drag.kind === 'box') {
      [drag.x1, drag.y1] = fracAt(drag.div, e);
      const x0 = Math.min(drag.x0, drag.x1), y0 = Math.min(drag.y0, drag.y1);
      Object.assign(drag.el.style, { left: x0 * 100 + '%', top: y0 * 100 + '%', width: Math.abs(drag.x1 - drag.x0) * 100 + '%', height: Math.abs(drag.y1 - drag.y0) * 100 + '%' });
    }
  };
  const onUp = e => {
    const d = drag; drag = null;
    if (d?.kind === 'text') {
      if (d.moved && d.to) {
        const p = pages()[d.i], [ocx, ocy] = v2oPt(p, Math.max(0, Math.min(1, d.to[0])), Math.max(0, Math.min(1, d.to[1])));
        change(d.i, ov => { ov[d.k] = { ...ov[d.k], cx: ocx, cy: ocy }; });
      } else openText(d.i, 0, 0, d.k);
      return;
    }
    if (d?.kind === 'note') {
      if (d.moved && d.to) {
        const p = pages()[d.i], [ocx, ocy] = v2oPt(p, d.to[0], d.to[1]);
        change(d.i, ov => { ov[d.k] = { ...ov[d.k], cx: ocx, cy: ocy }; });
      } else openPop(d.i, d.k);
      return;
    }
    if (d?.kind === 'box') {
      d.el.remove();
      const p = pages()[d.i], b = boxOf(d.div), x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
      if ((x1 - x0) * b.width > 4 && (y1 - y0) * b.height > 4)
        change(d.i, ov => ov.push(toRect(p, { x0: Math.max(0, x0), y0: Math.max(0, y0), x1: Math.min(1, x1), y1: Math.min(1, y1) }, color)));
      return;
    }
    // vừa bôi đen chữ?
    setTimeout(() => {
      const sel = getSelection();
      if (sel && !sel.isCollapsed && root.querySelector('.pdfViewer').contains(sel.anchorNode)) {
        if (tool === 'highlight' && e.pointerType !== 'touch') highlightSelection(); else selectionChip();
        return;
      }
      // bấm (không kéo) lên chỗ đã tô -> đổi màu / xoá
      if (d?.kind === 'click' && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) {
        const i = idxOf(d.div), p = pages()[i]; if (!p || !liveOk(p)) return;
        const [vx, vy] = fracAt(d.div, e), [x, y] = v2oPt(p, vx, vy);
        const k = (p.ov || []).findLastIndex(o => o.type === 'rect' && o.mode === 'highlight' && Math.abs(x - o.cx) <= o.w / 2 && Math.abs(y - o.cy) <= o.h / 2);
        if (k >= 0) rectChip(i, k, e.clientX, e.clientY - 8);
      }
    }, 0);
  };
  container.addEventListener('pointerdown', onDown);
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onUp);
  // chạm (điện thoại): giữ để bôi đen xong -> hiện nút nhanh
  let selT;
  const onSel = () => { clearTimeout(selT); selT = setTimeout(() => { if (!drag && matchMedia('(pointer: coarse)').matches) selectionChip(); }, 450); };
  document.addEventListener('selectionchange', onSel);
  container.addEventListener('scroll', () => { hideChip(); placeText(); }, { passive: true });
  eventBus.on('scalechanging', () => requestAnimationFrame(placeText));

  // ---------- nút công cụ ----------
  const setTool = tl => {
    tool = tool === tl ? null : tl;
    root.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === tool));
    root.dataset.tool = tool || '';
    hideChip();
    if (tool === 'note') toast(t('vw.noteHint'), 3500);
    if (tool === 'text') toast(t('vw.textHint'), 3500);
    if (tool === 'highlight') toast(t('vw.hlHint'), 3500);
  };
  root.querySelectorAll('[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));

  return {
    cleanup() {
      commitText(); closePop(); hideChip(); unsub();
      eventBus.off('pagerendered', onRendered); eventBus.off('pagesinit', drawAll);
      removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp);
      document.removeEventListener('selectionchange', onSel);
    },
    /** phím của trình xem; true = đã xử lý */
    onKey(e) {
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); closePop(false); undo(); return true; }
      if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return true; }
      if (mod || e.altKey) return false;
      if (k === 'h') { setTool('highlight'); return true; }
      if (k === 'n') { setTool('note'); return true; }
      if (k === 't') { setTool('text'); return true; }
      if (e.key === 'Escape' && (chip || tool)) { hideChip(); if (tool) setTool(tool); return true; }
      return false;
    },
  };
}
