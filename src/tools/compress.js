// Nén PDF: giảm dung lượng để gửi lên các trang web giới hạn kích thước.
import { t } from '../core/i18n.js';
import { LEVELS, compressPdf, compressToTarget } from '../core/compress.js';

const fmt = b => b >= 1e6 ? (b / 1e6).toFixed(b >= 1e7 ? 0 : 1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';

export default {
  id: 'compress', icon: '🗜',
  group: 'group.export',
  defaults: { level: 'medium', maxmb: '', scope: 'all' },
  view: () => `
    <label class="f">${t('cz.level')}<select data-opt="level">
      ${Object.keys(LEVELS).map(k => `<option value="${k}">${t('cz.l.' + k)}</option>`).join('')}
    </select></label>
    <label class="f">${t('cz.max')}<input type="number" min="0.1" step="0.1" data-opt="maxmb" placeholder="${t('cz.maxPh')}"></label>
    <label class="f">${t('pdf2img.scope')}<select data-opt="scope"><option value="all">${t('pdf2img.s.all')}</option><option value="sel">${t('pdf2img.s.sel')}</option></select></label>
    <button class="primary" data-action="go" data-needs="pages">🗜 ${t('cz.go')}</button>
    <p class="hint" data-result hidden></p>
    <p class="hint">${t('cz.hint')}</p>`,
  actions: {
    go: async (ctx, o, el) => {
      const pages = ctx.pagesIn(o.scope);
      if (!pages.length) { ctx.toast(t('pdf2img.none')); return; }
      const out = el.querySelector('[data-result]');
      await ctx.run(t('cz.busy'), async () => {
        const src = await ctx.buildPdf(pages), maxMb = parseFloat(String(o.maxmb).replace(',', '.'));
        let r, msg;
        if (maxMb > 0) {
          r = await compressToTarget(src, maxMb * 1e6);
          msg = t(r.reached ? 'cz.reached' : 'cz.notReached', { a: fmt(src.length), b: fmt(r.bytes.length), max: fmt(maxMb * 1e6) });
        } else {
          r = await compressPdf(src, LEVELS[o.level] || LEVELS.medium);
          msg = r.level ? t('cz.done', { a: fmt(src.length), b: fmt(r.bytes.length), p: Math.round((1 - r.bytes.length / src.length) * 100) }) : t('cz.noGain', { a: fmt(src.length) });
        }
        if (r.level?.mode === 'raster') msg += ' ' + t('cz.rasterNote');
        out.textContent = msg; out.hidden = false;
        ctx.download(r.bytes, `${ctx.baseName()}-${t('cz.suffix')}.pdf`, 'application/pdf');
        ctx.toast(msg, 8000);
      });
    },
  },
};
