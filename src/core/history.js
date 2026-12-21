// Lịch sử phiên làm việc — lưu NGAY TRÊN MÁY (IndexedDB của trình duyệt), không gửi đi đâu.
//   sessions : { id, name, created, updated, pages, sources(meta), sigs(ảnh lớp phủ), ocr, thumb, size }
//   blobs    : "<phiên>/<nguồn>" -> bytes của file gốc (ghi 1 lần cho mỗi nguồn)
//   library  : thư viện chữ ký (chỉ khi người dùng bật "Nhớ chữ ký trên máy này")
import { releaseSource, releaseUnused } from './release.js';
import { store, update, resetHistory, getSetting, newSourceId, newPageId } from './store.js';
import { openPdfWithPassword } from './pdfjs.js';
import { ocrCache } from './textlayer.js';

const DB = 'pdf-workbench', VER = 1;
let dbp = null;

function db() {
  dbp ??= new Promise((ok, no) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('sessions', { keyPath: 'id' });
      d.createObjectStore('blobs');
      d.createObjectStore('library', { keyPath: 'id' });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  return dbp;
}
async function run(names, mode, fn) {
  const d = await db();
  return new Promise((ok, no) => {
    const t = d.transaction(names, mode), out = fn(...[names].flat().map(n => t.objectStore(n)));
    t.oncomplete = () => ok(out?.result !== undefined ? out.result : out);
    t.onerror = () => no(t.error); t.onabort = () => no(t.error);
  });
}

let available = null;
/** Trình duyệt có cho lưu không (iframe sandbox, chế độ ẩn danh cũ… có thể chặn). */
export async function historyAvailable() {
  if (available !== null) return available;
  try { if (!('indexedDB' in globalThis)) throw 0; await db(); available = true; } catch { available = false; }
  return available;
}

// ---------- phiên hiện tại ----------
export const session = { id: null, private: false, lastPrint: '' };

const fingerprint = () => JSON.stringify(store.pages) + '|' + [...store.signatures.values()].map(s => s.v || 0).join(',') + '|' + ocrCache.size;

function sessionName() {
  const names = [...new Set(store.pages.map(p => store.sources.get(p.src)).filter(s => s && s.kind !== 'blank').map(s => s.name.replace(/\.[a-z0-9]{2,5}$/i, '')))];
  return names.length ? names[0] + (names.length > 1 ? ` +${names.length - 1}` : '') : '—';
}

async function makeThumb() {
  try {
    const { pageToCanvas } = await import('./output.js');
    const c = await pageToCanvas(store.pages[0], 24), k = Math.min(1, 160 / Math.max(c.width, c.height));
    const t = document.createElement('canvas'); t.width = Math.round(c.width * k); t.height = Math.round(c.height * k);
    t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
    return t.toDataURL('image/jpeg', .75);
  } catch { return ''; }
}

let saving = Promise.resolve();

/** Save the current session (serialized so callers wait for any in-flight autosave). */
export function saveSession() {
  const task = async () => {
    if (session.private || !getSetting('hist.on', true) || !store.pages.length || !(await historyAvailable())) return;
    const print = fingerprint(); if (print === session.lastPrint) return;
    const now = Date.now();
    if (!session.id) { session.id = 's' + now.toString(36) + Math.random().toString(36).slice(2, 6); session.created = now; session.name = null; }
    const id = session.id;
    const used = new Set(store.pages.map(p => p.src)), sources = {}, newBlobs = [];
    let size = 0;
    for (const sid of used) {
      const s = store.sources.get(sid); if (!s) continue;
      const { js, url, bytes, blobKey, ...meta } = s;
      if (bytes) {
        size += bytes.length;
        // mỗi file gốc chỉ ghi vào kho 1 lần; khoá lưu kèm trong phiên
        const key = (!blobKey || !blobKey.startsWith(id + '/')) ? `${id}/${sid}` : blobKey;
        if (key !== blobKey) newBlobs.push([s, key, bytes]);
        meta.blob = key;
      }
      sources[sid] = meta;
    }
    const sigIds = new Set(store.pages.flatMap(p => (p.ov || []).map(o => o.sig))), sigs = {};
    for (const gid of sigIds) { const g = store.signatures.get(gid); if (g) { sigs[gid] = { id: gid, url: g.url, aspect: g.aspect, kind: g.kind || 'sig', params: g.params, name: g.name || '', text: g.text, style: g.style }; size += g.url.length * .75; } }
    const ocr = {};
    for (const p of store.pages) { const k = p.src + ':' + p.idx; if (ocrCache.has(k)) ocr[k] = ocrCache.get(k); }
    const rec = { id, name: session.name || sessionName(), created: session.created || now, updated: now, pages: store.pages, sources, sigs, ocr, size, pageCount: store.pages.length, thumb: await makeThumb() };
    const keep = new Set(Object.values(sources).map(m => m.blob).filter(Boolean));
    await run(['sessions', 'blobs'], 'readwrite', (ss, bs) => {
      const prev = ss.get(id);
      prev.onsuccess = () => { // file không còn dùng trong phiên -> xoá khỏi kho
        for (const m of Object.values(prev.result?.sources || {})) if (m.blob && !keep.has(m.blob)) bs.delete(m.blob);
        ss.put(rec);
        for (const [, k, b] of newBlobs) bs.put(b, k);
      };
    });
    for (const [s, k] of newBlobs) s.blobKey = k;
    if (session.id === id) session.lastPrint = print;
  };
  const next = saving.then(task, task);
  saving = next.catch(() => {});
  return next;
}

/** Bắt đầu phiên mới (bàn trống). Phiên cũ vẫn nằm trong lịch sử. */
export function newSession() { Object.assign(session, { id: null, created: null, name: null, lastPrint: '', private: false }); }

export async function listSessions() {
  if (!(await historyAvailable())) return [];
  const all = await run('sessions', 'readonly', s => s.getAll());
  return all.map(({ pages, sources, sigs, ocr, ...meta }) => meta).sort((a, b) => b.updated - a.updated);
}

export async function renameSession(id, name) {
  await run('sessions', 'readwrite', s => { const r = s.get(id); r.onsuccess = () => { if (r.result) s.put({ ...r.result, name }); }; });
  if (session.id === id) session.name = name;
}

export async function deleteSession(id) {
  const rec = await run('sessions', 'readonly', s => s.get(id));
  await run(['sessions', 'blobs'], 'readwrite', (ss, bs) => {
    ss.delete(id);
    for (const [sid, m] of Object.entries(rec?.sources || {})) bs.delete(m.blob || `${id}/${sid}`);
  });
  if (session.id === id) newSession();
}

export async function clearAll() {
  await run(['sessions', 'blobs'], 'readwrite', (ss, bs) => { ss.clear(); bs.clear(); });
  newSession();
}

/** Xoá phiên cũ hơn số ngày cài đặt (0 = giữ mãi). */
export async function purgeOld() {
  const days = +getSetting('hist.days', 30);
  if (!days || !(await historyAvailable())) return 0;
  const limit = Date.now() - days * 864e5, old = (await listSessions()).filter(s => s.updated < limit);
  for (const s of old) await deleteSession(s.id);
  return old.length;
}

/** Mở lại một phiên: thay toàn bộ bàn làm việc. */
export async function openSession(id) {
  const rec = await run('sessions', 'readonly', s => s.get(id));
  if (!rec) throw new Error('missing');
  const blobs = {};
  await run('blobs', 'readonly', bs => { for (const [sid, m] of Object.entries(rec.sources)) { if (!m.blob) continue; const r = bs.get(m.blob); r.onsuccess = () => { blobs[sid] = r.result; }; } });

  const srcMap = {}, sigMap = {}, sources = new Map();
  for (const [oldId, meta] of Object.entries(rec.sources)) {
    const nid = newSourceId(), bytes = blobs[oldId], { blob, ...rest } = meta, s = { ...rest, blobKey: blob };
    if (meta.kind !== 'blank' && !bytes) continue; // file gốc bị mất khỏi kho: bỏ qua
    if (meta.kind === 'xfa') { s.bytes = bytes; s.js = (await openPdfWithPassword(bytes, meta.name || '', { enableXfa: true })).doc; }
    else if (meta.kind === 'pdf') { s.bytes = bytes; s.js = (await openPdfWithPassword(bytes, meta.name || '')).doc; }
    else if (meta.kind === 'image') {
      s.bytes = bytes;
      s.url = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(new Blob([bytes], { type: meta.mime })); });
    }
    sources.set(nid, s); srcMap[oldId] = nid;
  }
  const sigs = new Map(store.signatures);
  for (const [oldId, g] of Object.entries(rec.sigs || {})) {
    const nid = 'r' + Math.random().toString(36).slice(2, 9), bin = atob(g.url.split(',')[1]), b = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    sigs.set(nid, { ...g, id: nid, bytes: b, hidden: true }); sigMap[oldId] = nid; // ảnh đã đặt trên trang; không đưa vào thư viện
  }
  ocrCache.clear();
  for (const [k, v] of Object.entries(rec.ocr || {})) { const [sid, idx] = k.split(':'); if (srcMap[sid]) ocrCache.set(srcMap[sid] + ':' + idx, v); }
  const pages = rec.pages.filter(p => srcMap[p.src]).map(p => ({ ...p, id: newPageId(), src: srcMap[p.src], ov: p.ov?.map(o => ({ ...o, sig: sigMap[o.sig] || o.sig })) }));

  resetHistory();
  Object.assign(session, { id, created: rec.created, name: rec.name, private: false, lastPrint: '' });
  const old = store.sources;
  update(s => { s.sources = sources; s.signatures = sigs; s.pages = pages; s.sel = new Set(); s.hits = new Set(); });
  for (const [oid, os] of old) if (os.kind !== 'blank') releaseSource(oid, os); // file của phiên trước: giải phóng
  releaseUnused();
  session.lastPrint = fingerprint(); // vừa mở, chưa có gì mới để lưu
}

export async function storageInfo() {
  const list = await listSessions(), used = list.reduce((a, s) => a + (s.size || 0), 0);
  let quota = null; try { quota = (await navigator.storage?.estimate?.())?.quota ?? null; } catch { /* không hỗ trợ */ }
  return { count: list.length, used, quota };
}

// ---------- thư viện chữ ký (tuỳ chọn) ----------
export async function saveLibrary() {
  if (!(await historyAvailable())) return;
  const keep = getSetting('sig.remember', false);
  const sigs = keep ? [...store.signatures.values()].filter(g => !g.hidden && g.kind !== 'text' && g.raw) : [];
  const items = sigs.map(g => ({ id: g.id, name: g.name, params: g.params, raw: g.raw.toDataURL('image/png') }));
  await run('library', 'readwrite', s => { s.clear(); items.forEach(i => s.put(i)); });
}
export async function loadLibrary() {
  if (!getSetting('sig.remember', false) || !(await historyAvailable())) return [];
  return run('library', 'readonly', s => s.getAll());
}
