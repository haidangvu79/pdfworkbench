// Cắt lề & khổ trang: tự cắt lề trắng / viền đen của bản scan, cắt thủ công, đưa về khổ A4 / Letter.
import { t } from '../core/i18n.js';
import { autoCropRect, unrotRect } from '../core/crop.js';
import { openPageEditor } from '../ui/page-editor.js';

export default {
  id: 'crop', icon: '⛶',
  group: 'group.edit',
  defaults: { scope: 'all', pad: '2', fit: 'keep' },
  view: () => `
    <label class="f">${t('pdf2img.scope')}<select data-opt="scope"><option value="all">${t('pdf2img.s.all')}</option><option value="sel">${t('pdf2img.s.sel')}</option></select></label>
    <div class="row">
      <label class="f">${t('crop.pad')}<select data-opt="pad"><option value="0">0</option><option value="2">2%</option><option value="5">5%</option></select></label>
    </div>
    <button class="primary" data-action="auto" data-needs="pages">⛶ ${t('crop.auto')}</button>
    <button data-action="manual" data-needs="pages">✂ ${t('crop.manual')}</button>
    <button data-action="reset" data-needs="pages">↺ ${t('crop.reset')}</button>
    <label class="f">${t('crop.fit')}<select data-opt="fit"><option value="keep">${t('crop.f.keep')}</option><option value="a4">A4</option><option value="letter">Letter (US)</option></select></label>
    <button data-action="fit" data-needs="pages">${t('crop.fitApply')}</button>
    <p class="hint">${t('crop.hint')}</p>`,
  actions: {
    auto: async (ctx, o) => {
      const pages = ctx.pagesIn(o.scope); if (!pages.length) { ctx.toast(t('pdf2img.none')); return; }
      const found = new Map();
      await ctx.run(t('crop.busy'), async progress => {
        for (const [i, p] of pages.entries()) {
          progress?.(t('crop.busyN', { i: i + 1, n: pages.length }));
          const c = await ctx.pageToCanvas(p, 40, { crop: false });
          const r = autoCropRect(c, (+o.pad || 0) / 100); c.width = c.height = 0;
          if (r) found.set(p.id, unrotRect(r, p.rot));
        }
      });
      if (!found.size) { ctx.toast(t('crop.none')); return; }
      ctx.commit(s => { for (const p of s.pages) if (found.has(p.id)) p.crop = found.get(p.id); });
      ctx.toast(t('crop.done', { n: found.size }), 6000);
    },
    manual: ctx => {
      const p = ctx.store.pages.find(x => ctx.store.sel.has(x.id)) || ctx.store.pages[0];
      if (p) openPageEditor(p.id, { mode: 'crop' });
    },
    reset: (ctx, o) => {
      const ids = new Set(ctx.pagesIn(o.scope).map(p => p.id));
      ctx.commit(s => { for (const p of s.pages) if (ids.has(p.id)) { delete p.crop; delete p.fit; } });
      ctx.toast(t('crop.resetDone'));
    },
    fit: (ctx, o) => {
      const ids = new Set(ctx.pagesIn(o.scope).map(p => p.id));
      ctx.commit(s => { for (const p of s.pages) if (ids.has(p.id)) { if (o.fit === 'keep') delete p.fit; else p.fit = o.fit; } });
      ctx.toast(t(o.fit === 'keep' ? 'crop.fitKeep' : 'crop.fitDone', { n: ids.size, f: o.fit === 'a4' ? 'A4' : 'Letter' }));
    },
  },
};
