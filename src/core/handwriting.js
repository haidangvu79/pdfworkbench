// Chữ viết tay giả lập ("Lu et approuvé", "Fait à …, le …"): vẽ bằng font Dancing Script
// thành ảnh nền trong suốt rồi dùng y như một chữ ký (kéo, đổi cỡ, hoà màu mực với giấy).
import { store, update } from './store.js';
import { dataURLToBytes } from './util.js';

export const INK_RGB = { blue: '#1c3f94', black: '#18181c' };
const FONT = '"Dancing Script", "Segoe Script", "Brush Script MT", cursive';
let seq = 0;

/** Màu mực theo chữ ký đang dùng (đen nếu chữ ký đen, còn lại xanh bút bi). */
export function inkForActive() {
  const s = store.signatures.get(store.activeSig);
  return s?.params?.color === 'black' ? 'black' : 'blue';
}

/** Tạo "chữ ký" dạng chữ viết tay; trả về id (ẩn khỏi thư viện chữ ký). */
export async function makeHandwriting(text, ink = inkForActive()) {
  const px = 110;
  try { await document.fonts.load(`${px}px ${FONT}`, text); } catch { /* dùng font dự phòng */ }
  const c = document.createElement('canvas'), g = c.getContext('2d');
  g.font = `${px}px ${FONT}`;
  const w = Math.ceil(g.measureText(text).width) + px * .5, h = Math.ceil(px * 1.45);
  c.width = w; c.height = h;
  g.font = `${px}px ${FONT}`; g.fillStyle = INK_RGB[ink] || INK_RGB.blue; g.textBaseline = 'middle';
  g.fillText(text, px * .2, h * .52);
  const url = c.toDataURL('image/png'), id = 'h' + (++seq);
  update(s => { s.signatures.set(id, { id, kind: 'text', text, hidden: true, url, bytes: dataURLToBytes(url), aspect: w / h, params: { color: ink } }); });
  return id;
}
