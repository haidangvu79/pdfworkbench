// Hướng dẫn trực quan cho người mới:
//   - Tour nhanh: làm tối màn hình, khoanh sáng từng nút thật của app + thẻ giải thích (Tiếp / Trước / Bỏ qua).
//     Tự chạy 1 lần ở 3 chỗ: màn hình bắt đầu, bàn trang (lần đầu có file), trình xem (lần đầu mở).
//   - Bảng "Hướng dẫn" (menu ⋯): thẻ theo việc cần làm, các bước có "nút" vẽ giống nút thật, nút "Chỉ cho tôi".
//   - File mẫu: tạo ngay trên máy (form điền được + thông tin giả để thử che), để tập mà không sợ hỏng giấy tờ thật.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { store, getSetting, setSetting, subscribe } from '../core/store.js';
import { getLang, t } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { openSheet } from './sheet.js';
import { icon } from './icons.js';
import { GUIDE } from './guide-text.js';

const G = () => GUIDE[getLang()] || GUIDE.en;
const visible = el => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== 'hidden' && r.bottom > 0 && r.top < innerHeight; };

// ---------- tour ----------
let tour = null;
export const tourOpen = () => !!tour;
export function startTour(name) {
  endTour();
  const steps = (G().tours[name] || []).filter(([sel]) => visible(document.querySelector(sel)));
  if (!steps.length) return false;
  const el = document.createElement('div'); el.className = 'tour'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
  el.innerHTML = '<div class="tour-hole"></div><div class="tour-card" tabindex="-1"></div>';
  document.body.appendChild(el); document.body.dataset.modal = '1';
  tour = { el, steps, i: 0, name };
  const onKey = e => {
    if (!tour) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endTour(); }
    else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); go(-1); }
  };
  const onResize = () => place();
  tour.cleanup = () => { removeEventListener('keydown', onKey, true); removeEventListener('resize', onResize); };
  addEventListener('keydown', onKey, true); addEventListener('resize', onResize);
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-go]'); if (!b) return;
    if (b.dataset.go === 'skip') endTour(); else go(+b.dataset.go);
  });
  show();
  return true;
}
function go(d) {
  if (!tour) return;
  const n = tour.i + d;
  if (n >= tour.steps.length) { endTour(); return; }
  tour.i = Math.max(0, n); show();
}
function show() {
  const g = G(), { steps, i } = tour, [sel, title, text] = steps[i];
  const card = tour.el.querySelector('.tour-card');
  card.innerHTML = `<div class="tour-n">${i + 1} / ${steps.length}</div><h3>${esc(title)}</h3><p>${esc(text)}</p>
    <div class="tour-btns"><button data-go="skip" class="linkish">${esc(g.skip)}</button><span class="grow"></span>
    ${i ? `<button data-go="-1" class="btn">${esc(g.back)}</button>` : ''}<button data-go="1" class="btn primary">${esc(i === steps.length - 1 ? g.done : g.next)}</button></div>`;
  document.querySelector(sel)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  place();
  card.querySelector('[data-go="1"]').focus();
}
function place() {
  if (!tour) return;
  const target = document.querySelector(tour.steps[tour.i][0]), hole = tour.el.querySelector('.tour-hole'), card = tour.el.querySelector('.tour-card');
  if (!target) { hole.style.cssText = 'left:50%;top:40%;width:0;height:0'; }
  else {
    const r = target.getBoundingClientRect(), pad = 6;
    Object.assign(hole.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
  }
  const h = hole.getBoundingClientRect(), cw = Math.min(340, innerWidth - 24), ch = card.offsetHeight || 160;
  let top = h.bottom + 12, left = h.left + h.width / 2 - cw / 2;
  if (top + ch > innerHeight - 8) top = h.top - ch - 12;           // không đủ chỗ phía dưới: lên trên
  if (top < 8) { top = Math.min(innerHeight - ch - 8, Math.max(8, h.top + 12)); left = h.right + 12 + cw < innerWidth ? h.right + 12 : h.left - cw - 12; }
  card.style.width = cw + 'px';
  card.style.left = Math.max(12, Math.min(innerWidth - cw - 12, left)) + 'px';
  card.style.top = Math.max(8, top) + 'px';
}
export function endTour() {
  if (!tour) return;
  setSetting('guide.done.' + tour.name, true);
  tour.cleanup(); tour.el.remove(); tour = null;
  if (!document.querySelector('.sheet-back')) delete document.body.dataset.modal;
}
/** chạy tour `name` một lần (lần đầu tới chỗ đó), nếu được bật */
export function maybeTour(name, delay = 700) {
  if (!getSetting('guide.auto', true) || getSetting('guide.done.' + name, false)) return;
  setTimeout(() => { if (!tour && !document.body.dataset.modal && !getSetting('guide.done.' + name, false)) startTour(name); }, delay);
}

// ---------- bảng hướng dẫn ----------
/** {add} {edit} … -> "nút" nhỏ giống nút thật */
function keys(s) {
  const k = {
    add: ['', t('add.btn')], edit: [icon('edit'), t('act.edit')], save: [icon('save'), t('act.save')], del: [icon('trash'), t('act.del')],
    rot: [icon('rotr'), t('act.rotr')], more: ['⋯', ''], hl: [icon('marker'), t('vw.hl')], note: [icon('note'), t('vw.note')],
    t: ['<b class="vw-t">T</b>', t('vw.text')], e: ['', 'E'],
  };
  return esc(s).replace(/\{(\w+)\}/g, (m, n) => k[n] ? `<span class="gk">${k[n][0]}${k[n][1] ? `<span>${esc(k[n][1])}</span>` : ''}</span>` : m);
}
export function openHelp() {
  const g = G();
  const sh = openSheet({ title: g.title, wide: true, html: `
    <div class="helpg">
      <p class="g-intro">${esc(g.intro)}</p>
      <div class="g-top"><button class="btn primary" data-sample>📄 ${esc(g.sample)}</button><button class="btn" data-replay>▶ ${esc(g.tourAgain)}</button></div>
      <div class="g-cards">${g.cards.map((c, i) => `
        <section class="g-card"><h3><span class="g-ic" aria-hidden="true">${c.icon}</span>${esc(c.title)}</h3>
          <ol>${c.steps.map(s => `<li>${keys(s)}</li>`).join('')}</ol>
          <button class="linkish" data-show="${i}">${esc(g.showMe)} →</button></section>`).join('')}</div>
    </div>` });
  sh.$('[data-sample]').onclick = async () => { sh.close(); await openSample(); };
  sh.$('[data-replay]').onclick = () => { sh.close(); replay(); };
  sh.$$('[data-show]').forEach(b => b.onclick = async () => { sh.close(); await showMe(g.cards[+b.dataset.show].tour); });
}
const viewerIsOpen = () => !!document.querySelector('.viewer');
function replay() {
  const name = viewerIsOpen() ? 'viewer' : store.pages.length ? 'desk' : 'start';
  setTimeout(() => startTour(name), 50);
}
/** "Chỉ cho tôi": cần file mà chưa có -> mở file mẫu trước; đưa tới đúng màn hình rồi chạy tour */
async function showMe(name) {
  if (name !== 'start' && !store.pages.length) await openSample(false);
  const { openViewer, closeViewer } = await import('./viewer.js');
  if (name === 'viewer' && !viewerIsOpen()) await openViewer();
  if (name === 'desk' && viewerIsOpen()) closeViewer();
  if (name === 'start' && store.pages.length) name = viewerIsOpen() ? 'viewer' : 'desk';
  await new Promise(r => setTimeout(r, 450));
  startTour(name);
}

// ---------- file mẫu ----------
export async function makeSamplePdf() {
  const doc = await PDFDocument.create(), f = await doc.embedFont(StandardFonts.Helvetica), fb = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle('PDF Workbench — exemple');
  const blue = rgb(.11, .25, .58), gray = rgb(.35, .35, .38);
  // trang 1: attestation à remplir (form)
  const p1 = doc.addPage([595, 842]);
  p1.drawRectangle({ x: 0, y: 792, width: 595, height: 50, color: rgb(.93, .95, 1) });
  p1.drawText('EXEMPLE — fichier d’essai PDF Workbench', { x: 40, y: 812, size: 11, font: fb, color: blue });
  p1.drawText('Attestation d’hébergement', { x: 40, y: 740, size: 22, font: fb });
  const lines = ['Je soussigné(e) :', '', 'né(e) le :', '', 'demeurant 8 rue des Lilas, 92160 Antony,', 'atteste sur l’honneur héberger à mon domicile :', '', 'depuis le 01/09/2026.'];
  lines.forEach((l, i) => p1.drawText(l, { x: 40, y: 690 - i * 26, size: 12, font: f }));
  const form = doc.getForm();
  const field = (name, x, y, w) => { const tf = form.createTextField(name); tf.addToPage(p1, { x, y: y - 5, width: w, height: 20, font: f, borderColor: rgb(.6, .65, .8) }); return tf; };
  field('nom', 150, 690, 300); field('naissance', 110, 638, 120); field('heberge', 40, 534, 410);
  const cb = form.createCheckBox('honneur'); cb.addToPage(p1, { x: 40, y: 470, width: 14, height: 14 });
  p1.drawText('Je certifie l’exactitude des informations ci-dessus.', { x: 62, y: 473, size: 11, font: f });
  p1.drawText('Fait à Antony, le 17/12/2026', { x: 40, y: 420, size: 12, font: f });
  p1.drawText('Signature :', { x: 330, y: 420, size: 12, font: f });
  p1.drawRectangle({ x: 330, y: 330, width: 220, height: 80, borderColor: gray, borderWidth: .6, borderDashArray: [3, 3] });
  // trang 2: relevé avec données (fausses) à caviarder / à surligner
  const p2 = doc.addPage([595, 842]);
  p2.drawText('EXEMPLE — données fictives', { x: 40, y: 800, size: 11, font: fb, color: blue });
  p2.drawText('Relevé d’identité bancaire', { x: 40, y: 750, size: 20, font: fb });
  const rows = [['Titulaire', 'Jean DUPONT'], ['IBAN', 'FR76 3000 6000 0112 3456 7890 189'], ['BIC', 'AGRIFRPP882'], ['N° de sécurité sociale', '1 85 04 75 123 456 78'],
    ['E-mail', 'jean.dupont@example.com'], ['Téléphone', '06 12 34 56 78']];
  rows.forEach(([k, v], i) => { p2.drawText(k, { x: 40, y: 690 - i * 30, size: 12, font: fb, color: gray }); p2.drawText(v, { x: 220, y: 690 - i * 30, size: 12, font: f }); });
  const para = ['Ce document sert à essayer PDF Workbench : surligner une ligne, ajouter une note,', 'écrire du texte, caviarder l’IBAN ou le téléphone, signer la page 1,', 'compresser, puis enregistrer. Aucune de ces données n’est réelle.'];
  para.forEach((l, i) => p2.drawText(l, { x: 40, y: 450 - i * 20, size: 11.5, font: f }));
  return doc.save();
}
export async function openSample(thenTour = true) {
  const bytes = await makeSamplePdf();
  const name = { vi: 'file-mau.pdf', fr: 'exemple.pdf' }[getLang()] || 'sample.pdf';
  const { addFiles } = await import('./desk.js');
  await addFiles([new File([bytes], name, { type: 'application/pdf' })]);
  if (thenTour) setTimeout(() => startTour(viewerIsOpen() ? 'viewer' : 'desk'), 700);
}

// ---------- gắn vào app ----------
export function mountGuide() {
  // nút "file mẫu" trên màn hình bắt đầu
  const alt = document.querySelector('#empty .start-alt');
  if (alt && !alt.querySelector('[data-guide-sample]')) {
    alt.insertAdjacentHTML('beforeend', ` · <button type="button" class="linkish" data-guide-sample></button> · <button type="button" class="linkish" data-guide-help></button>`);
    alt.querySelector('[data-guide-sample]').onclick = () => openSample();
    alt.querySelector('[data-guide-help]').onclick = () => openHelp();
  }
  const label = () => {
    const s = document.querySelector('[data-guide-sample]'), h = document.querySelector('[data-guide-help]');
    if (s) s.textContent = G().sample; if (h) h.textContent = G().title;
  };
  label();
  import('../core/i18n.js').then(m => m.onLangChange?.(label));
  // tour tự chạy lần đầu
  if (!store.pages.length) maybeTour('start', 900);
  let had = store.pages.length > 0;
  subscribe(() => {
    if (!had && store.pages.length) { had = true; setTimeout(() => { if (!viewerIsOpen()) maybeTour('desk', 400); }, 600); }
    if (!store.pages.length) had = false;
  });
}
