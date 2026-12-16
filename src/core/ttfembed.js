// Nhúng font TrueType (đã cắt gọn sẵn lúc build: Latin + tiếng Pháp + tiếng Việt, ~25 KB/kiểu) vào PDF
// để ghi CHỮ THẬT có dấu tiếng Việt. Không cần fontkit (~750 KB): tự đọc vài bảng của font
// (head, hhea, hmtx, cmap, OS/2, post) và ghi font Type0 / CIDFontType2 (Identity-H) + ToUnicode
// (để tìm kiếm / copy ra đúng chữ). Font nhỏ nên nhúng nguyên file, không cắt thêm.
import { CustomFontEmbedder, PDFFont, PDFHexString, PDFString } from 'pdf-lib';

const FILES = import.meta.glob('../assets/vecfonts/*.ttf', { query: '?inline', import: 'default', eager: true });
const FAMILY = { Helvetica: 'arimo', Times: 'tinos', Courier: 'cousine' };
const NAMES = { arimo: 'Arimo', tinos: 'Tinos', cousine: 'Cousine' };

const parsed = new Map();
function b64bytes(url) {
  const s = atob(url.slice(url.indexOf(',') + 1)), b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}

/** đọc các bảng cần thiết của file TTF */
export function parseTTF(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), t = {};
  const n = v.getUint16(4);
  for (let i = 0; i < n; i++) {
    const o = 12 + i * 16, tag = String.fromCharCode(...bytes.subarray(o, o + 4));
    t[tag] = v.getUint32(o + 8);
  }
  const head = t.head, hhea = t.hhea;
  const upm = v.getUint16(head + 18), bbox = [0, 1, 2, 3].map(k => v.getInt16(head + 36 + k * 2));
  const asc = v.getInt16(hhea + 4), desc = v.getInt16(hhea + 6), nH = v.getUint16(hhea + 34);
  const nGlyphs = v.getUint16(t.maxp + 4), adv = new Uint16Array(nGlyphs);
  for (let g = 0; g < nGlyphs; g++) adv[g] = v.getUint16(t.hmtx + 4 * Math.min(g, nH - 1));
  // cmap: bảng con Unicode BMP dạng 4
  const cmap = new Map(), c = t.cmap, nt = v.getUint16(c + 2);
  let sub = -1;
  for (let i = 0; i < nt; i++) {
    const p = v.getUint16(c + 4 + i * 8), e = v.getUint16(c + 6 + i * 8), off = c + v.getUint32(c + 8 + i * 8);
    if (v.getUint16(off) === 4 && ((p === 3 && e === 1) || p === 0)) { sub = off; if (p === 3) break; }
  }
  if (sub < 0) throw new Error('no cmap');
  const seg = v.getUint16(sub + 6) / 2, ends = sub + 14, starts = ends + seg * 2 + 2, deltas = starts + seg * 2, ranges = deltas + seg * 2;
  for (let i = 0; i < seg; i++) {
    const end = v.getUint16(ends + i * 2), start = v.getUint16(starts + i * 2), delta = v.getInt16(deltas + i * 2), ro = v.getUint16(ranges + i * 2);
    for (let cp = start; cp <= end && cp !== 0xffff; cp++) {
      let g;
      if (!ro) g = (cp + delta) & 0xffff;
      else { g = v.getUint16(ranges + i * 2 + ro + (cp - start) * 2); if (g) g = (g + delta) & 0xffff; }
      if (g) cmap.set(cp, g);
    }
  }
  const capH = t['OS/2'] && v.getUint16(t['OS/2']) >= 2 ? v.getInt16(t['OS/2'] + 88) : asc * .7;
  const italicAngle = t.post ? v.getInt32(t.post + 4) / 65536 : 0;
  return { bytes, upm, bbox, asc, desc, adv, cmap, capH, italicAngle };
}

function fontFile(std, bold, italic) {
  const fam = FAMILY[std]; if (!fam) return null;
  const key = `../assets/vecfonts/${fam}-${bold ? 700 : 400}${italic ? 'i' : ''}.ttf`;
  if (!FILES[key]) return null;
  if (!parsed.has(key)) parsed.set(key, { ...parseTTF(b64bytes(FILES[key])), name: `${NAMES[fam]}-${bold ? 'Bold' : 'Regular'}${italic ? 'Italic' : ''}`, serif: fam === 'tinos', italic, fixed: fam === 'cousine' });
  return parsed.get(key);
}

/** font có đủ ký tự cho đoạn chữ không (tiếng Việt có dấu: dùng dạng dựng sẵn NFC) */
export const covers = (f, text) => [...text.normalize('NFC')].every(ch => ch === '\n' || f.cmap.has(ch.codePointAt(0)));

const hex4 = n => n.toString(16).padStart(4, '0').toUpperCase();
function utf16hex(cp) {
  if (cp < 0x10000) return hex4(cp);
  const c = cp - 0x10000; return hex4(0xd800 + (c >> 10)) + hex4(0xdc00 + (c & 0x3ff));
}

function makeEmbedder(f) {
  const used = new Map(), k = 1000 / f.upm;   // gid -> mã Unicode (cho ToUnicode)
  const emb = Object.create(CustomFontEmbedder.prototype);
  return Object.assign(emb, {
    fontName: f.name, customName: undefined, font: { characterSet: [...f.cmap.keys()] },
    encodeText(text) {
      let h = '';
      for (const ch of text.normalize('NFC')) {
        const cp = ch.codePointAt(0), g = f.cmap.get(cp) || 0;
        if (g && !used.has(g)) used.set(g, cp);
        h += hex4(g);
      }
      return PDFHexString.of(h);
    },
    widthOfTextAtSize(text, size) {
      let w = 0;
      for (const ch of text.normalize('NFC')) w += f.adv[f.cmap.get(ch.codePointAt(0)) || 0];
      return w * size / f.upm;
    },
    heightOfFontAtSize(size, o = {}) { return (f.asc - (o.descender === false ? 0 : f.desc)) * size / f.upm; },
    sizeOfFontAtHeight(h) { return h * f.upm / (f.asc - f.desc); },
    async embedIntoContext(ctx, ref) {
      const file = ctx.register(ctx.flateStream(f.bytes, { Length1: f.bytes.length }));
      const desc = ctx.register(ctx.obj({
        Type: 'FontDescriptor', FontName: f.name,
        Flags: (f.fixed ? 1 : 0) | (f.serif ? 2 : 0) | 32 | (f.italic ? 64 : 0),
        FontBBox: f.bbox.map(x => Math.round(x * k)), ItalicAngle: f.italicAngle,
        Ascent: Math.round(f.asc * k), Descent: Math.round(f.desc * k), CapHeight: Math.round(f.capH * k), StemV: 80,
        FontFile2: file,
      }));
      const gids = [...used.keys()].sort((a, b) => a - b), W = [];
      for (const g of gids) W.push(g, [Math.round(f.adv[g] * k)]);
      const cid = ctx.register(ctx.obj({
        Type: 'Font', Subtype: 'CIDFontType2', BaseFont: f.name,
        CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 },
        FontDescriptor: desc, W, DW: Math.round(f.adv[0] * k), CIDToGIDMap: 'Identity',
      }));
      let cm = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n'
        + '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000><FFFF>\nendcodespacerange\n';
      for (let i = 0; i < gids.length; i += 100) {
        const part = gids.slice(i, i + 100);
        cm += `${part.length} beginbfchar\n${part.map(g => `<${hex4(g)}> <${utf16hex(used.get(g))}>`).join('\n')}\nendbfchar\n`;
      }
      cm += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend';
      const toUni = ctx.register(ctx.flateStream(cm));
      ctx.assign(ref, ctx.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: f.name, Encoding: 'Identity-H', DescendantFonts: [cid], ToUnicode: toUni }));
    },
  });
}

/** PDFFont có dấu tiếng Việt cho văn bản `out`, cùng khổ chữ với font chuẩn std; null nếu không có / thiếu ký tự */
export function embedVecFont(out, cache, std, bold, italic, text) {
  const f = fontFile(std, bold, italic);
  if (!f || !covers(f, text)) return null;
  const key = 'ttf:' + f.name;
  if (!cache.has(key)) {
    const font = PDFFont.of(out.context.nextRef(), out, makeEmbedder(f));
    out.fonts.push(font);   // để pdf-lib nhúng font khi lưu (save -> embedAll)
    cache.set(key, font);
  }
  return cache.get(key);
}
