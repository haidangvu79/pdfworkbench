import { subscribe } from '../core/store.js';
import { t, onLangChange } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { actions, keyCombo } from './actions.js';

const btn = a => {
  const label = t(a.label), title = t(a.title || a.label);
  return `<button data-act="${a.id}"${a.primary ? ' class="primary"' : ''} title="${esc(title)}${a.keys ? ` (${a.keys[0]})` : ''}" aria-label="${esc(label)}">`
    + `<span aria-hidden="true">${a.icon || ''}</span>${a.iconOnly ? '' : `<span class="lbl">${esc(label)}</span>`}</button>`
    + (a.sepAfter ? '<span class="sep"></span>' : '');
};
const byId = Object.fromEntries(actions.map(a => [a.id, a]));
const refresh = () => document.querySelectorAll('[data-act]').forEach(b => { b.disabled = !byId[b.dataset.act].enabled(); });

function render() {
  document.getElementById('actions').innerHTML = actions.filter(a => !a.end).map(btn).join('');
  document.getElementById('actionsEnd').innerHTML = actions.filter(a => a.end).map(btn).join('');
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
