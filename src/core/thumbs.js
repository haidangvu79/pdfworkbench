// Bộ đệm + hàng đợi vẽ thumbnail (tối đa 3 việc cùng lúc).
import { store } from './store.js';
import { kinds } from './kinds.js';

const SIZE = 260;
// Giới hạn số thumbnail giữ trong bộ nhớ (điện thoại ít RAM). Cái cũ nhất bị bỏ, khi cuộn tới sẽ vẽ lại.
const MAX = matchMedia('(pointer: coarse)').matches ? 250 : 2000;
const cache = new Map(); // "src:idx" -> dataURL | 'pending'
const queue = [];
const listeners = new Set();
let running = 0;

export const thumbKey = p => p.src + ':' + p.idx;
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

export function requestThumb(key) {
  if (cache.has(key)) return;
  const [sid, idx] = key.split(':'), s = store.sources.get(sid);
  const r = kinds[s.kind].thumb(s, +idx, SIZE);
  if (typeof r === 'string') { remember(key, r); listeners.forEach(fn => fn(key, r)); return; } // có sẵn, không cần hàng đợi
  cache.set(key, 'pending');
  queue.push(key); pump();
}

function pump() {
  while (running < 3 && queue.length) {
    const key = queue.shift(), [sid, idx] = key.split(':'), s = store.sources.get(sid);
    running++;
    Promise.resolve(kinds[s.kind].thumb(s, +idx, SIZE))
      .then(url => { remember(key, url); listeners.forEach(fn => fn(key, url)); })
      .catch(e => { console.error(e); cache.delete(key); })
      .finally(() => { running--; pump(); });
  }
}
