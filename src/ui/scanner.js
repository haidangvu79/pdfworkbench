// Máy scan: chụp (hoặc chọn) ảnh giấy tờ -> chỉnh 4 góc -> chọn bộ lọc -> nhiều trang -> đưa lên bàn.
import { openSheet } from './sheet.js';
import { run, toast } from './feedback.js';
import { t } from '../core/i18n.js';
import { getSetting, setSetting } from '../core/store.js';
import { loadScanImage, detectQuad, fullQuad, warp, enhance, rotate90 } from '../core/scan.js';
import { addCanvasPages } from '../core/importers.js';

const MODES = ['color', 'gray', 'bw', 'original'];
const THUMB = 220;

export function openScanner() {
  const pages = []; // { src, quad, mode, rot, out }
  const sh = openSheet({ title: t('scan.title'), wide: true, html: `
    <div class="scan-list" data-view="list">
      <div class="scan-grid" data-grid></div>
      <div class="scan-add">
        <button class="primary big" data-cam>📷 ${t('scan.camera')}</button>
        <button data-pick>🖼 ${t('scan.pick')}</button>
      </div>
      <p class="hint">${t('scan.tip')}</p>
      <input type="file" accept="image/*" capture="environment" hidden data-camfile>
      <input type="file" accept="image/*" multiple hidden data-pickfile>
      <span class="grow"></span>
      <div class="sheet-foot"><button data-close>${t('ed.cancel')}</button><span class="grow"></span>
        <button class="primary" data-finish disabled></button></div>
    </div>
    <div class="scan-edit" data-view="edit" hidden>
      <div class="scan-stage" data-stage><canvas data-src></canvas><svg data-svg></svg></div>
      <div class="scan-tools">
        <div class="chips" role="radiogroup" aria-label="${t('scan.filter')}">${MODES.map(m => `<button data-mode="${m}" role="radio">${t('scan.m.' + m)}</button>`).join('')}</div>
        <div class="row tools3"><button data-rot>⟳ ${t('act.rotr')}</button><button data-auto>✨ ${t('scan.auto')}</button><button data-full>⛶ ${t('scan.full')}</button></div>
        <div class="row"><button data-back>${t('scan.retake')}</button><button class="primary" data-use>✓ ${t('scan.use')}</button></div>
      </div>
    </div>` });

  const grid = sh.$('[data-grid]'), finishBtn = sh.$('[data-finish]');
  const views = { list: sh.$('[data-view="list"]'), edit: sh.$('[data-view="edit"]') };
  const show = v => { views.list.hidden = v !== 'list'; views.edit.hidden = v !== 'edit'; };

  // ----- danh sách trang -----
  const renderList = () => {
    grid.innerHTML = pages.map((p, i) => `<div class="scan-pg" data-i="${i}">
      <img src="${p.thumb}" alt=""><span class="num">${i + 1}</span>
      <button data-rm="${i}" title="${t('desk.delPage')}">✕</button></div>`).join('');
    finishBtn.disabled = !pages.length;
    finishBtn.textContent = t('scan.finish', { n: pages.length });
  };
  grid.addEventListener('click', e => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { pages.splice(+rm.dataset.rm, 1); renderList(); return; }
    const pg = e.target.closest('.scan-pg'); if (pg) edit(+pg.dataset.i);
  });

  const process = p => {
    p.out = rotate90(enhance(warp(p.src, p.quad), p.mode), p.rot);
    const k = THUMB / Math.max(p.out.width, p.out.height), c = document.createElement('canvas');
    c.width = Math.round(p.out.width * k); c.height = Math.round(p.out.height * k);
    c.getContext('2d').drawImage(p.out, 0, 0, c.width, c.height);
    p.thumb = c.toDataURL('image/jpeg', .8);
  };

  const newPage = src => ({ src, quad: detectQuad(src), mode: getSetting('scan.mode', 'color'), rot: 0 });

  const camFile = sh.$('[data-camfile]'), pickFile = sh.$('[data-pickfile]');
  sh.$('[data-cam]').onclick = () => camFile.click();
  sh.$('[data-pick]').onclick = () => pickFile.click();
  camFile.onchange = async () => {
    const f = camFile.files[0]; camFile.value = ''; if (!f) return;
    const src = await run(t('scan.reading'), () => loadScanImage(f)); if (!src) return;
    pages.push(newPage(src)); edit(pages.length - 1, true);
  };
  pickFile.onchange = async () => {
    const files = [...pickFile.files]; pickFile.value = ''; if (!files.length) return;
    await run(t('scan.reading'), async progress => {
      for (let i = 0; i < files.length; i++) {
        progress(t('scan.progress', { i: i + 1, n: files.length }));
        const p = newPage(await loadScanImage(files[i])); process(p); pages.push(p);
        await new Promise(r => setTimeout(r)); // nhường cho giao diện vẽ lại
      }
    });
    renderList();
    if (files.length === 1) edit(pages.length - 1, false);
  };

  // ----- chỉnh một trang -----
  const stage = sh.$('[data-stage]'), cv = sh.$('[data-src]'), svg = sh.$('[data-svg]');
  let cur = -1, work = null, isNew = false;
  function edit(i, fresh = false) {
    cur = i; isNew = fresh; const p = pages[i];
    work = { quad: p.quad.map(q => [...q]), mode: p.mode, rot: p.rot };
    cv.width = p.src.width; cv.height = p.src.height; cv.getContext('2d').drawImage(p.src, 0, 0);
    svg.setAttribute('viewBox', `0 0 ${cv.width} ${cv.height}`);
    sh.$('[data-back]').textContent = fresh ? t('scan.retake') : t('ed.cancel');
    show('edit'); fit(); drawQuad(); drawModes(); rotLabel();
  }
  const fit = () => {
    if (views.edit.hidden) return;
    const r = stage.getBoundingClientRect(), k = Math.min(r.width / cv.width, r.height / cv.height);
    const w = cv.width * k + 'px', h = cv.height * k + 'px';
    cv.style.width = svg.style.width = w; cv.style.height = svg.style.height = h;
  };
  const ro = new ResizeObserver(fit); ro.observe(stage);
  const drawQuad = () => {
    const q = work.quad, r = Math.max(cv.width, cv.height) / 45;
    svg.innerHTML = `<polygon points="${q.map(p => p.join(',')).join(' ')}" class="quad" stroke-width="${r / 4}"/>`
      + q.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="${r * 2.2}" class="hit" data-c="${i}"/><circle cx="${p[0]}" cy="${p[1]}" r="${r}" class="hnd" stroke-width="${r / 3}"/>`).join('');
  };
  const drawModes = () => sh.$$('[data-mode]').forEach(b => { const on = b.dataset.mode === work.mode; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });

  let drag = null;
  svg.addEventListener('pointerdown', e => {
    const c = e.target.closest('[data-c]'); if (!c) return;
    e.preventDefault(); drag = +c.dataset.c; svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', e => {
    if (drag === null) return;
    const r = svg.getBoundingClientRect();
    work.quad[drag] = [Math.min(cv.width, Math.max(0, (e.clientX - r.left) / r.width * cv.width)), Math.min(cv.height, Math.max(0, (e.clientY - r.top) / r.height * cv.height))];
    drawQuad();
  });
  const end = () => { drag = null; };
  svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);

  sh.$('.chips').onclick = e => { const m = e.target.closest('[data-mode]')?.dataset.mode; if (m) { work.mode = m; setSetting('scan.mode', m); drawModes(); } };
  const rotLabel = () => { sh.$('[data-rot]').textContent = `⟳ ${t('act.rotr')}${work.rot ? ` (${work.rot * 90}°)` : ''}`; };
  sh.$('[data-rot]').onclick = () => { work.rot = (work.rot + 1) % 4; rotLabel(); };
  sh.$('[data-auto]').onclick = () => { work.quad = detectQuad(pages[cur].src); drawQuad(); };
  sh.$('[data-full]').onclick = () => { work.quad = fullQuad(pages[cur].src); drawQuad(); };
  sh.$('[data-back]').onclick = () => {
    if (isNew) { pages.splice(cur, 1); renderList(); show('list'); camFile.click(); return; } // chụp lại
    show('list');
  };
  sh.$('[data-use]').onclick = async () => {
    const p = pages[cur]; Object.assign(p, work);
    await run(t('scan.processing'), async () => { await new Promise(r => setTimeout(r)); process(p); });
    renderList(); show('list');
  };

  finishBtn.onclick = async () => {
    const date = new Date().toISOString().slice(0, 10);
    await run(t('scan.processing'), async () => {
      for (const p of pages) if (!p.out) process(p);
      const n = addCanvasPages(pages.map((p, i) => ({ canvas: p.out, name: `Scan ${date} (${i + 1})` })), { scan: true });
      toast(t('scan.added', { n }));
    });
    ro.disconnect(); sh.close();
  };

  renderList(); show('list');
}
