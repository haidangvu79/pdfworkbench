// Chữ viết tay giả lập ("Lu et approuvé", "Fait à …, le …") — font Dancing Script, màu mực theo chữ ký.
import { store } from './store.js';
import { makeTextImage } from './textimg.js';

export const INK_RGB = { blue: '#1c3f94', black: '#18181c' };

/** Màu mực theo chữ ký đang dùng (đen nếu chữ ký đen, còn lại xanh bút bi). */
export function inkForActive() {
  const s = store.signatures.get(store.activeSig);
  return s?.params?.color === 'black' ? 'black' : 'blue';
}

export const makeHandwriting = (text, ink = inkForActive()) => makeTextImage(text, { font: 'hand', color: INK_RGB[ink] || INK_RGB.blue });
