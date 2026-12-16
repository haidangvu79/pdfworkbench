// Điền form PDF thường (AcroForm). Đóng cửa sổ = áp dụng: giá trị được ghi vào file, thumbnail vẽ lại.
// "Lưu form" tải về file vẫn điền tiếp được; còn "Lưu PDF" trên bàn làm việc thì làm phẳng form.
import { store, emit } from '../core/store.js';
import { renderFormPage, commitForm } from '../core/acroform.js';
import { forgetThumbs } from '../core/thumbs.js';
import { download } from '../core/output.js';
import { t } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { openSheet } from './sheet.js';
import { run, toast } from './feedback.js';

export async function openAcroForm(srcId) {
  const s = store.sources.get(srcId);
  if (!s?.form) { toast(t('xfa.noForm')); return; }
  let dirty = false, applying = null;
  const apply = () => applying ||= (async () => {
    if (!dirty) return;
    await run(t('xfa.applying'), () => commitForm(s));
    forgetThumbs(srcId); emit();
    dirty = false;
  })().finally(() => { applying = null; });

  const sh = openSheet({ title: t('xfa.title', { name: s.name }), wide: true, onClose: () => apply(), html: `
    <div class="xfa-wrap">
      <div class="xfa-pages" data-pages></div>
      <div class="row xfa-bar">
        <p class="hint">${esc(t('form.hint'))}</p>
        <span class="grow"></span>
        <button data-saveform>⤓ ${t('form.saveForm')}</button>
        <button class="primary" data-done>${t('xfa.done')}</button>
      </div>
    </div>` });
  const box = sh.$('[data-pages]');
  box.addEventListener('input', () => { dirty = true; });
  box.addEventListener('change', () => { dirty = true; });
  box.addEventListener('click', e => { if (e.target.matches('input[type=checkbox], input[type=radio]')) dirty = true; });

  const w0 = (await s.js.getPage(1)).getViewport({ scale: 1 }).width;
  const scale = Math.min(1.6, Math.max(.5, (box.clientWidth - 24) / w0));
  for (let i = 0; i < s.count; i++) {
    const pg = document.createElement('div'); pg.className = 'xfa-page form-page'; box.append(pg);
    await renderFormPage(s, i, pg, scale);
  }
  box.querySelector('input:not([type=hidden]), textarea, select')?.focus({ preventScroll: true });

  sh.$('[data-done]').onclick = () => sh.close();
  sh.$('[data-saveform]').onclick = async () => {
    document.activeElement?.blur?.(); // ô đang gõ: đẩy giá trị cuối vào bộ nhớ form
    await new Promise(r => setTimeout(r, 30));
    await run(t('xfa.saving'), async () => {
      if (dirty) { await commitForm(s); forgetThumbs(srcId); emit(); dirty = false; }
      download(s.bytes, s.name.replace(/\.pdf$/i, '') + '-filled.pdf', 'application/pdf');
    });
    toast(t('form.saved'), 8000);
  };
}
