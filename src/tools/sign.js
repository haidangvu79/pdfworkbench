// Ký tên: nhập chữ ký (ảnh chụp / scan / vẽ tay), xử lý cho giống mực thật, đặt lên trang.
import { addSignatureFromFile, reprocess, removeSignature } from '../core/signature.js';
import { subscribe, getSetting, setSetting } from '../core/store.js';
import { t } from '../core/i18n.js';
import { openSigPad } from '../ui/sig-pad.js';
import { openSigEditor } from '../ui/page-editor.js';
import { openAutoSign } from '../ui/autosign.js';

export default {
  id: 'sign', icon: '✍',
  group: 'group.edit',
  defaults: {},
  view: () => `
    <div class="row"><button data-action="upload">📷 ${t('sign.photo')}</button><button data-action="draw">✎ ${t('sign.draw')}</button></div>
    <input type="file" accept="image/*" hidden data-sigfile>
    <div class="siglib" data-lib></div>
    <div data-params hidden>
      <div class="sigprev" data-prev></div>
      <label class="f">${t('sign.sens')} <input type="range" min="0" max="100" data-p="sens"></label>
      <label class="f">${t('sign.bold')} <input type="range" min="0" max="100" data-p="bold"></label>
      <label class="f">${t('sign.color')}<select data-p="color"><option value="auto">${t('sign.c.auto')}</option><option value="blue">${t('sign.c.blue')}</option><option value="black">${t('sign.c.black')}</option></select></label>
    </div>
    <button class="primary" data-action="auto" data-needs="pages">✨ ${t('auto.btn')}</button>
    <button data-action="place" data-needs="selection">${t('sign.place')}</button>
    <p class="hint">${t('sign.hint')}</p>
    <label class="chk"><input type="checkbox" data-remember> ${t('sign.remember')}</label>
    <p class="hint warn" data-remwarn hidden>${t('sign.rememberWarn')}</p>`,
  actions: {
    upload: (ctx, o, el) => el.querySelector('[data-sigfile]').click(),
    draw: () => openSigPad(),
    auto: () => openAutoSign(),
    place: (ctx) => {
      const sel = ctx.selected();
      if (!sel.length) return;
      openSigEditor(sel[0].id, { add: true, alsoIds: sel.map(p => p.id) });
    },
  },
  mount(el, ctx) {
    const rem = el.querySelector('[data-remember]'), warn = el.querySelector('[data-remwarn]');
    rem.checked = getSetting('sig.remember', false); warn.hidden = !rem.checked;
    rem.onchange = () => { setSetting('sig.remember', rem.checked); warn.hidden = !rem.checked; ctx.update(() => {}); };
    const file = el.querySelector('[data-sigfile]');
    file.onchange = async () => {
      const f = file.files[0]; file.value = ''; if (!f) return;
      await ctx.run(t('sign.busy'), async () => { await addSignatureFromFile(f); ctx.toast(t('sign.ok')); });
    };
    el.querySelector('[data-lib]').addEventListener('click', e => {
      const item = e.target.closest('[data-sig]'); if (!item) return;
      if (e.target.closest('[data-rm]')) removeSignature(item.dataset.sig);
      else ctx.update(s => { s.activeSig = item.dataset.sig; });
    });
    let timer = null;
    el.querySelector('[data-params]').addEventListener('input', e => {
      const k = e.target.dataset.p; if (!k || !ctx.store.activeSig) return;
      const v = k === 'color' ? e.target.value : +e.target.value;
      clearTimeout(timer);
      timer = setTimeout(() => { try { reprocess(ctx.store.activeSig, { [k]: v }); } catch (err) { ctx.toast(err.message, 4000); } }, 120);
    });
    const render = s => {
      const sigs = [...s.signatures.values()].filter(g => !g.hidden), act = s.signatures.get(s.activeSig);
      el.querySelector('[data-lib]').innerHTML = sigs.map(g => `
        <div class="sigitem${g.id === s.activeSig ? ' on' : ''}" data-sig="${g.id}" title="${ctx.esc(g.name)}">
          <img src="${g.url}" alt=""><button data-rm title="${ctx.esc(t('sign.remove'))}">✕</button></div>`).join('');
      el.querySelector('[data-params]').hidden = !act;
      if (act) {
        el.querySelector('[data-prev]').innerHTML = `<img src="${act.url}" alt="${ctx.esc(t('sign.preview'))}">`;
        for (const k of ['sens', 'bold', 'color']) { const inp = el.querySelector(`[data-p="${k}"]`); if (document.activeElement !== inp) inp.value = act.params[k]; }
      }
    };
    render(ctx.store);
    return subscribe(render); // panel gọi để huỷ đăng ký khi dựng lại (đổi ngôn ngữ)
  },
};
