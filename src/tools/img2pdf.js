// Ảnh được nhập như trang bình thường (xem core/importers.js); tool này chỉnh
// bố cục trang khi ảnh được đưa vào PDF — cài đặt dùng chung (@layout.*).
import { t } from '../core/i18n.js';

export default {
  id: 'img2pdf', icon: '🖼',
  group: 'group.convert',
  defaults: { '@layout.size': 'a4', '@layout.margin': '18' },
  view: () => `
    <div class="row">
      <label class="f">${t('img2pdf.size')}<select data-opt="@layout.size">
        <option value="a4">${t('img2pdf.s.a4')}</option><option value="letter">${t('img2pdf.s.letter')}</option><option value="fit">${t('img2pdf.s.fit')}</option></select></label>
      <label class="f">${t('img2pdf.margin')}<select data-opt="@layout.margin">
        <option value="0">${t('img2pdf.m.0')}</option><option value="18">${t('img2pdf.m.18')}</option><option value="36">${t('img2pdf.m.36')}</option></select></label>
    </div>
    <button class="primary" data-action="export" data-needs="pages">${t('img2pdf.export')}</button>
    <p class="hint">${t('img2pdf.hint')}</p>`,
  actions: {
    async export(ctx) {
      const name = ctx.outName(ctx.store.pages);
      await ctx.run(t('merge.busy', { n: ctx.store.pages.length }), async () => {
        ctx.download(await ctx.buildPdf(ctx.store.pages), name, 'application/pdf');
        ctx.toast(t('merge.done', { name }));
      });
    },
  },
};
