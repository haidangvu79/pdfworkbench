import { t } from '../core/i18n.js';

export default {
  id: 'split',
  group: 'group.export',
  defaults: { mode: 'ranges', ranges: '1-3, 4-', every: '2' },
  view: () => `
    <label class="f">${t('split.mode')}
      <select data-opt="mode">
        <option value="ranges">${t('split.m.ranges')}</option>
        <option value="every">${t('split.m.every')}</option>
        <option value="source">${t('split.m.source')}</option>
        <option value="single">${t('split.m.single')}</option>
      </select></label>
    <label class="f" data-show="mode=ranges">${t('split.ranges')}<input data-opt="ranges" type="text" placeholder="${t('split.ranges.ph')}"></label>
    <label class="f" data-show="mode=every">${t('split.every')}<input data-opt="every" type="number" min="1"></label>
    <button data-action="go" data-needs="pages">${t('split.go')}</button>
    <p class="hint">${t('split.hint')}</p>`,
  actions: {
    async go(ctx, o) {
      let groups;
      try { groups = makeGroups(ctx, o); } catch (e) { ctx.toast(e.message, 4000); return; }
      await ctx.run(t('split.busy'), async progress => {
        const outs = [];
        for (let i = 0; i < groups.length; i++) {
          progress(t('split.progress', { i: i + 1, n: groups.length }));
          outs.push({ name: groups[i].name + '.pdf', data: await ctx.buildPdf(groups[i].pages), type: 'application/pdf' });
        }
        ctx.saveOutputs(outs, `${ctx.baseName()}_${t('split.suffix')}.zip`);
        ctx.toast(t('split.done', { n: outs.length }));
      });
    },
  },
};

export function parseRanges(str, n) {
  const groups = [];
  for (const part of str.split(/[,;]+/).map(s => s.trim()).filter(Boolean)) {
    const m = part.match(/^(\d*)\s*(?:-\s*(\d*))?$/);
    if (!m || (!m[1] && m[2] === undefined)) throw new Error(t('split.e.invalid', { p: part }));
    const a = m[1] ? +m[1] : 1, b = m[2] === undefined ? a : (m[2] ? +m[2] : n);
    if (a < 1 || b > n || a > b) throw new Error(t('split.e.range', { p: part, n }));
    groups.push([a - 1, b]);
  }
  if (!groups.length) throw new Error(t('split.e.empty'));
  return groups;
}

function makeGroups(ctx, o) {
  const pages = ctx.store.pages, n = pages.length, base = ctx.baseName(), pf = t('out.pageFile');
  switch (o.mode) {
    case 'ranges':
      return parseRanges(o.ranges, n).map(([a, b]) => ({ name: `${base}_${pf}${a + 1}-${b}`, pages: pages.slice(a, b) }));
    case 'every': {
      const k = Math.max(1, parseInt(o.every, 10) || 1), out = [];
      for (let i = 0; i < n; i += k) out.push({ name: `${base}_${pf}${i + 1}-${Math.min(i + k, n)}`, pages: pages.slice(i, i + k) });
      return out;
    }
    case 'single':
      return pages.map((p, i) => ({ name: `${base}_${pf}${ctx.pad(i + 1)}`, pages: [p] }));
    default: { // 'source': các đoạn liên tiếp cùng file gốc
      const out = [], seen = {};
      for (const p of pages) {
        const last = out[out.length - 1];
        if (last && last.src === p.src) last.pages.push(p); else out.push({ src: p.src, pages: [p] });
      }
      for (const g of out) {
        const nm = ctx.stripExt(ctx.store.sources.get(g.src).name);
        seen[nm] = (seen[nm] || 0) + 1;
        g.name = seen[nm] > 1 ? `${nm}_${seen[nm]}` : nm;
      }
      return out;
    }
  }
}
