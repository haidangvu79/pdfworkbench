import { t } from './i18n.js';

export const A4 = [595.28, 841.89];
export const LETTER = [612, 792];

export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const safeName = s => String(s).trim().replace(/[\\/:*?"<>|]+/g, '_').replace(/\.pdf$/i, '');
export const stripExt = s => s.replace(/\.[a-z0-9]{2,5}$/i, '');
export const pad = (n, w = 3) => String(n).padStart(w, '0');

export const toDataURL = (bytes, type) => new Promise(r => {
  const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(new Blob([bytes], { type }));
});
export const loadImg = url => new Promise((ok, no) => {
  const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(t('err.image'))); i.src = url;
});
export function dataURLToBytes(url) {
  const bin = atob(url.split(',')[1]), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export const canvasToBytes = (c, mime, q = .9) => new Promise((ok, no) =>
  c.toBlob(b => b ? b.arrayBuffer().then(a => ok(new Uint8Array(a))) : no(new Error(t('err.tooBig'))), mime, q));

/** Canvas trắng w×h, vẽ nội dung qua draw(g, w, h) rồi xoay theo rot (bội số 90). */
export function rotatedCanvas(w, h, rot, draw) {
  const c = document.createElement('canvas'), side = rot % 180 !== 0;
  c.width = side ? h : w; c.height = side ? w : h;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.translate(c.width / 2, c.height / 2); g.rotate(rot * Math.PI / 180); g.translate(-w / 2, -h / 2);
  draw?.(g, w, h);
  return c;
}

/** Dung lượng dễ đọc: 83 KB, 1.4 MB */
export const fmtSize = b => !b ? '0 KB' : b >= 1e6 ? (b / 1e6).toFixed(b >= 1e7 ? 0 : 1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
