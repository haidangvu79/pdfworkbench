import { t } from '../core/i18n.js';

export default {
  id: 'pdf2img', icon: '🏞',
  group: 'group.convert',
  defaults: { fmt: 'png', dpi: '150', scope: 'sel' },
  view: () => `
    <div class="row">
      <label class="f">${t('pdf2img.fmt')}<select data-opt="fmt"><option value="png">PNG</option><option value="jpeg">JPG</option></select></label>
      <label class="f">${t('pdf2img.dpi')}<select data-opt="dpi">
        <option value="72">72 dpi</option><option value="150">150 dpi</option><option value="200">200 dpi</option><option value="300">300 dpi</option></select></label>
    </div>
    <label class="f">${t('pdf2img.scope')}<select data-opt="scope"><option value="sel">${t('pdf2img.s.sel')}</option><option value="all">${t('pdf2img.s.all')}</option></select></label>
    <button data-action="go" data-needs="pages">${t('pdf2img.go')}</button>
    <p class="hint">${t('pdf2img.hint')}</p>`,
  actions: {
    async go(ctx, o) {
      const pages = ctx.pagesIn(o.scope);
      if (!pages.length) { ctx.toast(t('pdf2img.none')); return; }
      const mime = 'image/' + o.fmt, ext = o.fmt === 'png' ? 'png' : 'jpg', base = ctx.baseName(pages), pf = t('out.pageFile');
      await ctx.run(t('pdf2img.busy'), async progress => {
        const outs = [];
        for (let i = 0; i < pages.length; i++) {
          progress(t('pdf2img.progress', { i: i + 1, n: pages.length }));
          const c = await ctx.pageToCanvas(pages[i], +o.dpi);
          outs.push({ name: `${base}_${pf}${ctx.pad(ctx.pageNo(pages[i]))}.${ext}`, data: await ctx.canvasToBytes(c, mime), type: mime });
          c.width = c.height = 0; // giải phóng bộ nhớ sớm
        }
        ctx.saveOutputs(outs, `${base}_${t('pdf2img.suffix')}.zip`);
        ctx.toast(t('pdf2img.done', { n: outs.length }));
      });
    },
  },
};
