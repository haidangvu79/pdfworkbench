// Tô sáng + ghi chú NGAY TRONG TRÌNH XEM (không phải sang chế độ chỉnh sửa).
//   - Bôi đen chữ -> hiện nút nhanh [Tô sáng] [Ghi chú] [Sao chép]; bật bút tô (H) thì bôi là tô luôn;
//     bút tô kéo trên chỗ không có chữ (bản scan có OCR, hình…) -> tô theo khung kéo.
//   - Ghi chú (N): bấm vào trang để đặt; bấm vào biểu tượng để đọc / sửa / xoá; kéo để dời.
//   - Bấm vào chỗ đã tô -> đổi màu / xoá.  Ctrl+Z / Ctrl+Y: hoàn tác / làm lại.
// Lưu vào lớp phủ của trang (như trình sửa trang): chỗ tô được in vào PDF khi lưu, ghi chú thành chú thích
// PDF thật (biểu tượng ghi chú, mở ra đọc được trong Acrobat, trình xem của trình duyệt…).
// Trình xem vẽ các lớp này bằng HTML chồng lên trang (không dựng lại PDF) -> hiện ngay, thu phóng vẫn khớp.
import { store, commit, subscribe, undo, redo } from '../core/store.js';
import { hasCropFit } from '../core/crop.js';
import { t } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { toast } from './feedback.js';
import { icon } from './icons.js';

export const HL_COLORS = ['#ffe033', '#7be07b', '#ff8fc8', '#7cc4ff'];
export const NOTE_COLOR = '#ffc83d';
/** lớp phủ trình xem vẽ trực tiếp (không cần dựng lại PDF) */
export const isLive = o => (o.type === 'rect' && o.mode === 'highlight') || o.type === 'note';
/** trang mà vị trí trên trình xem = vị trí lớp phủ (PDF, không cắt lề / đổi khổ) */
export const liveOk = p => store.sources.get(p?.src)?.kind === 'pdf' && !hasCropFit(p);

export function toolsHtml() {
  return `<div class="vw-tools" role="group">
    <button class="vw-btn" data-tool="highlight" aria-pressed="false" title="${t('vw.hl')} (H)">${icon('marker')}<i class="vw-swatch"></i></button>
    <button class="vw-btn" data-tool="note" aria-pressed="false" title="${t('vw.note')} (N)">${icon('note')}</button>
  </div>`;
}

/**
 * Gắn vào trình xem đang mở. ctx: { root, viewer, eventBus, container }. Trả về { cleanup, onKey(e) -> true nếu đã xử lý }.
 */
export function mountAnnot({ root, eventBus, container }) {
  let tool = null, color = HL_COLORS[0], chip = null, pop = null, drag = null;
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
    L.innerHTML = (p.ov || []).map((o, k) => {
      if (o.type === 'rect' && o.mode === 'highlight')
        return `<div class="vw-hl" data-k="${k}" style="left:${(o.cx - o.w / 2) * 100}%;top:${(o.cy - o.h / 2) * 100}%;width:${o.w * 100}%;height:${o.h * 100}%;background:${esc(o.fill || HL_COLORS[0])};${o.angle ? `transform:rotate(${o.angle}deg)` : ''}"></div>`;
      if (o.type === 'note')
        return `<button class="vw-note" data-k="${k}" style="left:${o.cx * 100}%;top:${o.cy * 100}%;--c:${esc(o.color || NOTE_COLOR)}" title="${esc(o.text || '')}" aria-label="${t('vw.note')}">${icon('note')}</button>`;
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
  const toRect = (r, fill) => ({ type: 'rect', mode: 'highlight', fill, cx: (r.x0 + r.x1) / 2, cy: (r.y0 + r.y1) / 2, w: r.x1 - r.x0, h: r.y1 - r.y0 });

  /** tô phần đang bôi đen; trả về chỗ cuối (để gắn ghi chú) */
  function highlightSelection() {
    const m = selectionRects(); if (!m) return null;
    let bad = false, end = null;
    commit(s => {
      for (const [i, rects] of m) {
        const p = s.pages[i]; if (!liveOk(p)) { bad = true; continue; }
        p.ov = [...(p.ov || []), ...rects.map(r => toRect(r, color))];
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
    const x = b.left + o.cx * b.width, y = b.top + o.cy * b.height;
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
  function addNote(i, x, y) {
    if (!liveOk(pages()[i])) { notHere(); return; }
    let k = -1;
    change(i, ov => { ov.push({ type: 'note', cx: Math.max(0, Math.min(.97, x)), cy: Math.max(0, Math.min(.97, y)), text: '', color: NOTE_COLOR }); k = ov.length - 1; });
    requestAnimationFrame(() => openPop(i, k, true));
  }

  // ---------- con trỏ ----------
  const fracAt = (div, e) => { const b = boxOf(div); return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]; };
  const onDown = e => {
    if (e.button !== 0) return;
    if (pop && !e.target.closest('.vw-pop')) closePop();
    if (e.target.closest('.vw-chip, .vw-pop')) return;
    const note = e.target.closest('.vw-note'), div = pageOfEl(e.target);
    if (note && div) { // bấm / kéo ghi chú
      e.preventDefault();
      drag = { kind: 'note', div, i: idxOf(div), k: +note.dataset.k, el: note, x: e.clientX, y: e.clientY, moved: false };
      note.setPointerCapture?.(e.pointerId); return;
    }
    if (!div) { hideChip(); return; }
    if (tool === 'note') { e.preventDefault(); const [x, y] = fracAt(div, e); addNote(idxOf(div), x, y); return; }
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
    if (d?.kind === 'note') {
      if (d.moved && d.to) change(d.i, ov => { ov[d.k] = { ...ov[d.k], cx: d.to[0], cy: d.to[1] }; });
      else openPop(d.i, d.k);
      return;
    }
    if (d?.kind === 'box') {
      d.el.remove();
      const b = boxOf(d.div), x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
      if ((x1 - x0) * b.width > 4 && (y1 - y0) * b.height > 4)
        change(d.i, ov => ov.push(toRect({ x0: Math.max(0, x0), y0: Math.max(0, y0), x1: Math.min(1, x1), y1: Math.min(1, y1) }, color)));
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
        const [x, y] = fracAt(d.div, e);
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
  container.addEventListener('scroll', hideChip, { passive: true });

  // ---------- nút công cụ ----------
  const setTool = tl => {
    tool = tool === tl ? null : tl;
    root.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === tool));
    root.dataset.tool = tool || '';
    hideChip();
    if (tool === 'note') toast(t('vw.noteHint'), 3500);
    if (tool === 'highlight') toast(t('vw.hlHint'), 3500);
  };
  root.querySelectorAll('[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));

  return {
    cleanup() {
      closePop(); hideChip(); unsub();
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
      if (e.key === 'Escape' && (chip || tool)) { hideChip(); if (tool) setTool(tool); return true; }
      return false;
    },
  };
}
