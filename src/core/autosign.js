// Ký tự động: tìm chỗ ký trong văn bản (lớp chữ PDF hoặc OCR) rồi đề xuất cách đặt
//   chữ ký + lời ghi ("Lu et approuvé") + "Fait à <nơi>, le <ngày>"  — đúng thói quen giấy tờ ở Pháp.
import { store } from './store.js';
import { pageLines, toDesk, fold } from './textlayer.js';

const SIGN_RE = /(signature|\bsigne\b|signataire|chu ky|ky ten|ky va ghi|ky, ghi|signed by|sign here|\bsign\b)/;
const FAITA_RE = /\bfait\s*a(?![a-z])/; // chịu được OCR dính chữ: "Faita…"
const LE_RE = /\ble\b/;

// Vị trí tương đối của ký tự thứ i trong dòng: đo bằng độ rộng chữ thật (dấu chấm hẹp hơn chữ cái nhiều)
let ctx2d = null;
function frac(str, i) {
  ctx2d ??= document.createElement('canvas').getContext('2d');
  ctx2d.font = '20px Helvetica, Arial, sans-serif';
  const full = ctx2d.measureText(str).width;
  return full ? ctx2d.measureText(str.slice(0, i)).width / full : i / str.length;
}

/** Tỉ lệ cao/rộng của trang như đang hiển thị trên bàn. */
export async function pageAspect(p) {
  const s = store.sources.get(p.src), side = p.rot % 180 !== 0;
  if (s.kind === 'pdf') {
    const page = await s.js.getPage(p.idx + 1);
    const vp = page.getViewport({ scale: 1, rotation: (page.rotate + p.rot) % 360 });
    return vp.height / vp.width;
  }
  const r = s.kind === 'image' ? s.h / s.w : 842 / 595;
  return side ? 1 / r : r;
}

/** Toạ độ x (khung trang gốc, 0..1) của ký tự thứ i trong dòng.
 *  Dòng từ OCR có vị trí từng từ -> chính xác; dòng từ PDF -> ước theo độ rộng chữ. */
function xAt(l, i) {
  if (l.words?.length) {
    let off = 0;
    for (const w of l.words) {
      const start = l.str.indexOf(w.str, off);
      if (start < 0) break;
      if (i <= start + w.str.length) return w.x + w.w * frac(w.str, Math.max(0, i - start));
      off = start + w.str.length;
    }
  }
  return l.x + l.w * frac(l.str, i);
}

const FR_DOC = /(fait a|lu et approuve|signature du|le bailleur|le locataire|precede|soussigne)/;

/** Văn bản có vẻ tiếng Pháp không (để chọn "Lu et approuvé", "Fait à …, le …"). */
export async function looksFrench(pages) {
  for (const p of pages) for (const l of await pageLines(p)) if (FR_DOC.test(fold(l.str))) return true;
  return false;
}

/** -> [{ p, kind: 'sign'|'faita', rect (khung trên bàn), label, atX, leX }] */
export async function findSpots(pages) {
  const spots = [];
  for (const p of pages) {
    for (const l of await pageLines(p)) {
      const f = fold(l.str);
      if (f.length > 80) continue; // câu dài trong thân văn bản, không phải ô ký
      const rect = toDesk(l, p.rot), axis = p.rot % 180 === 0; // vị trí ký tự chỉ ước được khi chữ nằm ngang
      if (FAITA_RE.test(f)) {
        const m = f.match(FAITA_RE), end = m.index + m[0].length;
        const le = f.slice(end).match(LE_RE);
        spots.push({ p, kind: 'faita', rect, label: l.str.trim(),
          atX: axis ? xAt(l, end) : rect.x + rect.w, leX: axis && le ? xAt(l, end + le.index + le[0].length) : null });
      } else if (SIGN_RE.test(f)) {
        spots.push({ p, kind: 'sign', rect, label: l.str.trim() });
      }
    }
  }
  return spots;
}

const TEXT_H = .03;   // chiều cao dòng chữ viết tay (so với chiều cao trang)
const SIG_W = .26;     // bề rộng chữ ký (so với bề rộng trang)

/**
 * Tạo danh sách lớp phủ cho các ô đã chọn.
 * @param chosen  spots người dùng chọn
 * @param o       { sigId, mentionId, placeId, dateId, placeDateId }  (id chữ viết tay đã tạo; null nếu không dùng)
 * @returns Map pageId -> overlays[]
 */
export async function planOverlays(chosen, o) {
  const out = new Map(), add = (p, ov) => { if (!out.has(p.id)) out.set(p.id, []); out.get(p.id).push(ov); };
  const sig = id => store.signatures.get(id);
  // chữ viết tay: cao TEXT_H × chiều cao trang; rộng = cao × tỉ lệ ảnh, quy về bề rộng trang
  const textOv = (id, x, cy, ratio) => { const w = TEXT_H * ratio * sig(id).aspect; return { type: 'sig', sig: id, cx: Math.min(.98 - w / 2, x + w / 2), cy, w, angle: -1, opacity: .95 }; };
  const pagesWithFaita = new Set(chosen.filter(s => s.kind === 'faita').map(s => s.p.id));

  for (const s of chosen) {
    const ratio = await pageAspect(s.p), r = s.rect; // ratio = cao/rộng
    if (s.kind === 'faita') {
      const y = r.y + r.h * .3, x = s.atX + .012; // chữ viết hơi cao hơn dòng chấm, như viết tay thật
      if (s.leX != null && o.placeId && o.dateId) {
        add(s.p, textOv(o.placeId, x, y, ratio));
        add(s.p, textOv(o.dateId, s.leX + .012, y, ratio));
      } else if (o.placeDateId) add(s.p, textOv(o.placeDateId, x, y, ratio));
      continue;
    }
    // ô "Signature": viết lời ghi, (nơi & ngày nếu trang không có dòng "Fait à"), rồi ký bên dưới
    let y = r.y + r.h + .012;
    const x = Math.min(r.x, .98 - SIG_W);
    if (o.mentionId) { add(s.p, textOv(o.mentionId, x, y + TEXT_H / 2, ratio)); y += TEXT_H * 1.6; }
    if (o.placeDateId && !pagesWithFaita.has(s.p.id)) { add(s.p, textOv(o.placeDateId, x, y + TEXT_H / 2, ratio)); y += TEXT_H * 1.6; }
    const sh = SIG_W / ratio / sig(o.sigId).aspect;
    add(s.p, { type: 'sig', sig: o.sigId, cx: x + SIG_W / 2, cy: Math.min(.985 - sh / 2, y + .01 + sh / 2), w: SIG_W, angle: -3, opacity: .95 });
  }
  return out;
}

/** Không tìm thấy ô ký nào: đề xuất góc dưới bên phải trang cuối. */
export function fallbackSpot(pages) {
  const p = pages[pages.length - 1];
  return p ? { p, kind: 'sign', rect: { x: .55, y: .7, w: .3, h: .02 }, label: '', fallback: true } : null;
}
