// Tự lưu ra FILE: chọn 1 file PDF trên máy một lần, sau đó mỗi lần sửa xong (ngừng tay vài giây) app ghi
// đè bản mới nhất vào đúng file đó — quên lưu, tắt nhầm, mất điện thì file trên máy vẫn là bản gần nhất.
// Dùng File System Access API: có trên Chrome / Edge / Opera máy tính (cả khi mở file .html từ máy).
// Safari, Firefox, điện thoại chưa có -> báo rõ; công việc vẫn được tự lưu trong Lịch sử (IndexedDB) như trước.
// Liên kết "phiên làm việc -> file" được nhớ (IndexedDB): mở lại phiên từ Lịch sử thì app đề nghị tiếp tục
// tự lưu vào file cũ (trình duyệt bắt bấm 1 lần để cấp lại quyền ghi).
import { store, subscribe } from '../core/store.js';
import { buildPdf, outName } from '../core/output.js';
import { session } from '../core/history.js';
import { t, onLangChange } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { toast } from './feedback.js';
import { icon } from './icons.js';

export const autoFileSupported = () => typeof window.showSaveFilePicker === 'function';

const st = { handle: null, name: '', busy: false, dirty: false, at: null, err: null, lastMs: 0, print: '', resume: null, linkedId: null };
let timer = null;
const fingerprint = () => JSON.stringify(store.pages) + '|' + [...store.signatures.values()].map(s => s.v || 0).join(',');

// ---------- nhớ file của từng phiên ----------
let dbp = null;
const db = () => (dbp ??= new Promise((ok, no) => {
  const r = indexedDB.open('pdf-workbench-files', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('h');
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
}));
async function kv(mode, fn) {
  const d = await db();
  return new Promise((ok, no) => { const tx = d.transaction('h', mode), q = fn(tx.objectStore('h')); tx.oncomplete = () => ok(q?.result); tx.onerror = () => no(tx.error); });
}
const remember = () => { if (st.handle && session.id && st.linkedId !== session.id) { st.linkedId = session.id; kv('readwrite', s => s.put(st.handle, session.id)).catch(() => {}); } };
const forget = id => id && kv('readwrite', s => s.delete(id)).catch(() => {});

// ---------- ghi ----------
async function writeNow() {
  timer = null;
  if (!st.handle || !store.pages.length) return;
  if (st.busy) { st.dirty = true; return; }
  st.busy = true; st.dirty = false; render();
  const t0 = performance.now(), print = fingerprint();
  try {
    if (await st.handle.queryPermission?.({ mode: 'readwrite' }) === 'prompt') throw new Error(t('af.needPerm'));
    const bytes = await buildPdf(store.pages);
    const w = await st.handle.createWritable();
    await w.write(bytes); await w.close();
    st.at = new Date(); st.err = null; st.print = print;
    remember();
  } catch (e) { st.err = e?.message || String(e); console.warn('autofile', e); }
  finally {
    st.busy = false; st.lastMs = performance.now() - t0; render();
    if (st.dirty || (st.handle && fingerprint() !== st.print && !st.err)) schedule();
  }
}
/** chờ ngừng tay rồi mới ghi (tài liệu nặng: chờ lâu hơn, để máy không bận liên tục) */
function schedule() {
  clearTimeout(timer);
  if (st.handle) timer = setTimeout(writeNow, Math.min(20000, Math.max(2500, st.lastMs * 2)));
}

export async function startAutoFile() {
  if (!autoFileSupported()) { toast(t('af.unsupported'), 9000); return; }
  if (!store.pages.length) return;
  let h;
  try {
    h = await window.showSaveFilePicker({ suggestedName: outName(store.pages), types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }] });
  } catch (e) { if (e?.name !== 'AbortError') toast(t('err.prefix') + e.message, 6000); return; }
  st.handle = h; st.name = h.name; st.err = null; st.resume = null; st.linkedId = null; st.print = '';
  remember();
  toast(t('af.on', { name: h.name }), 5000);
  await writeNow();
}
export function stopAutoFile(quiet) {
  clearTimeout(timer); timer = null;
  if (st.handle && !quiet) { toast(t('af.off')); forget(session.id); } // tắt hẳn: quên file của phiên này
  Object.assign(st, { handle: null, name: '', at: null, err: null, linkedId: null });
  render();
}
export const autoFileOn = () => !!st.handle;
export const toggleAutoFile = () => (st.handle ? stopAutoFile() : startAutoFile());

/** phiên vừa được mở lại từ Lịch sử: có file tự lưu cũ không */
async function checkResume() {
  if (st.handle || !session.id || !autoFileSupported()) return;
  let h; try { h = await kv('readonly', s => s.get(session.id)); } catch { return; }
  if (!h || st.handle) return;
  const perm = await h.queryPermission?.({ mode: 'readwrite' }).catch(() => 'prompt');
  if (perm === 'granted') { st.handle = h; st.name = h.name; st.linkedId = session.id; st.print = fingerprint(); render(); }
  else { st.resume = h; render(); }
}
async function resume() {
  const h = st.resume; if (!h) return;
  try {
    if (await h.requestPermission({ mode: 'readwrite' }) !== 'granted') return;
    st.handle = h; st.name = h.name; st.resume = null; st.linkedId = session.id; st.print = '';
    toast(t('af.on', { name: h.name }), 4000);
    await writeNow();
  } catch (e) { toast(t('err.prefix') + e.message, 6000); }
}

// ---------- hiển thị (nút nhỏ trên thanh trên cùng) ----------
let el = null;
const hhmm = d => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
function render() {
  if (!el) return;
  if (st.resume && !st.handle) {
    el.hidden = false; el.className = 'af resume';
    el.innerHTML = `${icon('save')}<span>${esc(t('af.resume', { name: st.resume.name }))}</span>`;
    el.title = t('af.resume.t');
    return;
  }
  el.hidden = !st.handle;
  if (!st.handle) return;
  const state = st.err ? 'err' : st.busy || timer ? 'busy' : 'ok';
  el.className = 'af ' + state;
  const txt = st.err ? t('af.err') : st.busy ? t('af.saving') : st.at ? t('af.saved', { time: hhmm(st.at) }) : t('af.waiting');
  el.innerHTML = `${icon('save')}<span class="af-name">${esc(st.name)}</span><span class="af-st">${esc(txt)}</span>`;
  el.title = (st.err ? st.err + '\n' : '') + t('af.title', { name: st.name });
}

export function mountAutoFile() {
  el = document.getElementById('autofile'); if (!el) return;
  el.addEventListener('click', () => {
    if (st.resume && !st.handle) { resume(); return; }
    if (st.err && st.handle) { st.err = null; writeNow(); return; }
    toast(t('af.title', { name: st.name }) + ' ' + t('af.howOff'), 6000);
  });
  let lastSession = session.id;
  subscribe(() => {
    if (session.id !== lastSession) { lastSession = session.id; if (st.handle && st.linkedId && st.linkedId !== session.id) stopAutoFile(true); checkResume(); }
    if (!store.pages.length) { if (st.handle) stopAutoFile(true); st.resume = null; render(); return; }
    remember();
    if (st.handle && fingerprint() !== st.print) { schedule(); render(); }
  });
  // phiên mới được mở lại từ Lịch sử (session.id đổi sau khi mở): kiểm tra định kỳ nhẹ
  setInterval(() => { if (session.id !== lastSession) { lastSession = session.id; checkResume(); } }, 1500);
  onLangChange(render);
}
