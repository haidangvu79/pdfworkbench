// Giao diện lịch sử phiên: tự lưu, "Phiên gần đây" ở màn hình đầu, hộp thoại quản lý.
import { store, subscribe, getSetting, setSetting } from '../core/store.js';
import { t, onLangChange, getLang } from '../core/i18n.js';
import { esc, fmtSize } from '../core/util.js';
import {
  historyAvailable, session, saveSession, listSessions, openSession, deleteSession, renameSession,
  clearAll, purgeOld, storageInfo, newSession, saveLibrary, loadLibrary,
} from '../core/history.js';
import { restoreSignature } from '../core/signature.js';
import { openSheet } from './sheet.js';
import { run, toast } from './feedback.js';

const fmtDate = ms => new Date(ms).toLocaleString({ vi: 'vi-VN', fr: 'fr-FR' }[getLang()] || 'en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export async function mountHistory() {
  if (!(await historyAvailable())) return;
  await purgeOld().catch(() => {});

  // nạp thư viện chữ ký đã nhớ (nếu người dùng bật)
  try { for (const item of await loadLibrary()) await restoreSignature(item); } catch (e) { console.warn(e); }

  // xin trình duyệt giữ dữ liệu lâu dài (không tự xoá khi máy thiếu chỗ / lâu không mở)
  if (getSetting('hist.on', true)) navigator.storage?.persist?.().catch(() => {});
  // tự lưu: chờ 0,7 s sau thay đổi cuối; rời trang / ẩn app thì lưu ngay
  let timer;
  const later = () => { clearTimeout(timer); timer = setTimeout(() => saveSession().catch(console.warn), 700); };
  subscribe(later);
  const now = () => { clearTimeout(timer); saveSession().catch(() => {}); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') now(); });
  addEventListener('pagehide', now);

  // thư viện chữ ký thay đổi -> lưu lại (chỉ khi bật nhớ)
  let libPrint = '', libTimer;
  subscribe(s => {
    const p = [...s.signatures.values()].filter(g => !g.hidden && g.kind !== 'text').map(g => g.id + ':' + (g.v || 0)).join(',') + getSetting('sig.remember', false);
    if (p !== libPrint) { libPrint = p; clearTimeout(libTimer); libTimer = setTimeout(() => saveLibrary().catch(console.warn), 800); }
  });

  // "Phiên gần đây" trên màn hình trống
  const box = document.createElement('div'); box.id = 'recent';
  document.querySelector('#empty > div').appendChild(box);
  let shownEmpty = null;
  const renderRecent = async () => {
    const list = getSetting('hist.on', true) ? (await listSessions()).slice(0, 4) : [];
    box.innerHTML = list.length ? `<h3>${t('hist.recent')}</h3>
      <div class="recent-list">${list.map(s => `<button class="recent" data-open="${s.id}">
        ${s.thumb ? `<img src="${s.thumb}" alt="">` : '<span class="ph"></span>'}
        <span><b>${esc(s.name)}</b><small>${fmtDate(s.updated)} · ${t('stat.pages', { n: s.pageCount })}</small></span></button>`).join('')}</div>
      <button class="link" data-all>${t('hist.seeAll')}</button>` : '';
  };
  box.addEventListener('click', e => {
    const id = e.target.closest('[data-open]')?.dataset.open;
    if (id) return doOpen(id);
    if (e.target.closest('[data-all]')) openHistory();
  });
  subscribe(s => { const empty = !s.pages.length; if (empty !== shownEmpty) { shownEmpty = empty; if (empty) renderRecent(); } });
  onLangChange(() => { if (!store.pages.length) renderRecent(); });
  renderRecent();
}

async function doOpen(id) {
  await saveSession().catch(() => {});
  await run(t('hist.opening'), async () => { await openSession(id); toast(t('hist.opened')); });
}

/** Bàn bị xoá hết -> lần thêm file tới là một phiên mới. */
export function startNewSession() { newSession(); }

/** Có nên nhắc quyền riêng tư khi che thông tin (Lịch sử đang tự lưu và chưa ở chế độ riêng tư). */
export async function shouldWarnRedactHistory() {
  return !session.private && !!getSetting('hist.on', true) && await historyAvailable();
}

/** Chuyển phiên hiện tại sang Phiên riêng tư và xoá bản gốc đã tự lưu (nếu có) khỏi IndexedDB. */
export async function makeSessionPrivate() {
  if (session.id) await deleteSession(session.id).catch(() => {});
  session.private = true;
  toast(t('hist.privOn'));
}

export async function openHistory() {
  if (!(await historyAvailable())) { toast(t('hist.unavailable'), 6000); return; }
  await saveSession().catch(() => {});
  const sh = openSheet({ title: t('hist.title'), html: `
    <div class="hist">
      <label class="chk"><input type="checkbox" data-on> ${t('hist.autosave')}</label>
      <div class="row">
        <label class="f">${t('hist.keep')}<select data-days>
          <option value="7">${t('hist.d', { n: 7 })}</option><option value="30">${t('hist.d', { n: 30 })}</option>
          <option value="90">${t('hist.d', { n: 90 })}</option><option value="0">${t('hist.forever')}</option></select></label>
      </div>
      <label class="chk" data-privrow><input type="checkbox" data-private> ${t('hist.private')}</label>
      <p class="hint">${t('hist.privacy')}</p>
      <p class="hint" data-usage></p>
      <div class="hist-list" data-list></div>
      <div class="sheet-foot"><button data-clear>🗑 ${t('hist.clearAll')}</button><span class="grow"></span><button data-close>${t('sheet.close').replace(/\s*\(.*\)/, '')}</button></div>
    </div>` });
  const $ = q => sh.$(q);
  $('[data-on]').checked = getSetting('hist.on', true);
  $('[data-days]').value = String(getSetting('hist.days', 30));
  $('[data-private]').checked = session.private;
  $('[data-privrow]').hidden = !store.pages.length;

  const render = async () => {
    const [list, info] = await Promise.all([listSessions(), storageInfo()]);
    $('[data-usage]').textContent = t('hist.usage', { n: info.count, size: fmtSize(info.used) });
    $('[data-list]').innerHTML = list.length ? list.map(s => `<div class="hist-item${s.id === session.id ? ' cur' : ''}" data-id="${s.id}">
        ${s.thumb ? `<img src="${s.thumb}" alt="">` : '<span class="ph"></span>'}
        <div class="hist-meta"><b data-name>${esc(s.name)}</b>${s.id === session.id ? `<em>${t('hist.current')}</em>` : ''}
          <small>${fmtDate(s.updated)} · ${t('stat.pages', { n: s.pageCount })} · ${fmtSize(s.size || 0)}</small></div>
        <div class="hist-btns">${s.id !== session.id ? `<button class="primary" data-act="open">${t('hist.open')}</button>` : ''}
          <button data-act="rename" title="${t('hist.rename')}">✎</button><button data-act="del" title="${t('hist.delete')}">🗑</button></div>
      </div>`).join('') : `<p class="hint">${t('hist.empty')}</p>`;
  };

  $('[data-list]').addEventListener('click', async e => {
    const item = e.target.closest('.hist-item'), act = e.target.closest('[data-act]')?.dataset.act; if (!item || !act) return;
    const id = item.dataset.id;
    if (act === 'open') { sh.close(); await doOpen(id); }
    else if (act === 'del') { await deleteSession(id); render(); }
    else if (act === 'rename') {
      const b = item.querySelector('[data-name]'), inp = document.createElement('input');
      inp.type = 'text'; inp.value = b.textContent; b.replaceWith(inp); inp.focus(); inp.select();
      const done = async () => { const v = inp.value.trim(); if (v) await renameSession(id, v); render(); };
      inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); inp.blur(); } });
      inp.addEventListener('blur', done, { once: true });
    }
  });
  $('[data-on]').onchange = e => { setSetting('hist.on', e.target.checked); if (e.target.checked) saveSession().then(render); };
  $('[data-days]').onchange = async e => { setSetting('hist.days', +e.target.value); await purgeOld(); render(); };
  $('[data-private]').onchange = async e => {
    if (e.target.checked) { if (session.id) await deleteSession(session.id); session.private = true; toast(t('hist.privOn')); }
    else { session.private = false; session.lastPrint = ''; await saveSession(); }
    render();
  };
  let armed = false;
  $('[data-clear]').onclick = async () => {
    if (!armed) { armed = true; $('[data-clear]').textContent = '⚠ ' + t('hist.confirm'); setTimeout(() => { armed = false; $('[data-clear]').textContent = '🗑 ' + t('hist.clearAll'); }, 4000); return; }
    await clearAll(); armed = false; $('[data-clear]').textContent = '🗑 ' + t('hist.clearAll'); toast(t('hist.cleared')); render();
  };
  render();
}
