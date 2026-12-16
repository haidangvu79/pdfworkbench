// PDF -> Word (.docx), xử lý ngay trên máy.
import { t } from '../core/i18n.js';
import { pdfToDocx } from '../core/pdf2word.js';

export default {
  id: 'pdf2word', icon: '📝',
  group: 'group.convert',
  defaults: { mode: 'text', imgs: 'yes', scope: 'all' },
  view: () => `
    <label class="f">${t('pdf2word.mode')}<select data-opt="mode">
      <option value="text">${t('pdf2word.m.text')}</option><option value="image">${t('pdf2word.m.image')}</option></select></label>
    <label class="f">${t('pdf2word.imgs')}<select data-opt="imgs"><option value="yes">${t('pdf2word.yes')}</option><option value="no">${t('pdf2word.no')}</option></select></label>
    <label class="f">${t('pdf2img.scope')}<select data-opt="scope"><option value="all">${t('pdf2img.s.all')}</option><option value="sel">${t('pdf2img.s.sel')}</option></select></label>
    <button class="primary" data-action="go" data-needs="pages">📝 ${t('pdf2word.go')}</button>
    <p class="hint">${t('pdf2word.hint')}</p>`,
  actions: {
    async go(ctx, o) {
      const pages = ctx.pagesIn(o.scope);
      if (!pages.length) { ctx.toast(t('pdf2img.none')); return; }
      await ctx.run(t('pdf2word.busy'), async () => {
        const base = ctx.baseName(pages);
        const { blob, stats } = await pdfToDocx(pages, { mode: o.mode, images: o.imgs !== 'no' }, base);
        ctx.download(blob, base + '.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        ctx.toast(stats.image && o.mode === 'text' ? t('pdf2word.doneImg', { n: stats.image }) : t('pdf2word.done'));
      });
    },
  },
};
