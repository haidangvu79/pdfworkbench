// So sánh 2 tài liệu đang mở trên bàn.
import { t } from '../core/i18n.js';
import { subscribe } from '../core/store.js';
import { compareText, compareVisual } from '../core/compare.js';
import { openCompareView } from '../ui/compare-view.js';

export default {
  id: 'compare', icon: '⇄',
  group: 'group.text',
  defaults: { how: 'text' },
  view: () => `
    <label class="f">${t('cmp.a')}<select data-a></select></label>
    <label class="f">${t('cmp.b')}<select data-b></select></label>
    <label class="f">${t('cmp.how')}<select data-opt="how"><option value="text">${t('cmp.h.text')}</option><option value="visual">${t('cmp.h.visual')}</option></select></label>
    <button class="primary" data-action="go" data-needs="pages">⇄ ${t('cmp.go')}</button>
    <p class="hint">${t('cmp.hint')}</p>`,
  actions: {
    async go(ctx, o, el) {
      const a = el.querySelector('[data-a]').value, b = el.querySelector('[data-b]').value;
      if (!a || !b || a === b) { ctx.toast(t('cmp.pick2'), 5000); return; }
      const pagesA = ctx.store.pages.filter(p => p.src === a), pagesB = ctx.store.pages.filter(p => p.src === b);
      const name = id => ctx.store.sources.get(id).name;
      await ctx.run(t('cmp.running'), async () => {
        try {
          if (o.how === 'visual') openCompareView({ nameA: name(a), nameB: name(b), pagesA, pagesB, visual: await compareVisual(pagesA, pagesB) });
          else {
            const text = await compareText(pagesA, pagesB);
            if (!text.stats.wordsA || !text.stats.wordsB) { ctx.toast(t('cmp.noText'), 7000); return; }
            openCompareView({ nameA: name(a), nameB: name(b), pagesA, pagesB, text });
          }
        } catch (e) { if (e.message === 'too-many-changes') ctx.toast(t('cmp.tooMany'), 7000); else throw e; }
      });
    },
  },
  mount(el, ctx) {
    const fill = s => {
      const used = [...new Set(s.pages.map(p => p.src))].filter(id => s.sources.get(id).kind !== 'blank');
      for (const [sel, def] of [[el.querySelector('[data-a]'), 0], [el.querySelector('[data-b]'), 1]]) {
        const keep = sel.value;
        sel.innerHTML = used.map(id => `<option value="${id}">${ctx.esc(s.sources.get(id).name)}</option>`).join('');
        sel.value = used.includes(keep) ? keep : used[def] || used[0] || '';
      }
    };
    fill(ctx.store);
    return subscribe(fill);
  },
};
