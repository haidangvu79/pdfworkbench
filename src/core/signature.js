// Xử lý ảnh chữ ký (chụp/scan trên giấy, hoặc vẽ tay) thành PNG nền trong suốt:
//  1. ước lượng nền giấy theo từng vùng (khử bóng, ánh sáng không đều)
//  2. độ "đậm mực" = 1 - sáng/nền  -> kênh alpha mềm (giữ nét bút, chỗ nhấn nhẹ/đậm)
//  3. tách màu mực khỏi màu giấy (giữ màu gốc) hoặc tô màu bút bi xanh / đen
//  4. cắt sát vùng có nét
import { store, update } from './store.js';
import { loadImg, toDataURL, dataURLToBytes } from './util.js';
import { t } from './i18n.js';
import { backgroundMap, smooth } from './imgproc.js';

const MAX_SIDE = 1600;
const INK = { blue: [28, 63, 148], black: [24, 24, 28] };
export const DEFAULT_PARAMS = { sens: 50, bold: 50, color: 'auto' };
let sigSeq = 0;

/** Ảnh gốc -> canvas nền trắng, cạnh dài tối đa MAX_SIDE. */
async function rawCanvas(img) {
  const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round((img.naturalWidth || img.width) * k));
  c.height = Math.max(1, Math.round((img.naturalHeight || img.height) * k));
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}


/** raw canvas + tham số -> { url, bytes, aspect } */
export function processSignature(raw, params = DEFAULT_PARAMS) {
  const { sens, bold, color } = { ...DEFAULT_PARAMS, ...params };
  const w = raw.width, h = raw.height;
  const src = raw.getContext('2d').getImageData(0, 0, w, h).data;
  const L = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) L[i] = .299 * src[i * 4] + .587 * src[i * 4 + 1] + .114 * src[i * 4 + 2];
  const bg = backgroundMap(L, w, h);

  const t0 = .04 + (100 - sens) / 100 * .26, t1 = t0 + .22, gamma = 1.5 - bold / 100;
  const out = new ImageData(w, h), d = out.data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, dark = 1 - L[i] / bg[i];
    let a = smooth(t0, t1, dark);
    a = a < .06 ? 0 : Math.pow(a, gamma);
    if (!a) continue;
    let r, g, b;
    if (color === 'auto') { // tách mực khỏi giấy: pix = a*ink + (1-a)*paper
      const k = bg[i] / 255;
      r = (src[i * 4] - (1 - a) * 255 * k) / a; g = (src[i * 4 + 1] - (1 - a) * 255 * k) / a; b = (src[i * 4 + 2] - (1 - a) * 255 * k) / a;
      const m = Math.max(r, g, b); if (m > 150) { const f = 150 / m; r *= f; g *= f; b *= f; } // mực không thể sáng như giấy
    } else [r, g, b] = INK[color];
    d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; d[i * 4 + 3] = a * 255;
    if (a > .25) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) throw new Error(t('sig.noInk'));
  const pad = Math.round(Math.max(w, h) * .01) + 4;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const full = document.createElement('canvas'); full.width = w; full.height = h; full.getContext('2d').putImageData(out, 0, 0);
  const c = document.createElement('canvas'); c.width = x1 - x0 + 1; c.height = y1 - y0 + 1;
  c.getContext('2d').drawImage(full, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/png');
  return { url, bytes: dataURLToBytes(url), aspect: c.width / c.height };
}

async function addFromRaw(raw, name, params) {
  const p = { ...DEFAULT_PARAMS, ...params }, res = processSignature(raw, p);
  const id = 'g' + (++sigSeq);
  update(s => { s.signatures.set(id, { id, name, raw, params: p, ...res }); s.activeSig = id; });
  return id;
}
/** Nạp lại chữ ký đã nhớ trên máy (raw: dataURL ảnh gốc). */
export async function restoreSignature({ name, params, raw }) {
  const img = await loadImg(raw), c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext('2d').drawImage(img, 0, 0);
  return addFromRaw(c, name, params);
}

export async function addSignatureFromFile(file) {
  const img = await loadImg(await toDataURL(new Uint8Array(await file.arrayBuffer()), file.type || 'image/png'));
  return addFromRaw(await rawCanvas(img), file.name, {});
}
export const addSignatureFromCanvas = (c, name) => rawCanvas(c).then(raw => addFromRaw(raw, name, { color: 'black' }));

/** Đổi tham số xử lý: mọi trang đã ký bằng chữ ký này tự cập nhật theo. */
export function reprocess(id, params) {
  const sig = store.signatures.get(id); if (!sig) return;
  const p = { ...sig.params, ...params }, res = processSignature(sig.raw, p);
  update(() => Object.assign(sig, { params: p, v: (sig.v || 0) + 1 }, res)); // v: để thumbnail trang đã ký vẽ lại
}
export function removeSignature(id) { // giữ dữ liệu để undo vẫn đúng, chỉ ẩn khỏi danh sách
  update(s => { const g = s.signatures.get(id); if (g) g.hidden = true; if (s.activeSig === id) s.activeSig = [...s.signatures.values()].find(x => !x.hidden)?.id || null; });
}
