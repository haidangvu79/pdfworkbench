import { t } from '../core/i18n.js';
import { isBlank, bookmarkStarts, firstTitle } from '../core/pagecheck.js';
import { pageLines, fold } from '../core/textlayer.js';
import { pageQr } from '../core/qr.js';
import { safeName } from '../core/util.js';

export default {
  id: 'split', icon: '✂',
  group: 'group.export',
  defaults: { mode: 'ranges', ranges: '1-3, 4-', every: '2', pattern: 'Facture|Invoice|Hóa đơn', qrPrefix: '', qrDrop: 'keep', autoname: 'no' },
  view: () => `
    <label class="f">${t('split.mode')}
      <select data-opt="mode">
        <option value="ranges">${t('split.m.ranges')}</option>
        <option value="every">${t('split.m.every')}</option>
        <option value="source">${t('split.m.source')}</option>
        <option value="single">${t('split.m.single')}</option>
        <optgroup label="${t('split.smart')}">
          <option value="blank">${t('split.m.blank')}</option>
          <option value="text">${t('split.m.text')}</option>
          <option value="qr">${t('split.m.qr')}</option>
          <option value="bookmarks">${t('split.m.bookmarks')}</option>
        </optgroup>
      </select></label>
    <p class="hint" data-show="mode=blank">${t('split.blankHint')}</p>
    <label class="f" data-show="mode=text">${t('split.pattern')}<input data-opt="pattern" type="text" placeholder="Facture|Invoice"></label>
    <p class="hint" data-show="mode=text">${t('split.textHint')}</p>
    <label class="f" data-show="mode=qr">${t('split.qrPrefix')}<input data-opt="qrPrefix" type="text" placeholder="${t('split.qrPrefix.ph')}"></label>
    <label class="f" data-show="mode=qr">${t('split.qrPage')}<select data-opt="qrDrop"><option value="keep">${t('split.qrKeep')}</option><option value="drop">${t('split.qrDrop')}</option></select></label>
    <p class="hint" data-show="mode=qr">${t('split.qrHint')}</p>
    <label class="f" data-show="mode=ranges">${t('split.ranges')}<input data-opt="ranges" type="text" placeholder="${t('split.ranges.ph')}"></label>
    <label class="f" data-show="mode=every">${t('split.every')}<input data-opt="every" type="number" min="1"></label>
    <label class="f">${t('split.naming')}<select data-opt="autoname"><option value="no">${t('split.n.num')}</option><option value="yes">${t('split.n.content')}</option></select></label>
    <button data-action="go" data-needs="pages">${t('split.go')}</button>
    <p class="hint">${t('split.hint')}</p>`,
  actions: {
    async go(ctx, o) {
      let groups;
      try { groups = await ctx.run(t('split.analysing'), () => makeGroups(ctx, o)); } catch (e) { ctx.toast(e.message, 4000); return; }
      if (!groups) return;
      if (!groups.length) { ctx.toast(t('split.e.noGroups'), 5000); return; }
      if (o.autoname === 'yes') await nameByContent(groups);
      dedupeNames(groups);
      await ctx.run(t('split.busy'), async progress => {
        const outs = [];
        for (let i = 0; i < groups.length; i++) {
          progress(t('split.progress', { i: i + 1, n: groups.length }));
          outs.push({ name: groups[i].name + '.pdf', data: await ctx.buildPdf(groups[i].pages), type: 'application/pdf' });
        }
        ctx.saveOutputs(outs, `${ctx.baseName(ctx.store.pages)}-split.zip`);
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

async function makeGroups(ctx, o) {
  const pages = ctx.store.pages, n = pages.length, base = ctx.baseName(), pf = t('out.pageFile');
  switch (o.mode) {
    case 'ranges':
      return parseRanges(o.ranges, n).map(([a, b]) => ({ name: `${base}_${pf}${a + 1}-${b}`, pages: pages.slice(a, b) }));
    case 'every': {
      const k = Math.max(1, parseInt(o.every, 10) || 1), out = [];
      for (let i = 0; i < n; i += k) out.push({ name: `${base}_${pf}${i + 1}-${Math.min(i + k, n)}`, pages: pages.slice(i, i + k) });
      return out;
    }
    case 'blank': { // trang trắng làm vách ngăn, bị bỏ đi
      const out = []; let cur = [];
      for (const p of pages) {
        if (await isBlank(p)) { if (cur.length) out.push(cur); cur = []; } else cur.push(p);
      }
      if (cur.length) out.push(cur);
      return out.map((g, i) => ({ name: `${base}_${String(i + 1).padStart(2, '0')}`, pages: g }));
    }
    case 'text': { // mỗi trang chứa mẫu chữ bắt đầu một tài liệu mới
      const src = (o.pattern || '').trim();
      // giữ nguyên escape regex (\D, \S, \W, \B…), chỉ bỏ dấu phần chữ thường
      const pat = src ? src.replace(/\\.|[^\\]+/g, m => m.startsWith('\\') ? m : fold(m)) : '(?!)';
      let re;
      try { re = new RegExp(pat, 'i'); } catch { throw new Error(t('split.e.pattern')); }
      const out = [];
      for (const p of pages) {
        const hit = (await pageLines(p)).find(l => re.test(fold(l.str)));
        if (hit || !out.length) out.push({ name: hit ? hit.str.trim() : `${base}_00`, pages: [], hit: !!hit });
        out[out.length - 1].pages.push(p);
      }
      if (!out.some(g => g.hit)) throw new Error(t('split.e.noMatch'));
      return out;
    }
    case 'qr': { // mỗi trang có mã QR (khớp tiền tố nếu nhập) bắt đầu một tài liệu mới
      const prefix = (o.qrPrefix || '').trim(), pFold = fold(prefix), drop = o.qrDrop === 'drop';
      const out = [];
      let hits = 0;
      for (const p of pages) {
        const val = await pageQr(p);
        const match = val && (!pFold || fold(val).startsWith(pFold));
        if (match) {
          hits++;
          let label = val;
          if (prefix && label.length > prefix.length) {
            const stripped = label.slice(prefix.length).replace(/^[\s:/_-]+/, '');
            if (stripped) label = stripped;
          }
          out.push({ name: label || `${base}_${String(hits).padStart(2, '0')}`, pages: drop ? [] : [p], hit: true });
        } else {
          if (!out.length) out.push({ name: `${base}_00`, pages: [], hit: false });
          out[out.length - 1].pages.push(p);
        }
      }
      if (!hits) throw new Error(t('split.e.noQr'));
      return out.filter(g => g.pages.length);
    }
    case 'bookmarks': {
      const marks = await bookmarkStarts(pages); if (!marks.length) throw new Error(t('split.e.noBookmarks'));
      const starts = new Map(marks.map(m => [m.pageId, m.title])), out = [];
      for (const p of pages) {
        if (starts.has(p.id) || !out.length) out.push({ name: starts.get(p.id) || `${base}_00`, pages: [] });
        out[out.length - 1].pages.push(p);
      }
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

/** Đặt tên theo dòng chữ đầu tiên của tài liệu (cần lớp chữ hoặc OCR). */
async function nameByContent(groups) {
  for (const g of groups) { const t1 = await firstTitle(g.pages[0]); if (t1) g.name = t1; }
}
/** Tên file an toàn, không trùng nhau. */
function dedupeNames(groups) {
  const seen = {};
  for (const g of groups) {
    let n = safeName(g.name).slice(0, 80) || 'document';
    seen[n] = (seen[n] || 0) + 1; if (seen[n] > 1) n += `_${seen[n]}`;
    g.name = n;
  }
}
