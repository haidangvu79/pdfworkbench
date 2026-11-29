// Chú thích trang: mở trình chỉnh sửa trang với công cụ chọn sẵn.
import { t } from '../core/i18n.js';
import { openPageEditor } from '../ui/page-editor.js';

const MODES = [['text', 'T'], ['highlight', '▬'], ['draw', '✎'], ['stamp', '◉'], ['white', '◻'], ['redact', '■']];

export default {
  id: 'annotate', icon: '✎',
  group: 'group.edit',
  defaults: {},
  view: () => `
    <div class="ann-grid">${MODES.map(([m, i]) => `<button data-action="open" data-mode="${m}" data-needs="selection"><span aria-hidden="true">${i}</span> ${t('ed.m.' + m)}</button>`).join('')}</div>
    <p class="hint">${t('annotate.hint')}</p>`,
  actions: {
    open: (ctx, o) => { const p = ctx.selected()[0]; if (p) openPageEditor(p.id, { mode: o.mode || 'select' }); },
  },
};
