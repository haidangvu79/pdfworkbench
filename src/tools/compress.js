// Nén PDF: giảm dung lượng để gửi lên các trang web giới hạn kích thước.
import { t } from '../core/i18n.js';
import { LEVELS, compressPdf, compressToTarget } from '../core/compress.js';

import { fmtSize as fmt } from '../core/util.js';

export default {
  id: 'compress', icon: '🗜',
  group: 'group.export',
  defaults: { level: 'medium', maxmb: '', scope: 'all' },
  view: () => `
    <div class="cz-now">${t('cz.now')} <b data-now>…</b></div>
    <label class="f">${t('cz.level')}<select data-opt="level">
      ${Object.keys(LEVELS).map(k => `<option value="${k}">${t('cz.l.' + k)}</option>`).join('')}
    </select></label>
    <label class="f">${t('cz.max')}<input type="number" min="0.1" step="0.1" data-opt="maxmb" placeholder="${t('cz.maxPh')}"></label>
    <label class="f">${t('pdf2img.scope')}<select data-opt="scope"><option value="all">${t('pdf2img.s.all')}</option><option value="sel">${t('pdf2img.s.sel')}</option></select></label>
    <button class="primary" data-action="go" data-needs="pages">🗜 ${t('cz.go')}</button>
    <div class="cz-result" data-result hidden></div>
    <p class="hint">${t('cz.hint')}</p>`,
  // Dung lượng nếu lưu ngay (tính lại khi đổi trang / phạm vi, chỉ khi ô này đang mở)
  mount(el, ctx) {
    const now = el.querySelector('[data-now]'), details = el.closest('details');
    let timer, seq = 0, lastKey = '';
    const calc = () => {
      clearTimeout(timer);
      if (!details?.open) return;
      const scope = el.querySelector('[data-opt=scope]').value, pages = ctx.pagesIn(scope);
      const key = scope + JSON.stringify(pages.map(p => [p.id, p.rot, p.ov]));
      if (key === lastKey) return; // chỉ đổi chọn trang (khi phạm vi là "Tất cả"): không cần tính lại
      lastKey = key;
      timer = setTimeout(async () => {
        const my = ++seq;
        if (!pages.length) { now.textContent = '—'; return; }
        now.textContent = '…';
        try { const b = await ctx.buildPdf(pages); if (my === seq) now.textContent = fmt(b.length) + ' · ' + t('stat.pages', { n: pages.length }); }
        catch { if (my === seq) now.textContent = '—'; }
      }, 500);
    };
    const off = ctx.subscribe(calc);
    details?.addEventListener('toggle', calc);
    el.querySelector('[data-opt=scope]').addEventListener('change', calc);
    calc();
    return () => { off(); clearTimeout(timer); };
  },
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
        if (r.codes) msg += ' ' + t('cz.codes');
        if (r.level?.mode === 'raster') msg += ' ' + t('cz.rasterNote');
        const pct = Math.round((1 - r.bytes.length / src.length) * 100);
        out.innerHTML = `<div class="cz-row"><span>${ctx.esc(t('cz.before'))}</span><b>${fmt(src.length)}</b></div>
          <div class="cz-row"><span>${ctx.esc(t('cz.after'))}</span><b>${fmt(r.bytes.length)}</b>${pct > 0 ? `<em>−${pct}%</em>` : ''}</div>
          <div class="cz-bar"><i style="width:${Math.max(2, Math.min(100, r.bytes.length / src.length * 100))}%"></i></div>
          <p class="hint">${ctx.esc(msg)}</p>`;
        out.hidden = false;
        ctx.download(r.bytes, `${ctx.baseName()}-${t('cz.suffix')}.pdf`, 'application/pdf');
        ctx.toast(msg, 8000);
      });
    },
  },
};
