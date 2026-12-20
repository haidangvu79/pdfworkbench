// Đặt mật khẩu bảo vệ file PDF khi xuất (AES-128, không bao giờ lưu mật khẩu vào máy).
import { t } from '../core/i18n.js';
import { encryptPdf } from '../core/encrypt.js';

export default {
  id: 'protect', icon: '🔒',
  group: 'group.export',
  defaults: {},
  view: () => `
    <label class="f">${t('protect.pw')}<input data-pw type="password" autocomplete="new-password" placeholder="${t('protect.pw.ph')}"></label>
    <label class="f">${t('protect.pw2')}<input data-pw2 type="password" autocomplete="new-password" placeholder="${t('protect.pw2.ph')}"></label>
    <label class="chk"><input type="checkbox" data-showpw><span>${t('protect.show')}</span></label>
    <label class="chk"><input type="checkbox" data-print checked><span>${t('protect.print')}</span></label>
    <label class="chk"><input type="checkbox" data-copy checked><span>${t('protect.copy')}</span></label>
    <button class="primary" data-action="go" data-needs="pages">${t('protect.go')}</button>
    <p class="hint">${t('protect.hint')}</p>`,
  mount(el) {
    const pw = el.querySelector('[data-pw]'), pw2 = el.querySelector('[data-pw2]');
    el.querySelector('[data-showpw]').onchange = e => {
      const type = e.target.checked ? 'text' : 'password';
      pw.type = type; pw2.type = type;
    };
  },
  actions: {
    async go(ctx, _o, el) {
      const pwEl = el.querySelector('[data-pw]'), pw2El = el.querySelector('[data-pw2]');
      const pw = pwEl?.value || '', pw2 = pw2El?.value || '';
      if (!pw) { ctx.toast(t('protect.e.empty'), 4000); pwEl?.focus(); return; }
      if (pw !== pw2) { ctx.toast(t('protect.e.mismatch'), 4000); pw2El?.focus(); return; }
      const allowPrint = !!el.querySelector('[data-print]')?.checked;
      const allowCopy = !!el.querySelector('[data-copy]')?.checked;
      const name = ctx.outName(ctx.store.pages, '-protected');
      await ctx.run(t('protect.busy'), async () => {
        const raw = await ctx.buildPdf(ctx.store.pages);
        const enc = await encryptPdf(raw, { userPassword: pw, allowPrint, allowCopy });
        ctx.download(enc, name, 'application/pdf');
        pwEl.value = ''; pw2El.value = '';
        ctx.toast(t('protect.done', { name }), 5000);
      });
    },
  },
};
