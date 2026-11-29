import { t } from '../core/i18n.js';

export default {
  id: 'merge', icon: '📄',            // tên & mô tả: khoá dịch 'merge.title', 'merge.desc'
  group: 'group.export',
  defaults: {},
  view: () => `
    <button class="primary" data-action="all" data-needs="pages">${t('merge.all')}</button>
    <button data-action="selection" data-needs="selection">${t('merge.sel')}</button>
    <p class="hint">${t('merge.hint')}</p>`,
  actions: {
    all: (ctx) => exportPdf(ctx, ctx.store.pages, ctx.baseName() + '.pdf'),
    selection: (ctx) => exportPdf(ctx, ctx.selected(), `${ctx.baseName()}-${t('merge.selSuffix')}.pdf`),
  },
};

async function exportPdf(ctx, pages, name) {
  await ctx.run(t('merge.busy', { n: pages.length }), async () => {
    ctx.download(await ctx.buildPdf(pages), name, 'application/pdf');
    ctx.toast(t('merge.done', { name }));
  });
}
