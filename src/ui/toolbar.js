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
const refresh = () => document.querySelectorAll('[data-act]').forEach(b => {
  const a = byId[b.dataset.act], on = a.enabled();
  b.disabled = !on;
  if (a.hideWhenOff) b.hidden = !on;
});

function render() {
  document.getElementById('actions').innerHTML = html(actions.filter(a => !a.end));
  document.getElementById('actionsEnd').innerHTML = html(actions.filter(a => a.end));
  refresh();
}

export function mountToolbar() {
  for (const id of ['actions', 'actionsEnd']) document.getElementById(id).addEventListener('click', e => {
    const a = byId[e.target.closest('button')?.dataset.act]; if (a?.enabled()) a.run();
  });
  subscribe(refresh);
  onLangChange(render);
  render();

  document.addEventListener('keydown', e => {
    if (document.body.dataset.modal || e.target.matches('input, select, textarea')) return;
    const combo = keyCombo(e), a = actions.find(x => x.keys?.includes(combo));
    if (a && a.enabled()) { e.preventDefault(); a.run(); }
  });
}
