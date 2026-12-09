// Giao diện điện thoại: bảng công cụ thành ngăn kéo trượt từ dưới lên, mở bằng nút nổi.
import { t, onLangChange } from '../core/i18n.js';
import { subscribe, store } from '../core/store.js';
import { saveAllPdf } from './save-all.js';

export function mountMobile() {
  const fab = document.createElement('button');
  fab.id = 'fab'; fab.className = 'primary fab'; fab.type = 'button';
  const back = document.createElement('div'); back.id = 'drawerBack';
  const save = document.createElement('button');
  save.id = 'fabSave'; save.className = 'fab fab-save'; save.type = 'button'; save.onclick = saveAllPdf;
  document.body.append(back, fab, save);

  const label = () => {
    save.innerHTML = `⤓ <span>${t('act.save')}</span>`; save.hidden = !store.pages.length;
    fab.innerHTML = `☰ <span>${t('ui.tools')}</span>${store.sel.size ? `<em>${store.sel.size}</em>` : ''}`;
  };
  const set = open => {
    document.body.classList.toggle('drawer-open', open);
    fab.setAttribute('aria-expanded', open);
  };
  fab.onclick = () => set(!document.body.classList.contains('drawer-open'));
  back.onclick = () => set(false);
  // mở hộp thoại (ký tên…) thì đóng ngăn kéo
  new MutationObserver(() => { if (document.body.dataset.modal) set(false); }).observe(document.body, { attributes: true, attributeFilter: ['data-modal'] });
  subscribe(label); onLangChange(label); label();
}
