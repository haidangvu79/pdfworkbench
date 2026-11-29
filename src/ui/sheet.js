// Hộp thoại toàn màn hình dùng chung cho các tool cần không gian (đặt chữ ký, vẽ chữ ký…).
// Có thể mở chồng nhau (vd: đang đặt chữ ký thì mở bảng vẽ chữ ký): Esc chỉ đóng cái trên cùng.
import { esc } from '../core/util.js';
import { t } from '../core/i18n.js';

const stack = [];
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && stack.length) { e.stopPropagation(); stack[stack.length - 1].close(); }
}, true);

export function openSheet({ title, html, wide = false, onClose }) {
  const back = document.createElement('div');
  back.className = 'sheet-back';
  back.innerHTML = `<div class="sheet${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="sheet-head"><h2>${esc(title)}</h2><button class="x" data-close title="${esc(t('sheet.close'))}">✕</button></div>
    <div class="sheet-body">${html}</div></div>`;
  document.body.appendChild(back);
  const api = {
    el: back,
    $: sel => back.querySelector(sel), $$: sel => [...back.querySelectorAll(sel)],
    close() {
      const i = stack.indexOf(api); if (i < 0) return;
      stack.splice(i, 1); back.remove();
      if (!stack.length) delete document.body.dataset.modal;
      onClose?.();
    },
  };
  stack.push(api);
  document.body.dataset.modal = '1'; // các phím tắt toàn cục tạm nghỉ
  back.addEventListener('click', e => { if (e.target === back || e.target.closest('[data-close]')) api.close(); });
  return api;
}
