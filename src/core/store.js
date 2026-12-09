// Trạng thái dùng chung của app + lịch sử undo/redo + cài đặt (lưu localStorage).
// Quy tắc: mọi thay đổi danh sách trang đi qua commit() để có undo và tự vẽ lại.

const SETTINGS_KEY = 'pdf-blv.settings';

export const store = {
  sources: new Map(), // id -> { name, kind, color, count, ...dữ liệu riêng của kind }
  pages: [],          // [{ id, src, idx, rot, ov? }] — thứ tự hiện tại trên bàn; ov = lớp phủ (chữ ký…)
  sel: new Set(),     // id các trang đang chọn
  anchor: null,       // trang làm mốc cho Shift+click
  signatures: new Map(), // id -> chữ ký đã xử lý (xem core/signature.js); không nằm trong undo
  activeSig: null,
  hits: new Set(),    // trang có kết quả tìm kiếm (tô viền)
  settings: loadSettings(),
};

const hist = { undo: [], redo: [] };
const subs = new Set();
let pageSeq = 0, srcSeq = 0;

export const newPageId = () => 'p' + (++pageSeq);
export const newSourceId = () => 's' + (++srcSeq);

export function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }
export function emit() { for (const fn of subs) fn(store); }

/** Thay đổi danh sách trang có ghi lịch sử. */
export function commit(mutate) {
  hist.undo.push(JSON.stringify(store.pages));
  if (hist.undo.length > 100) hist.undo.shift();
  hist.redo = [];
  mutate(store);
  pruneSelection();
  emit();
}
/** Thay đổi không cần undo (chọn trang…). */
export function update(mutate) { mutate(store); emit(); }

/** Xoá lịch sử hoàn tác (khi mở lại một phiên cũ: các bước cũ không còn ý nghĩa). */
export function resetHistory() { hist.undo = []; hist.redo = []; }
/** Các bản chụp bàn trang còn trong hoàn tác / làm lại (chuỗi JSON) — để biết nguồn nào còn có thể quay lại */
export const historySnapshots = () => [...hist.undo, ...hist.redo];

export const canUndo = () => hist.undo.length > 0;
export const canRedo = () => hist.redo.length > 0;
export function undo() { if (!canUndo()) return; hist.redo.push(JSON.stringify(store.pages)); store.pages = JSON.parse(hist.undo.pop()); store.sel.clear(); emit(); }
export function redo() { if (!canRedo()) return; hist.undo.push(JSON.stringify(store.pages)); store.pages = JSON.parse(hist.redo.pop()); store.sel.clear(); emit(); }

export const selected = () => store.pages.filter(p => store.sel.has(p.id));
export const hasPages = () => store.pages.length > 0;
export const hasSelection = () => store.sel.size > 0;

function pruneSelection() {
  const alive = new Set(store.pages.map(p => p.id));
  for (const id of store.sel) if (!alive.has(id)) store.sel.delete(id);
}

// ---- Cài đặt ----
function loadSettings() {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {}; } catch { return {}; }
}
export function getSetting(key, fallback) { return key in store.settings ? store.settings[key] : fallback; }
export function setSetting(key, value) {
  store.settings[key] = value;
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(store.settings)); } catch { /* không có localStorage: bỏ qua */ }
}
