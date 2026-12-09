import { subscribe } from '../core/store.js';
import { t, onLangChange } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { icon } from './icons.js';
import { actions, keyCombo } from './actions.js';

const btn = a => {
  const label = t(a.label), title = t(a.title || a.label);
  const cls = [a.primary && 'primary', a.wideLabel && 'wl', a.wideLabel === 'always' && 'wl-always'].filter(Boolean).join(' ');
  return `<button data-act="${a.id}"${cls ? ` class="${cls}"` : ''} title="${esc(title)}${a.keys ? ` (${a.keys[0]})` : ''}" aria-label="${esc(label)}">`
    + `${icon(a.svg)}${a.wideLabel ? `<span class="lbl">${esc(label)}</span>` : ''}</button>`;
};
/** Các nút liền nhau thành từng cụm (ngắt ở sepAfter) */
const groups = list => list.reduce((g, a) => { g[g.length - 1].push(a); if (a.sepAfter) g.push([]); return g; }, [[]]).filter(x => x.length);
const html = list => groups(list).map(g => `<div class="seg">${g.map(btn).join('')}</div>`).join('');
const byId = Object.fromEntries(actions.map(a => [a.id, a]));
const refresh = () => {
  document.querySelectorAll('[data-act]').forEach(b => {
    const a = byId[b.dataset.act]; if (!a) return;
    const on = a.enabled();
    b.disabled = !on;
    if (a.hideWhenOff) b.hidden = !on;
  });
  const v = document.querySelector('#modeSwitch [data-mode=view]'); if (v) v.disabled = !byId.view.enabled();
};

const onBar = a => !a.noButton && !a.menu;

/** Công tắc Xem | Chỉnh sửa — cùng một chỗ ở bàn trang và ở trình xem (viewer.js dùng lại) */
export const modeSwitchHtml = cur => `<div class="mode-sw" role="group" aria-label="${esc(t('mode.label'))}">`
  + ['view', 'edit'].map(m => `<button type="button" data-mode="${m}" aria-pressed="${m === cur}" title="${esc(t('mode.' + m + '.t'))}">${icon(m === 'view' ? 'view' : 'edit')}<span>${esc(t('mode.' + m))}</span></button>`).join('')
  + '</div>';

function render() {
  document.getElementById('modeSwitch').innerHTML = modeSwitchHtml('edit');
  document.getElementById('actions').innerHTML = html(actions.filter(a => onBar(a) && !a.end));
  document.getElementById('actionsEnd').innerHTML = html(actions.filter(a => onBar(a) && a.end));
  // menu "⋯": việc ít dùng + ngôn ngữ (ô chọn ngôn ngữ có sẵn trong trang, chỉ chuyển vào menu)
  const menu = document.getElementById('moreMenu'), lang = document.getElementById('lang');
  menu.innerHTML = actions.filter(a => a.menu).map(a => `<button type="button" role="menuitem" data-act="${a.id}">${icon(a.svg)}<span>${esc(t(a.label))}</span></button>`).join('')
    + `<label class="more-lang">${esc(t('lang.label'))}</label>`;
  menu.querySelector('.more-lang').appendChild(lang);
  refresh();
}
const setMenu = open => {
  document.getElementById('moreMenu').hidden = !open;
  document.getElementById('bMore').setAttribute('aria-expanded', open);
};

export function mountToolbar() {
  for (const id of ['actions', 'actionsEnd', 'moreMenu']) document.getElementById(id).addEventListener('click', e => {
    const a = byId[e.target.closest('button')?.dataset.act]; if (!a) return;
    if (id === 'moreMenu') setMenu(false);
    if (a.enabled()) a.run();
  });
  document.getElementById('modeSwitch').addEventListener('click', e => {
    if (e.target.closest('[data-mode=view]') && byId.view.enabled()) byId.view.run();
  });
  document.getElementById('bMore').addEventListener('click', e => { e.stopPropagation(); setMenu(document.getElementById('moreMenu').hidden); });
  document.addEventListener('click', e => { if (!e.target.closest('#moreMenu')) setMenu(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });
  subscribe(refresh);
  onLangChange(render);
  render();

  document.addEventListener('keydown', e => {
    if (document.body.dataset.modal || e.target.matches('input, select, textarea')) return;
    const combo = keyCombo(e), a = actions.find(x => x.keys?.includes(combo));
    if (a && a.enabled()) { e.preventDefault(); a.run(); }
  });
}
