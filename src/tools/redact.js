// Che thông tin nhạy cảm: tự dò rồi đặt ô che đen (chỉ xoá đúng vùng, hoặc ảnh hoá toàn trang nếu bật bảo mật tối đa).
import { t } from '../core/i18n.js';
import { CATEGORIES, DEFAULT_CATS, findSensitive, mask } from '../core/sensitive.js';
import { hasNativeText, ocrCache } from '../core/textlayer.js';
import { getSetting, setSetting, subscribe } from '../core/store.js';
import { hasRedaction } from '../core/overlays.js';
import { openPageEditor } from '../ui/page-editor.js';
import { shouldWarnRedactHistory, makeSessionPrivate } from '../ui/history.js';

export default {
  id: 'redact', icon: '▮',
  group: 'group.edit',
  defaults: { terms: '' },
  view: () => `
    <button data-action="manual" data-needs="pages">▮ ${t('red.manual')}</button>
    <p class="hint">${t('red.manualHint')}</p>
    <div class="or">${t('red.or')}</div>
    <div class="chips">${Object.keys(CATEGORIES).map(c => `<label class="chip"><input type="checkbox" value="${c}"> ${t('red.c.' + c)}</label>`).join('')}</div>
    <label class="f">${t('red.terms')}<input type="text" data-opt="terms" placeholder="${t('red.termsPh')}"></label>
    <button class="primary" data-action="scan" data-needs="pages">🔍 ${t('red.scan')}</button>
    <p class="hint" data-sum hidden></p>
    <div class="spots" data-list hidden></div>
    <button data-action="apply" data-apply hidden>■ ${t('red.apply')}</button>
    <label class="chk"><input type="checkbox" data-forceraster> <span>${t('red.forceRaster')}</span></label>
    <div class="red-priv" data-priv hidden>
      <p class="hint warn">${t('red.histWarn')}</p>
      <button type="button" data-makepriv>🔒 ${t('red.histPriv')}</button>
    </div>
    <p class="hint">${t('red.hint')}</p>`,
  actions: {
    // tự quét chuột: mở trình sửa trang ở chế độ che đen (trang đang chọn, hoặc trang đầu)
    manual: ctx => {
      const p = ctx.store.pages.find(x => ctx.store.sel.has(x.id)) || ctx.store.pages[0];
      if (p) openPageEditor(p.id, { mode: 'redact' });
    },
    scan: async (ctx, o, el) => {
      const cats = [...el.querySelectorAll('.chips input:checked')].map(i => i.value);
      const terms = (o.terms || '').split(/[,;\n]/).map(s => s.trim()).filter(Boolean);
      let found = [];
      await ctx.run(t('red.scanning'), async () => { found = await findSensitive(ctx.store.pages, cats, terms); });
      let noText = 0;
      for (const p of ctx.store.pages) if (ctx.store.sources.get(p.src).kind !== 'blank' && !ocrCache.has(p.src + ':' + p.idx) && !(await hasNativeText(p))) noText++;
      el._found = found;
      const sum = el.querySelector('[data-sum]'), list = el.querySelector('[data-list]');
      sum.hidden = false;
      sum.textContent = (found.length ? t('red.found', { n: found.length }) : t('red.none')) + (noText ? ' ' + t('red.noText', { n: noText }) : '');
      list.hidden = !found.length; el.querySelector('[data-apply]').hidden = !found.length;
      list.innerHTML = found.map((f, i) => `<label class="chk"><input type="checkbox" data-i="${i}" checked>
        <span><b>${t('auto.page', { n: ctx.pageNo(f.p) })}</b> · <em>${t('red.c.' + f.cat)}</em> <code>${ctx.esc(mask(f.text))}</code></span></label>`).join('');
    },
    apply: (ctx, o, el) => {
      const chosen = (el._found || []).filter((_, i) => el.querySelector(`[data-i="${i}"]`)?.checked);
      if (!chosen.length) { ctx.toast(t('auto.pickOne')); return; }
      ctx.commit(s => {
        for (const f of chosen) {
          const q = s.pages.find(x => x.id === f.p.id); if (!q) continue;
          const r = f.rect;
          q.ov = [...(q.ov || []), { type: 'rect', mode: 'redact', cx: r.x + r.w / 2, cy: r.y + r.h / 2, w: r.w, h: r.h }];
        }
      });
      el.querySelector('[data-list]').hidden = el.querySelector('[data-apply]').hidden = true;
      el._found = [];
      el.querySelector('[data-sum]').textContent = t('red.done', { n: chosen.length }); // không để lại câu "Tìm thấy… bỏ chọn…"
      ctx.toast(t('red.done', { n: chosen.length }), 7000);
    },
  },
  mount(el, ctx) {
    const saved = getSetting('red.cats', DEFAULT_CATS);
    el.querySelectorAll('.chips input').forEach(i => { i.checked = saved.includes(i.value); });
    el.querySelector('.chips').addEventListener('change', () => setSetting('red.cats', [...el.querySelectorAll('.chips input:checked')].map(i => i.value)));
    const fr = el.querySelector('[data-forceraster]');
    fr.checked = !!getSetting('redact.forceRaster', false);
    fr.addEventListener('change', () => setSetting('redact.forceRaster', fr.checked));
    const privBox = el.querySelector('[data-priv]');
    const refreshPriv = async () => {
      const any = ctx.store.pages.some(hasRedaction);
      privBox.hidden = !(any && await shouldWarnRedactHistory());
    };
    el.querySelector('[data-makepriv]').addEventListener('click', async () => {
      await makeSessionPrivate();
      privBox.hidden = true;
    });
    refreshPriv();
    return subscribe(() => { refreshPriv(); });
  },
};
