// Đánh số trang và watermark — dạng lớp phủ (thấy ngay trên thumbnail, gỡ được).
// Dùng cho tool "Số trang & watermark" và cho công thức xử lý hàng loạt.
import { makeTextImage } from './textimg.js';
import { pageAspect } from './autosign.js';
import { store } from './store.js';

export const NUM_FORMATS = ['{n}', '{n} / {total}', 'p. {n}', '- {n} -'];
const POS = {
  'bottom-center': (w, h) => ({ cx: .5, cy: 1 - .035 - h / 2 }),
  'bottom-right': (w, h) => ({ cx: .94 - w / 2, cy: 1 - .035 - h / 2 }),
  'top-right': (w, h) => ({ cx: .94 - w / 2, cy: .035 + h / 2 }),
};

/**
 * @param pages  [{ id, src, idx, rot, ov }] (trên bàn hoặc bản sao tạm)
 * @param o      { numbers: { pos, fmt, start, size } | null, watermark: { text, opacity, diagonal, color, pos: 'center'|'top'|'bottom' } | null }
 * @returns Map pageId -> ov mới (đã bỏ số trang / watermark cũ cùng loại)
 */
export async function decorate(pages, o) {
  const out = new Map(), total = pages.length;
  let wmId = null;
  if (o.watermark?.text) wmId = await makeTextImage(o.watermark.text, { font: 'sans', bold: true, color: o.watermark.color || '#8a8f98' });
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i], ratio = await pageAspect(p);
    const ov = (p.ov || []).filter(x => !(o.numbers && x.deco === 'num') && !(o.watermark && x.deco === 'wm'));
    if (o.numbers) {
      const n = (+o.numbers.start || 1) + i, text = (o.numbers.fmt || '{n}').replace('{n}', n).replace('{total}', total + (+o.numbers.start || 1) - 1);
      const id = await makeTextImage(text, { font: 'sans', color: '#33363b' }), s = store.signatures.get(id);
      const hh = { small: .014, medium: .018, large: .024 }[o.numbers.size] || .018, w = hh * ratio * s.aspect;
      ov.push({ type: 'sig', sig: id, deco: 'num', ...(POS[o.numbers.pos] || POS['bottom-center'])(w, hh), w, angle: 0, opacity: 1 });
    }
    if (wmId) {
      const diag = o.watermark.diagonal !== false, cy = { top: .2, bottom: .8 }[o.watermark.pos] || .5;
      let w = diag ? Math.min(.95, .85 * Math.min(1, ratio)) : .7;
      if (cy !== .5) w = Math.min(w, diag ? .55 : .6); // ở trên / dưới: nhỏ lại để không tràn ra ngoài trang
      ov.push({ type: 'sig', sig: wmId, deco: 'wm', cx: .5, cy, w, angle: diag ? -Math.atan(ratio) * 180 / Math.PI : 0, opacity: +o.watermark.opacity || .2 });
    }
    out.set(p.id, ov);
  }
  return out;
}

export const stripDeco = (pages, kind) => new Map(pages.map(p => [p.id, (p.ov || []).filter(x => kind ? x.deco !== kind : !x.deco)]));
