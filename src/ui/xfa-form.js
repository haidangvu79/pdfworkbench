// Điền form XFA (Adobe LiveCycle) ngay trong app: các ô sửa trực tiếp trên trang.
// Đóng cửa sổ = áp dụng: giá trị được ghi vào form, thumbnail vẽ lại.
import { store, emit } from '../core/store.js';
import { renderXfaPage, saveXfa, commitXfa } from '../core/xfa.js';
import { forgetThumbs } from '../core/thumbs.js';
import { download } from '../core/output.js';
import { t } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { openSheet } from './sheet.js';
import { run, toast } from './feedback.js';

const isForm = s => s?.kind === 'xfa' || !!s?.form;
/** Nguồn có form để mở (XFA hoặc AcroForm): của trang đang chọn, nếu không thì cái đầu tiên trên bàn. */
export function currentXfaSource() {
  const pick = ps => ps.map(p => p.src).find(id => isForm(store.sources.get(id)));
  return pick(store.pages.filter(p => store.sel.has(p.id))) || pick(store.pages);
}

/** Mở cửa sổ điền form phù hợp với loại form của nguồn */
export async function openForm(srcId = currentXfaSource()) {
  const s = store.sources.get(srcId);
  if (s?.kind === 'xfa') return openXfaForm(srcId);
  if (s?.form) { const { openAcroForm } = await import('./acro-form.js'); return openAcroForm(srcId); }
  toast(t('xfa.noForm'));
}

export async function openXfaForm(srcId = currentXfaSource()) {
  const s = store.sources.get(srcId);
  if (!s || s.kind !== 'xfa') { toast(t('xfa.noForm')); return; }
  let dirty = false, applying = null;
  const apply = () => applying ||= (async () => {
    if (!dirty) return;
    await run(t('xfa.applying'), () => commitXfa(s));
    forgetThumbs(srcId); emit();
    dirty = false;
  })().finally(() => { applying = null; });

  const sh = openSheet({ title: t('xfa.title', { name: s.name }), wide: true, onClose: () => apply(), html: `
    <div class="xfa-wrap">
      <div class="xfa-pages" data-pages></div>
      <div class="row xfa-bar">
        <p class="hint">${esc(t('xfa.hint'))}</p>
        <span class="grow"></span>
        <button data-print>🖨 ${t('xfa.print')}</button>
        <button data-saveform>⤓ ${t('xfa.saveForm')}</button>
        <button class="primary" data-done>${t('xfa.done')}</button>
      </div>
    </div>` });
  const box = sh.$('[data-pages]');
  box.addEventListener('input', () => { dirty = true; });
  box.addEventListener('change', () => { dirty = true; });

  const w0 = (await s.js.getPage(1)).getViewport({ scale: 1 }).width;
  const scale = Math.min(1.5, Math.max(.5, (box.clientWidth - 24) / w0));
  for (let i = 0; i < s.count; i++) {
    const pg = document.createElement('div'); pg.className = 'xfa-page'; box.append(pg);
    await renderXfaPage(s, i, pg, scale, 'display');
  }

  sh.$('[data-done]').onclick = () => sh.close();
  sh.$('[data-saveform]').onclick = async () => {
    await run(t('xfa.saving'), async () => {
      const bytes = dirty ? await commitXfa(s) : await saveXfa(s);
      if (dirty) { forgetThumbs(srcId); emit(); dirty = false; }
      download(bytes, s.name.replace(/\.pdf$/i, '') + '-filled.pdf', 'application/pdf');
    });
    toast(t('xfa.saved'), 8000);
  };
  sh.$('[data-print]').onclick = () => printXfa(s);
}

/** In (hoặc "Lưu thành PDF" trong hộp thoại in): chữ nét, chọn được — khác với bản chụp ảnh. */
async function printXfa(s) {
  const host = document.createElement('div'); host.id = 'xfaPrint';
  document.body.append(host);
  for (let i = 0; i < s.count; i++) {
    const pg = document.createElement('div'); pg.className = 'xfa-pp'; host.append(pg);
    await renderXfaPage(s, i, pg, 4 / 3, 'print'); // 1 pt = 4/3 px CSS -> đúng khổ giấy
  }
  document.body.classList.add('print-xfa');
  const done = () => { document.body.classList.remove('print-xfa'); host.remove(); removeEventListener('afterprint', done); };
  addEventListener('afterprint', done);
  setTimeout(() => window.print(), 50);
}
