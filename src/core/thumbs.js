// Bộ đệm + hàng đợi vẽ thumbnail (tối đa 2 việc cùng lúc, trang đang nhìn thấy trước;
// trang đã cuộn qua thì bỏ khỏi hàng đợi — xem cancelThumb).
import { store } from './store.js';
import { kinds } from './kinds.js';

// Độ phân giải thumbnail theo cỡ hiển thị (ít trang → thumbnail to → vẽ nét hơn).
const BUCKETS = [260, 520, 1040, 2080];
let size = BUCKETS[0];
/** Đặt cỡ cần (px thật trên màn hình). Trả về true nếu đổi mức độ phân giải. */
export function setThumbSize(px) {
  const b = BUCKETS.find(x => x >= px) ?? BUCKETS[BUCKETS.length - 1];
  if (b === size) return false;
  size = b; return true;
}
export const thumbSize = () => size;
// Giới hạn số thumbnail giữ trong bộ nhớ (điện thoại ít RAM). Cái cũ nhất bị bỏ, khi cuộn tới sẽ vẽ lại.
const MAX = matchMedia('(pointer: coarse)').matches ? 250 : 2000;
const cache = new Map(); // "src:idx" -> dataURL | 'pending'
const queue = [];
// số nơi đang chờ mỗi thumbnail (bàn trang, cột bên của trình xem…): chỉ bỏ khỏi hàng đợi khi không còn ai chờ.
// (trước đây: mở trình xem làm bàn trang ẩn -> bàn trang huỷ các thumbnail đang chờ -> cột bên trình xem trắng)
const wants = new Map();
const listeners = new Set();
let running = 0;

export const thumbKey = p => `${p.src}:${p.idx}@${size}`;
const parse = key => { const m = /^(.*):(\d+)@(\d+)$/.exec(key); return { s: store.sources.get(m[1]), idx: +m[2], sz: +m[3] }; };
export const getThumb = key => {
  const v = cache.get(key); if (!v || v === 'pending') return null;
  cache.delete(key); cache.set(key, v); // đánh dấu vừa dùng
  return v;
};
function remember(key, url) {
  cache.set(key, url);
  if (cache.size <= MAX) return;
  for (const [k, v] of cache) { if (cache.size <= MAX) break; if (v !== 'pending' && k !== key) cache.delete(k); }
}
export const onThumb = fn => listeners.add(fn);
export const offThumb = fn => listeners.delete(fn);
/** Quên thumbnail của một nguồn (nội dung đã đổi, vd: form vừa điền). */
export function forgetThumbs(src) { for (const k of [...cache.keys()]) if (k.startsWith(src + ':') && cache.get(k) !== 'pending') cache.delete(k); }

// Tỉ lệ rộng/cao của từng trang (chưa xoay), đo từ thumbnail đã vẽ: "src:idx" -> số
const aspects = new Map(), aspectListeners = new Set();
export const aspectOf = (src, idx) => aspects.get(src + ':' + idx) ?? sourceAspect(src, idx);
// chưa có thumbnail: lấy từ thông tin của file (khổ trang PDF đọc lúc mở file, kích thước ảnh)
function sourceAspect(src, idx) {
  const s = store.sources.get(src); if (!s) return undefined;
  if (s.ars?.[idx]) return s.ars[idx];
  if (s.kind === 'image' && s.w && s.h) return s.w / s.h;
  return undefined;
}
export const onAspect = fn => aspectListeners.add(fn);
function measure(key, url) {
  const k = key.replace(/@\d+$/, ''); if (aspects.has(k)) return;
  const im = new Image();
  im.onload = () => { if (im.naturalWidth && im.naturalHeight) { aspects.set(k, im.naturalWidth / im.naturalHeight); aspectListeners.forEach(fn => fn(k)); } };
  im.src = url;
}

export function requestThumb(key) {
  if (globalThis.__pdfwNoThumbs) return; // (cho test: giả lập bộ thumbnail bị kẹt)
  if (cache.get(key) === 'pending') { wants.set(key, (wants.get(key) || 1) + 1); return; }
  if (cache.has(key)) return;
  const { s, idx, sz } = parse(key); if (!s) return;
  const r = kinds[s.kind].thumb(s, idx, sz);
  if (typeof r === 'string') { remember(key, r); measure(key, r); listeners.forEach(fn => fn(key, r)); return; } // có sẵn, không cần hàng đợi
  cache.set(key, 'pending'); wants.set(key, 1);
  queue.push(key); pump();
}

/** Trang ra khỏi vùng nhìn trước khi tới lượt: bỏ khỏi hàng đợi (khi quay lại sẽ xin lại). */
export function cancelThumb(key) {
  const i = queue.indexOf(key); if (i < 0) return;
  const n = (wants.get(key) || 1) - 1;
  if (n > 0) { wants.set(key, n); return; }  // còn nơi khác đang chờ
  wants.delete(key); queue.splice(i, 1); cache.delete(key);
}

function pump() {
  while (running < 2 && queue.length) {
    const key = queue.shift(), { s, idx, sz } = parse(key);
    wants.delete(key);
    if (!s) { cache.delete(key); continue; }
    running++;
    // 1 trang vẽ mãi không xong (file lỗi…) không được chặn cả hàng đợi: quá 20 s thì nhả chỗ
    let freed = false;
    const free = () => { if (!freed) { freed = true; running--; pump(); } };
    const guard = setTimeout(() => { if (cache.get(key) === 'pending') cache.delete(key); free(); }, 20000);
    Promise.resolve(kinds[s.kind].thumb(s, idx, sz))
      .then(url => { remember(key, url); measure(key, url); listeners.forEach(fn => fn(key, url)); })
      .catch(e => { console.error(e); cache.delete(key); })
      .finally(() => { clearTimeout(guard); free(); });
  }
}
