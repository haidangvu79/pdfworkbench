// Tìm kiếm chữ trong mọi trang + nhận dạng chữ (OCR) cho trang scan.
import { t, getLang } from '../core/i18n.js';
import { subscribe, getSetting, setSetting } from '../core/store.js';
import { pageLines, hasNativeText, ocrCache, fold, findFoldedRanges, toDesk, xAt } from '../core/textlayer.js';
import { ocrAvailable, ocrPage, OCR_LANGS } from '../core/ocr.js';
import { previewPage } from '../ui/desk.js';

const defaultLangs = () => ({ vi: ['vie', 'eng'], fr: ['fra', 'eng'] }[getLang()] || ['eng']);
const LANG_NAME = { vie: 'Tiếng Việt', fra: 'Français', eng: 'English' };

export default {
  id: 'find', icon: '🔍',
  group: 'group.text',
  defaults: { scope: 'need' },
  view: () => `
    <form class="search-row" data-form><input type="search" data-q placeholder="${t('find.ph')}" enterkeyhint="search" autocomplete="off"><button class="primary" aria-label="${t('find.go')}">🔍</button></form>
    <p class="hint" data-sum hidden></p>
    <div class="results" data-res></div>
    <div class="ocr-box">
      <b>${t('find.ocrTitle')}</b>
      ${ocrAvailable() ? `
      <p class="hint" data-info></p>
      <div class="chips" data-langs>${OCR_LANGS.map(l => `<label class="chip"><input type="checkbox" value="${l}"> ${LANG_NAME[l]}</label>`).join('')}</div>
      <label class="f">${t('find.scope')}<select data-opt="scope">
        <option value="need">${t('find.s.need')}</option><option value="sel">${t('pdf2img.s.sel')}</option><option value="all">${t('pdf2img.s.all')}</option></select></label>
      <button data-ocr data-needs="pages">${t('find.ocrGo')}</button>
      <p class="hint">${t('find.ocrHint')}</p>` : `<p class="hint">${t('find.ocrNA')}</p>`}
    </div>`,
  actions: {},
  mount(el, ctx) {
    const q = el.querySelector('[data-q]'), res = el.querySelector('[data-res]'), sum = el.querySelector('[data-sum]');
    let found = [], seq = 0;

    const search = async () => {
      const my = ++seq, needle = fold(q.value.trim());
      if (needle.length < 2) { found = []; ctx.update(s => { s.hits = new Set(); }); res.innerHTML = ''; sum.hidden = true; return; }
      const out = [];
      for (const p of ctx.store.pages) {
        const lines = await pageLines(p); if (my !== seq) return;
        for (const l of lines) {
          for (const [i, j] of findFoldedRanges(l.str, needle)) {
            const a = Math.max(0, i - 30), snip = (a ? '…' : '') + l.str.slice(a, i) + '\u0001' + l.str.slice(i, j) + '\u0002' + l.str.slice(j, j + 40);
            const x0 = xAt(l, i), x1 = xAt(l, j);
            const raw = { x: x0, y: l.y, w: Math.max(x1 - x0, .01), h: l.h };
            out.push({ p, snip, rect: l.rot ? toDesk(raw, (360 - l.rot) % 360) : raw });
          }
        }
      }
      found = out;
      const pages = new Set(out.map(r => r.p.id));
      ctx.update(s => { s.hits = pages; });
      sum.hidden = false;
      sum.textContent = out.length ? t('find.count', { n: out.length, m: pages.size }) : t('find.none');
      res.innerHTML = out.slice(0, 60).map((r, i) => `<button class="hit-row" data-i="${i}"><b>${ctx.pageNo(r.p)}</b><span>${ctx.esc(r.snip).replace('\u0001', '<mark>').replace('\u0002', '</mark>')}</span></button>`).join('');
    };
    let timer;
    q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 300); });
    el.querySelector('[data-form]').addEventListener('submit', e => { e.preventDefault(); clearTimeout(timer); search(); q.blur(); });
    res.addEventListener('click', e => {
      const r = found[+e.target.closest('[data-i]')?.dataset.i]; if (!r) return;
      const rects = found.filter(x => x.p === r.p).map(x => x.rect);
      ctx.update(s => { s.sel = new Set([r.p.id]); });
      document.querySelector(`.pg[data-id="${r.p.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      document.body.classList.remove('drawer-open');
      previewPage(r.p.id, rects);
    });

    if (!ocrAvailable()) return subscribe(() => {});
    // ---- OCR ----
    const langsBox = el.querySelector('[data-langs]'), info = el.querySelector('[data-info]');
    const chosen = getSetting('find.langs', null) || defaultLangs();
    langsBox.querySelectorAll('input').forEach(i => { i.checked = chosen.includes(i.value); });
    langsBox.addEventListener('change', () => setSetting('find.langs', [...langsBox.querySelectorAll('input:checked')].map(i => i.value)));

    const needsOcr = async p => {
      const s = ctx.store.sources.get(p.src);
      return s.kind !== 'blank' && !ocrCache.has(p.src + ':' + p.idx) && !(await hasNativeText(p));
    };
    let infoSeq = 0;
    const refreshInfo = async () => {
      const my = ++infoSeq; let n = 0;
      for (const p of ctx.store.pages) { if (await needsOcr(p)) n++; if (my !== infoSeq) return; }
      info.textContent = ctx.store.pages.length ? (n ? t('find.needInfo', { n }) : t('find.allText')) : '';
    };

    el.querySelector('[data-ocr]').addEventListener('click', async () => {
      const langs = [...langsBox.querySelectorAll('input:checked')].map(i => i.value);
      if (!langs.length) { ctx.toast(t('find.pickLang')); return; }
      const scope = el.querySelector('[data-opt="scope"]').value;
      let list = scope === 'sel' ? ctx.selected() : ctx.store.pages;
      if (scope === 'need') { const keep = []; for (const p of list) if (await needsOcr(p)) keep.push(p); list = keep; }
      list = list.filter(p => ctx.store.sources.get(p.src).kind !== 'blank');
      if (!list.length) { ctx.toast(t('find.nothing')); return; }
      let done = 0;
      await ctx.run(t('find.loading'), async progress => {
        for (let i = 0; i < list.length; i++) {
          progress(t('find.progress', { i: i + 1, n: list.length, pct: 0 }));
          await ocrPage(list[i], langs, f => progress(t('find.progress', { i: i + 1, n: list.length, pct: Math.round(f * 100) })));
          done++;
        }
        ctx.toast(t('find.done', { n: done }), 5000);
        ctx.update(() => {}); // báo có thay đổi -> phiên được tự lưu kèm kết quả OCR
      });
      refreshInfo(); if (q.value.trim()) search();
    });
    refreshInfo();
    let infoTimer;
    return subscribe(() => { clearTimeout(infoTimer); infoTimer = setTimeout(refreshInfo, 400); });
  },
};
