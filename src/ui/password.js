// Hộp thoại nhập mật khẩu khi mở PDF có khoá mở (user password). Mật khẩu chỉ dùng một lần trong RAM, không lưu lại.
import { t } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { openSheet } from './sheet.js';

export function askPassword(fileName, wrong = false) {
  return new Promise(resolve => {
    let settled = false;
    const done = val => { if (settled) return; settled = true; resolve(val); };
    const sh = openSheet({
      title: t('pw.title'),
      onClose: () => done(null),
      html: `<form class="pw-form" data-form>
        <p>${esc(t('pw.desc', { name: fileName || 'PDF' }))}</p>
        ${wrong ? `<p class="hint warn" data-wrong>${esc(t('pw.wrong'))}</p>` : ''}
        <div class="row">
          <input type="password" data-pw autocomplete="off" placeholder="${esc(t('pw.ph'))}">
          <button type="button" data-eye title="${esc(t('pw.show'))}" aria-pressed="false">👁</button>
        </div>
        <p class="hint">${esc(t('pw.privacy'))}</p>
        <div class="sheet-foot">
          <button type="button" data-close>${esc(t('ed.cancel'))}</button>
          <span class="grow"></span>
          <button type="submit" class="primary">${esc(t('pw.open'))}</button>
        </div>
      </form>`,
    });
    const inp = sh.$('[data-pw]'), eye = sh.$('[data-eye]');
    eye.onclick = () => {
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      eye.setAttribute('aria-pressed', String(show));
      inp.focus();
    };
    sh.$('[data-form]').addEventListener('submit', e => {
      e.preventDefault();
      done(inp.value);
      sh.close();
    });
    setTimeout(() => inp.focus(), 0);
  });
}
