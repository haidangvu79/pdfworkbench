// Dò thông tin nhạy cảm trong chữ của trang (lớp chữ PDF hoặc OCR):
// IBAN, số sécu Pháp (NIR), số thẻ (kiểm tra Luhn), email, điện thoại, ngày, từ tuỳ chọn.
// Ưu tiên che thừa hơn bỏ sót: IBAN / NIR sai mã kiểm tra (thường do gõ nhầm) vẫn được đề xuất che.
import { pageLines, toDesk, fold, xAt } from './textlayer.js';

const digits = s => s.replace(/\D/g, '');

/** IBAN đúng mã kiểm tra (mod 97) — để hiển thị cảnh báo nếu cần */
export function ibanOk(raw) {
  const s = raw.replace(/\s/g, '').toUpperCase();
  if (s.length < 15 || s.length > 34) return false;
  const r = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, c => c.charCodeAt(0) - 55);
  let m = 0; for (const ch of r) m = (m * 10 + +ch) % 97;
  return m === 1;
}
function luhnOk(raw) {
  const d = digits(raw); if (d.length < 13 || d.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) { let n = +d[d.length - 1 - i]; if (i % 2) { n *= 2; if (n > 9) n -= 9; } sum += n; }
  return sum % 10 === 0;
}
/** NIR đúng khoá */
export function nirOk(raw) {
  const s = raw.replace(/\s/g, '').toUpperCase();
  if (s.length !== 13 && s.length !== 15) return false;
  if (s.length === 13) return true; // không có khoá: vẫn coi là NIR nếu đúng dạng
  const body = s.slice(0, 13).replace('2A', '19').replace('2B', '18');
  return 97 - (Number(BigInt(body) % 97n)) === +s.slice(13);
}

export const CATEGORIES = {
  iban: { re: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?\b/gi, ok: s => /\d{6}/.test(s.replace(/\s/g, '')) },
  nir: { re: /\b[12]\s?\d{2}\s?(?:0[1-9]|1[0-2]|[2-9]\d)\s?(?:\d{2}|2[AB])\s?\d{3}\s?\d{3}(?:\s?\d{2})?\b/gi },
  card: { re: /\b(?:\d[ -]?){12,18}\d\b/g, ok: luhnOk },
  email: { re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g },
  phone: { re: /(?:\+\d{1,3}[\s.-]?)?(?:\(0\)[\s.-]?)?\d{1,4}(?:[\s.-]?\d{2,4}){2,5}/g, ok: s => { const n = digits(s).length; return n >= 9 && n <= 13 && !/^\d{4}[-/.]\d{2}/.test(s); } },
  date: { re: /\b\d{1,2}[/.-]\d{1,2}[/.-](?:\d{4}|\d{2})\b/g },
};
export const DEFAULT_CATS = ['iban', 'nir', 'card', 'email', 'phone'];

/** Ẩn bớt để hiện trong danh sách: "FR76 •••• 0189" */
export const mask = s => s.length <= 8 ? s.slice(0, 2) + '•'.repeat(Math.max(0, s.length - 2)) : s.slice(0, 4) + ' •••• ' + s.slice(-4);

/**
 * @param pages  trang trên bàn
 * @param cats   danh sách loại cần dò
 * @param terms  từ tuỳ chọn (so khớp không dấu)
 * @returns [{ p, cat, text, rect (khung trên bàn) }]
 */
export async function findSensitive(pages, cats, terms = []) {
  const out = [];
  for (const p of pages) {
    for (const l of await pageLines(p)) {
      const found = []; // [start, end, cat]
      for (const cat of cats) {
        const c = CATEGORIES[cat]; if (!c) continue;
        for (const m of l.str.matchAll(c.re)) {
          const txt = m[0].trim(); if (!txt || (c.ok && !c.ok(txt))) continue;
          const st = m.index + m[0].indexOf(txt);
          if (found.some(([a, b]) => st < b && st + txt.length > a)) continue; // đã có loại khác (vd: IBAN chứa dãy số)
          found.push([st, st + txt.length, cat]);
        }
      }
      const f = fold(l.str);
      for (const term of terms) {
        const k = fold(term.trim()); if (k.length < 2) continue;
        let i = f.indexOf(k);
        while (i >= 0) {
          if (!found.some(([a, b]) => i < b && i + k.length > a)) found.push([i, i + k.length, 'custom']); // đã nằm trong mục khác (vd: email)
          i = f.indexOf(k, i + k.length);
        }
      }
      for (const [a, b, cat] of found) {
        const x0 = xAt(l, a), x1 = xAt(l, b), padX = .006 + (x1 - x0) * .03, padY = l.h * .2;
        const r = { x: x0 - padX, y: l.y - padY, w: Math.max(.01, x1 - x0) + padX * 2, h: l.h + padY * 2 };
        out.push({ p, cat, text: l.str.slice(a, b), rect: toDesk(r, p.rot) });
      }
    }
  }
  return out;
}
