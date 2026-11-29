// Đặt / chỉnh chữ ký trên một trang: kéo để di chuyển, kéo góc để đổi cỡ,
// thanh trượt để nghiêng và chỉnh độ đậm. Bấm "Xong" = 1 bước undo.
import { store, commit } from '../core/store.js';
import { pageToCanvas } from '../core/output.js';
import { openSheet } from './sheet.js';
import { toast, run } from './feedback.js';
import { openSigPad } from './sig-pad.js';
import { addSignatureFromFile } from '../core/signature.js';
import { saveAllPdf } from './save-all.js';
import { t } from '../core/i18n.js';
import { esc } from '../core/util.js';

const NEW_SIG = { cx: .72, cy: .84, w: .26, angle: -3, opacity: .95 };

/**
 * @param pageId  trang để chỉnh
 * @param opts.add       thêm chữ ký đang chọn ngay khi mở (chưa có chữ ký -> hiện ô tạo chữ ký)
 * @param opts.alsoIds   các trang khác có thể áp dụng cùng bố trí
 */
export async function openSigEditor(pageId, { add = false, alsoIds = [] } = {}) {
  const p = store.pages.find(x => x.id === pageId); if (!p) return;
  const work = (p.ov || []).map(o => ({ ...o }));
  let cur = -1;
  if (add && store.activeSig) { work.push({ type: 'sig', sig: store.activeSig, ...NEW_SIG }); cur = work.length - 1; }
  const others = alsoIds.filter(id => id !== pageId);
  const base = await pageToCanvas(p, 120, { overlays: false });
  const sh = openSheet({ title: t('ed.title', { n: store.pages.indexOf(p) + 1 }), wide: true, html: `
    <div class="sig-layout">
      <div class="stage"><div class="paper"></div></div>
      <div class="sig-side">
        <div class="need-sig" data-need hidden>
          <p>${t('ed.noSig')}</p>
          <div class="row"><button class="primary" data-mk="photo">📷 ${t('sign.photo')}</button><button class="primary" data-mk="draw">✎ ${t('sign.draw')}</button></div>
          <input type="file" accept="image/*" hidden data-mkfile>
        </div>
        <button data-add>＋ ${t('ed.add')}</button>
        <div class="sig-ctl">
          <label class="f">${t('ed.angle')} <output data-o="angle"></output><input type="range" min="-30" max="30" step="1" data-k="angle"></label>
          <label class="f">${t('ed.opacity')} <output data-o="opacity"></output><input type="range" min="40" max="100" step="1" data-k="opacity"></label>
          <label class="f">${t('ed.size')} <output data-o="w"></output><input type="range" min="4" max="80" step="1" data-k="w"></label>
          <button data-del>✕ ${t('ed.del')}</button>
        </div>
        <p class="hint" data-none>${t('ed.help')}</p>
        ${others.length ? `<label class="chk"><input type="checkbox" data-all checked> ${t('ed.all', { n: others.length })}</label>` : ''}
        <span class="grow"></span>
        <div class="row ed-actions"><button data-close>${t('ed.cancel')}</button><button data-ok>${t('ed.ok')}</button><button class="primary" data-oksave>⤓ ${t('ed.okSave')}</button></div>
      </div>
    </div>` });

  const paper = sh.$('.paper'), stage = sh.$('.stage');
  base.className = 'base'; paper.appendChild(base);
  const fit = () => {
    const r = stage.getBoundingClientRect(), k = Math.min(r.width / base.width, r.height / base.height);
    paper.style.width = base.width * k + 'px'; paper.style.height = base.height * k + 'px';
  };
  const ro = new ResizeObserver(fit); ro.observe(stage);

  const draw = () => {
    paper.querySelectorAll('.ov').forEach(n => n.remove());
    work.forEach((o, i) => {
      const s = store.signatures.get(o.sig); if (!s) return;
      const el = document.createElement('div');
      el.className = 'ov' + (i === cur ? ' on' : ''); el.dataset.i = i;
      el.innerHTML = `<img src="${s.url}" alt="${esc(t('ed.sigAlt'))}" draggable="false"><span class="hdl" title="${esc(t('ed.resize'))}"></span>`;
      place(el, o); paper.appendChild(el);
    });
    sh.$('.sig-ctl').hidden = cur < 0; sh.$('[data-none]').hidden = false;
    if (cur >= 0) {
      const o = work[cur], v = { angle: o.angle || 0, opacity: Math.round((o.opacity ?? .95) * 100), w: Math.round(o.w * 100) };
      for (const k in v) { sh.$(`[data-k="${k}"]`).value = v[k]; sh.$(`[data-o="${k}"]`).textContent = k === 'angle' ? v[k] + '°' : v[k] + '%'; }
    }
  };
  const place = (el, o) => {
    el.style.left = o.cx * 100 + '%'; el.style.top = o.cy * 100 + '%'; el.style.width = o.w * 100 + '%';
    el.style.transform = `translate(-50%,-50%) rotate(${o.angle || 0}deg)`; el.style.opacity = o.opacity ?? .95;
  };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  // kéo / đổi cỡ
  let drag = null;
  paper.addEventListener('pointerdown', e => {
    const el = e.target.closest('.ov');
    if (!el) { cur = -1; draw(); return; }
    e.preventDefault();
    cur = +el.dataset.i; const o = work[cur], r = paper.getBoundingClientRect();
    const cxp = r.left + o.cx * r.width, cyp = r.top + o.cy * r.height;
    drag = { mode: e.target.classList.contains('hdl') ? 'size' : 'move', x: e.clientX, y: e.clientY, o: { ...o }, r,
      d0: Math.hypot(e.clientX - cxp, e.clientY - cyp) || 1, cxp, cyp };
    paper.setPointerCapture(e.pointerId); draw();
  });
  paper.addEventListener('pointermove', e => {
    if (!drag) return;
    const o = work[cur], { r } = drag;
    if (drag.mode === 'move') {
      o.cx = clamp(drag.o.cx + (e.clientX - drag.x) / r.width, 0, 1);
      o.cy = clamp(drag.o.cy + (e.clientY - drag.y) / r.height, 0, 1);
    } else o.w = clamp(drag.o.w * Math.hypot(e.clientX - drag.cxp, e.clientY - drag.cyp) / drag.d0, .04, .8);
    place(paper.querySelector(`.ov[data-i="${cur}"]`), o);
    sh.$('[data-k="w"]').value = Math.round(o.w * 100); sh.$('[data-o="w"]').textContent = Math.round(o.w * 100) + '%';
  });
  const stop = () => { drag = null; };
  paper.addEventListener('pointerup', stop); paper.addEventListener('pointercancel', stop);

  sh.$('.sig-ctl').addEventListener('input', e => {
    const k = e.target.dataset.k; if (!k || cur < 0) return;
    const v = +e.target.value, o = work[cur];
    if (k === 'angle') o.angle = v; else if (k === 'opacity') o.opacity = v / 100; else o.w = v / 100;
    place(paper.querySelector(`.ov[data-i="${cur}"]`), o);
    sh.$(`[data-o="${k}"]`).textContent = k === 'angle' ? v + '°' : v + '%';
  });
  sh.$('[data-del]').onclick = () => { if (cur >= 0) { work.splice(cur, 1); cur = -1; draw(); } };
  // Thêm chữ ký đang chọn; chưa có chữ ký nào -> hiện ô tạo chữ ký ngay trong hộp thoại
  const addCurrent = () => {
    if (!store.activeSig) { showNeed(true); return; }
    work.push({ type: 'sig', sig: store.activeSig, ...NEW_SIG, cy: NEW_SIG.cy - .06 * (work.length % 4) });
    cur = work.length - 1; showNeed(false); draw();
  };
  const showNeed = on => { sh.$('[data-need]').hidden = !on; sh.$('[data-add]').hidden = on; };
  sh.$('[data-add]').onclick = addCurrent;
  const mkFile = sh.$('[data-mkfile]');
  sh.$('[data-mk="photo"]').onclick = () => mkFile.click();
  sh.$('[data-mk="draw"]').onclick = () => openSigPad(addCurrent);
  mkFile.onchange = async () => {
    const f = mkFile.files[0]; mkFile.value = ''; if (!f) return;
    await run(t('sign.busy'), async () => { await addSignatureFromFile(f); addCurrent(); });
  };
  if (!store.activeSig && !work.length) showNeed(true);
  sh.el.addEventListener('keydown', e => {
    if (cur < 0 || e.target.matches('input')) return;
    const o = work[cur], st = e.shiftKey ? .02 : .004;
    const mv = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key];
    if (mv) { e.preventDefault(); o.cx = clamp(o.cx + mv[0], 0, 1); o.cy = clamp(o.cy + mv[1], 0, 1); draw(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); work.splice(cur, 1); cur = -1; draw(); }
  });
  sh.el.tabIndex = -1; sh.el.focus();

  const finish = async save => {
    const all = sh.$('[data-all]')?.checked ? others : [];
    commit(s => {
      for (const q of s.pages) {
        if (q.id === pageId) q.ov = work.map(o => ({ ...o }));
        else if (all.includes(q.id)) q.ov = work.map(o => ({ ...o }));
      }
    });
    ro.disconnect(); sh.close();
    if (save) await saveAllPdf();
    else toast(work.length ? t('ed.signed', { n: 1 + all.length }) : t('ed.removed'), 6000);
  };
  sh.$('[data-ok]').onclick = () => finish(false);
  sh.$('[data-oksave]').onclick = () => finish(true);
  fit(); draw();
}
