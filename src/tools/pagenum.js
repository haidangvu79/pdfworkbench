// Đánh số trang & watermark.
import { t } from '../core/i18n.js';
import { decorate, stripDeco, NUM_FORMATS } from '../core/decorate.js';

export default {
  id: 'pagenum', icon: '#',
  group: 'group.text',
  defaults: { pos: 'bottom-center', fmt: '{n} / {total}', start: '1', size: 'medium', wmtext: '', wmop: '20', wmdiag: 'diag', wmcolor: 'gray', wmpos: 'center', scope: 'all' },
  view: () => `
    <b>${t('pn.numbers')}</b>
    <div class="row">
      <label class="f">${t('pn.pos')}<select data-opt="pos"><option value="bottom-center">${t('pn.p.bc')}</option><option value="bottom-right">${t('pn.p.br')}</option><option value="top-right">${t('pn.p.tr')}</option></select></label>
      <label class="f">${t('pn.fmt')}<select data-opt="fmt">${NUM_FORMATS.map(f => `<option value="${f}">${f.replace('{n}', '3').replace('{total}', '12')}</option>`).join('')}</select></label>
    </div>
    <div class="row">
      <label class="f">${t('pn.start')}<input type="number" min="1" data-opt="start"></label>
      <label class="f">${t('pn.size')}<select data-opt="size"><option value="small">${t('pn.s.small')}</option><option value="medium">${t('pn.s.medium')}</option><option value="large">${t('pn.s.large')}</option></select></label>
    </div>
    <div class="row"><button class="primary" data-action="numbers" data-needs="pages">${t('pn.applyNum')}</button><button data-action="clearNum" data-needs="pages">${t('pn.remove')}</button></div>
    <b>${t('pn.wm')}</b>
    <input type="text" data-opt="wmtext" placeholder="${t('pn.wmPh')}">
    <div class="row">
      <label class="f">${t('ed.opacity')}<select data-opt="wmop"><option value="10">10%</option><option value="20">20%</option><option value="35">35%</option><option value="50">50%</option></select></label>
      <label class="f">${t('pn.wmDir')}<select data-opt="wmdiag"><option value="diag">${t('pn.diag')}</option><option value="flat">${t('pn.flat')}</option></select></label>
      <label class="f">${t('pn.pos')}<select data-opt="wmpos"><option value="center">${t('pn.p.center')}</option><option value="top">${t('pn.p.top')}</option><option value="bottom">${t('pn.p.bottom')}</option></select></label>
      <label class="f">${t('pn.color')}<select data-opt="wmcolor"><option value="gray">${t('pn.c.gray')}</option><option value="red">${t('pn.c.red')}</option></select></label>
    </div>
    <div class="row"><button class="primary" data-action="watermark" data-needs="pages">${t('pn.applyWm')}</button><button data-action="clearWm" data-needs="pages">${t('pn.remove')}</button></div>
    <label class="f">${t('pdf2img.scope')}<select data-opt="scope"><option value="all">${t('pdf2img.s.all')}</option><option value="sel">${t('pdf2img.s.sel')}</option></select></label>
    <p class="hint">${t('pn.hint')}</p>`,
  actions: {
    numbers: (ctx, o) => apply(ctx, o, { numbers: { pos: o.pos, fmt: o.fmt, start: o.start, size: o.size } }),
    watermark: (ctx, o) => {
      if (!o.wmtext.trim()) { ctx.toast(t('pn.wmNeed')); return; }
      return apply(ctx, o, { watermark: { text: o.wmtext.trim(), opacity: +o.wmop / 100, diagonal: o.wmdiag === 'diag', color: o.wmcolor === 'red' ? '#c8322b' : '#8a8f98', pos: o.wmpos } });
    },
    clearNum: (ctx, o) => strip(ctx, o, 'num'),
    clearWm: (ctx, o) => strip(ctx, o, 'wm'),
  },
};

async function apply(ctx, o, opts) {
  const pages = ctx.pagesIn(o.scope);
  if (!pages.length) { ctx.toast(t('pdf2img.none')); return; }
  await ctx.run(t('pn.applying'), async () => {
    const map = await decorate(pages, opts);
    ctx.commit(s => { for (const p of s.pages) if (map.has(p.id)) p.ov = map.get(p.id); });
    ctx.toast(opts.numbers ? t('pn.doneNum') : t('pn.doneWm'), 6000);
  });
}
function strip(ctx, o, kind) {
  const map = stripDeco(ctx.pagesIn(o.scope), kind);
  ctx.commit(s => { for (const p of s.pages) if (map.has(p.id)) p.ov = map.get(p.id); });
}
