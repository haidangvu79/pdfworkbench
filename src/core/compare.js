// So sánh 2 tài liệu:
//   - theo CHỮ: tách từ (lớp chữ PDF hoặc OCR) -> thuật toán Myers -> các đoạn thêm / xoá / sửa, có vị trí trên trang
//   - theo HÌNH: vẽ từng cặp trang rồi so điểm ảnh -> vùng khác nhau (bắt được cả thay đổi ở hình, chữ ký, con dấu…)
import { pageLines, toDesk, fold, xAt } from './textlayer.js';
import { pageToCanvas } from './output.js';

/** Từ của các trang: [{ w (chữ gốc), k (khoá so sánh), pi (thứ tự trang), rect (khung trên bàn) }] */
export async function tokenize(pages) {
  const out = [];
  for (let pi = 0; pi < pages.length; pi++) {
    const p = pages[pi];
    for (const l of await pageLines(p)) {
      for (const m of l.str.matchAll(/\S+/g)) {
        const k = fold(m[0]).replace(/[.,;:!?«»"“”'’()[\]]/g, '');
        if (!k) continue;
        const x0 = xAt(l, m.index), x1 = xAt(l, m.index + m[0].length);
        out.push({ w: m[0], k, pi, rect: toDesk({ x: x0, y: l.y, w: Math.max(.004, x1 - x0), h: l.h }, p.rot) });
      }
    }
  }
  return out;
}

/** Myers O(ND): -> danh sách thao tác ['=', i, j] | ['-', i] | ['+', j] */
export function myers(a, b, maxD = 6000) {
  const n = a.length, m = b.length, max = n + m, off = max, v = new Int32Array(2 * max + 2), trace = [];
  let found = false;
  for (let d = 0; d <= Math.min(max, maxD); d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = (k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) { found = true; break; }
    }
    if (found) break;
  }
  if (!found) throw new Error('too-many-changes');
  const ops = [];
  let x = n, y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const vv = trace[d], k = x - y;
    const prevK = (k === -d || (k !== d && vv[off + k - 1] < vv[off + k + 1])) ? k + 1 : k - 1;
    const px = vv[off + prevK], py = px - prevK;
    while (x > px && y > py) ops.push(['=', --x, --y]);
    if (d > 0) { if (x === px) ops.push(['+', --y]); else ops.push(['-', --x]); }
    x = px; y = py;
  }
  return ops.reverse();
}

/** So sánh chữ -> { changes: [{ type: 'add'|'del'|'mod', a: [tok], b: [tok] }], stats } */
export async function compareText(pagesA, pagesB) {
  const A = await tokenize(pagesA), B = await tokenize(pagesB);
  const ops = myers(A.map(t => t.k), B.map(t => t.k));
  const changes = [];
  let cur = null;
  for (const op of ops) {
    if (op[0] === '=') { cur = null; continue; }
    if (!cur) changes.push(cur = { a: [], b: [] });
    if (op[0] === '-') cur.a.push(A[op[1]]); else cur.b.push(B[op[1]]);
  }
  for (const c of changes) c.type = c.a.length && c.b.length ? 'mod' : c.a.length ? 'del' : 'add';
  const count = tp => changes.filter(c => c.type === tp).length;
  return { changes, stats: { add: count('add'), del: count('del'), mod: count('mod'), wordsA: A.length, wordsB: B.length } };
}

/** So sánh hình từng cặp trang -> [{ i, ratio, overlay (dataURL vùng khác, màu đỏ) }] */
export async function compareVisual(pagesA, pagesB, dpi = 60) {
  const out = [];
  for (let i = 0; i < Math.max(pagesA.length, pagesB.length); i++) {
    const pa = pagesA[i], pb = pagesB[i];
    if (!pa || !pb) { out.push({ i, ratio: 1, missing: pa ? 'b' : 'a' }); continue; }
    const ca = await pageToCanvas(pa, dpi), cb0 = await pageToCanvas(pb, dpi);
    const w = ca.width, h = ca.height, cb = document.createElement('canvas'); cb.width = w; cb.height = h;
    cb.getContext('2d').drawImage(cb0, 0, 0, w, h); // đưa trang B về cùng kích thước
    const da = ca.getContext('2d').getImageData(0, 0, w, h).data, db = cb.getContext('2d').getImageData(0, 0, w, h).data;
    const lum = (d, j) => .299 * d[j] + .587 * d[j + 1] + .114 * d[j + 2];
    const ov = new ImageData(w, h); let diff = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const j = (y * w + x) * 4, la = lum(da, j);
      if (Math.abs(la - lum(db, j)) < 60) continue;
      // chịu lệch 1 điểm ảnh (khử răng cưa, làm tròn khác nhau)
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) if (Math.abs(la - lum(db, j + (dy * w + dx) * 4)) < 60) { near = true; break; }
      if (near) continue;
      diff++; ov.data[j] = 230; ov.data[j + 1] = 30; ov.data[j + 2] = 30; ov.data[j + 3] = 200;
    }
    const oc = document.createElement('canvas'); oc.width = w; oc.height = h; oc.getContext('2d').putImageData(ov, 0, 0);
    out.push({ i, ratio: diff / (w * h), overlay: diff ? oc.toDataURL('image/png') : null });
  }
  return out;
}
