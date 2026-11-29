// Phân tích trang để tách thông minh: trang trắng, bookmark (mục lục PDF), dòng chữ đầu tiên.
import { store } from './store.js';
import { kinds } from './kinds.js';
import { pageLines } from './textlayer.js';

/** Trang trắng (kể cả bản scan có chút nhiễu): tỉ lệ điểm "mực" ở vùng giữa trang < ngưỡng. */
export async function isBlank(p) {
  const s = store.sources.get(p.src);
  if (s.kind === 'blank') return true;
  let c = await kinds[s.kind].toCanvas(s, p.idx, 0, 50);
  if (Math.max(c.width, c.height) > 600) { // ảnh gốc độ phân giải cao: thu nhỏ
    const k = 600 / Math.max(c.width, c.height), d = document.createElement('canvas');
    d.width = Math.round(c.width * k); d.height = Math.round(c.height * k);
    d.getContext('2d').drawImage(c, 0, 0, d.width, d.height); c = d;
  }
  const w = c.width, h = c.height, mx = Math.round(w * .06), my = Math.round(h * .06);
  const data = c.getContext('2d').getImageData(mx, my, w - 2 * mx, h - 2 * my).data;
  let ink = 0, n = data.length / 4;
  for (let i = 0; i < data.length; i += 4) if (.299 * data[i] + .587 * data[i + 1] + .114 * data[i + 2] < 190) ink++;
  return ink / n < .0012; // 2 dòng chữ nhỏ ≈ 0,5 %; nhiễu bản scan trắng ≈ 0,05 %
}

/** Bookmark cấp 1 của các PDF đang mở -> [{ pageId, title }] theo thứ tự trên bàn. */
export async function bookmarkStarts(pages) {
  const out = [];
  for (const [sid, s] of store.sources) {
    if (s.kind !== 'pdf') continue;
    const outline = await s.js.getOutline().catch(() => null);
    for (const item of outline || []) {
      try {
        const dest = typeof item.dest === 'string' ? await s.js.getDestination(item.dest) : item.dest;
        if (!dest?.[0]) continue;
        const idx = await s.js.getPageIndex(dest[0]);
        const p = pages.find(q => q.src === sid && q.idx === idx);
        if (p) out.push({ pageId: p.id, title: item.title });
      } catch { /* bookmark hỏng: bỏ qua */ }
    }
  }
  return out;
}

/** Dòng chữ đầu tiên đáng làm tên file (bỏ dòng quá ngắn / chỉ có số). */
export async function firstTitle(p) {
  for (const l of await pageLines(p)) {
    const s = l.str.trim();
    if (s.length >= 4 && s.length <= 70 && /[A-Za-zÀ-ỹ]{3}/.test(s)) return s;
  }
  return '';
}
