// Sửa chữ "tại chỗ": khi chỉ đổi vài ký tự trong một dòng (vd. 12/04/1985 -> 15/07/1985), thay thẳng mã ký tự
// trong nội dung trang PDF. Dùng ĐÚNG font và cỡ chữ của dòng đó (cùng lệnh Tf), và chỉ dùng những ký tự
// font đó đã có trong file (đã xuất hiện ở đâu đó trong tài liệu với cùng font) -> chắc chắn font có hình chữ.
// Phần còn lại của dòng không bị động tới, vẫn là chữ thật.
// Không làm được (ký tự mới chưa có trong font, đổi cả dấu cách, dòng đặt từng chữ riêng lẻ…) -> trả false,
// app dùng cách cũ (che dòng cũ + vẽ dòng mới). Kết quả còn được kiểm tra lại bằng pdf.js (output.js).
import { PDFName, PDFArray, PDFDict, PDFStream } from 'pdf-lib';
import { Encodings } from '@pdf-lib/standard-fonts';
import { parseOps, fontInfo, streamBytes, winAnsi, mul, ap, inside, I, num, hex, bytesOf } from './redact.js';

// ---------- mã ký tự -> chữ (ToUnicode / bảng mã) ----------
function utf16(hexs) {
  let s = '';
  for (let i = 0; i + 4 <= hexs.length; i += 4) s += String.fromCharCode(parseInt(hexs.substr(i, 4), 16));
  return s;
}
/** đọc CMap ToUnicode: Map mã -> chuỗi */
export function parseToUnicode(bytes) {
  const txt = Array.from(bytes, b => String.fromCharCode(b)).join(''), map = new Map();
  for (const blk of txt.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const m of blk[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) map.set(parseInt(m[1], 16), utf16(m[2]));
  for (const blk of txt.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of blk[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]*)>|\[([^\]]*)\])/g)) {
      const lo = parseInt(m[1], 16), hi = parseInt(m[2], 16);
      if (hi - lo > 65535) continue;
      if (m[3] !== undefined) {
        const base = m[3], last = parseInt(base.slice(-4), 16) || 0, head = base.slice(0, -4);
        for (let c = lo; c <= hi; c++) map.set(c, utf16(head + (last + c - lo).toString(16).padStart(4, '0')));
      } else {
        const arr = [...m[4].matchAll(/<([0-9a-fA-F]*)>/g)].map(x => utf16(x[1]));
        arr.forEach((u, k) => map.set(lo + k, u));
      }
    }
  }
  return map;
}
let nameToUni = null;
function glyphNameUni(name) {
  if (!name) return null;
  if (!nameToUni) {
    nameToUni = new Map();
    for (const cp of Encodings.WinAnsi.supportedCodePoints) { // tên chữ -> Unicode (160 cũng tên 'space': giữ U+0020)
      const { name: nm } = Encodings.WinAnsi.encodeUnicodeCodePoint(cp);
      if (nm && (!nameToUni.has(nm) || cp === 32)) nameToUni.set(nm, String.fromCodePoint(cp));
    }
  }
  if (/^uni[0-9A-F]{4}$/.test(name)) return String.fromCharCode(parseInt(name.slice(3), 16));
  return nameToUni.get(name) || null;
}

const fonts = new WeakMap();
/** thông tin font cho việc sửa tại chỗ: độ rộng, mã -> chữ, có nhúng font không */
function fontData(dict) {
  if (fonts.has(dict)) return fonts.get(dict);
  let d = { ok: false };
  try {
    const fi = fontInfo(dict);
    if (fi.ok) {
      const tu = dict.lookup(PDFName.of('ToUnicode'));
      let uni = tu instanceof PDFStream ? parseToUnicode(streamBytes(tu)) : null;
      const sub = dict.lookup(PDFName.of('Subtype'))?.decodeText?.();
      let fd = dict.lookup(PDFName.of('FontDescriptor'));
      if (sub === 'Type0') fd = dict.lookup(PDFName.of('DescendantFonts'), PDFArray)?.lookup(0, PDFDict)?.lookup(PDFName.of('FontDescriptor'));
      const embedded = fd instanceof PDFDict && ['FontFile', 'FontFile2', 'FontFile3'].some(k => fd.has(PDFName.of(k)));
      if (!uni && !fi.twoByte) {
        // không có ToUnicode: theo bảng mã (WinAnsi / Differences / bảng mã chuẩn của 14 font)
        const names = fi.names || encodingNames(dict);
        if (names) { uni = new Map(); names.forEach((nm, c) => { const u = glyphNameUni(nm); if (u) uni.set(c, u); }); }
      }
      if (uni) d = { ok: true, fi, uni, embedded, base: dict.lookup(PDFName.of('BaseFont'))?.decodeText?.() || '', twoByte: fi.twoByte };
    }
  } catch { d = { ok: false }; }
  fonts.set(dict, d);
  return d;
}
function encodingNames(dict) {
  const enc = dict.lookup(PDFName.of('Encoding'));
  const base = enc instanceof PDFName ? enc.decodeText() : enc instanceof PDFDict ? enc.lookup(PDFName.of('BaseEncoding'))?.decodeText?.() : undefined;
  if (base !== 'WinAnsiEncoding') return null;
  const names = winAnsi().slice(), diff = enc instanceof PDFDict ? enc.lookup(PDFName.of('Differences')) : null;
  if (diff instanceof PDFArray) {
    let code = 0;
    for (const x of diff.asArray().map(v => dict.context.lookup(v))) {
      if (typeof x?.asNumber === 'function') code = x.asNumber(); else if (x instanceof PDFName) names[code++] = x.decodeText();
    }
  }
  return names;
}

// ---------- đi qua nội dung, lấy từng ký tự ----------
/** gọi onGlyph({ op, item, off, len, code, font, uni, adv, c:[x,y] }) cho mọi ký tự của mọi lệnh vẽ chữ (không vào form XObject) */
function walk(ops, res, onGlyph) {
  const fontsDict = res?.lookup(PDFName.of('Font'));
  const stack = []; let gs = { ctm: I, fontName: null, fs: 0, Tc: 0, Tw: 0, Th: 1, TL: 0, Ts: 0 }, Tm = I, Tlm = I;
  const nextLine = () => { Tlm = mul([1, 0, 0, 1, 0, -gs.TL], Tlm); Tm = Tlm; };
  const show = (k, items) => {
    const d = gs.fontName && fontsDict instanceof PDFDict ? fontsDict.lookup(PDFName.of(gs.fontName)) : null;
    const f = d instanceof PDFDict ? fontData(d) : { ok: false };
    items.forEach((it, j) => {
      if (typeof it === 'number') { Tm = mul([1, 0, 0, 1, -it / 1000 * gs.fs * gs.Th, 0], Tm); return; }
      const step = f.twoByte ? 2 : 1;
      for (let i = 0; i + step <= it.length; i += step) {
        const code = f.twoByte ? (it[i] << 8) | it[i + 1] : it[i];
        const w0 = f.ok ? f.fi.width(code) : .5, tw = !f.twoByte && code === 32 ? gs.Tw : 0;
        const adv = (w0 * gs.fs + gs.Tc + tw) * gs.Th;
        const M = mul(mul([gs.fs * gs.Th, 0, 0, gs.fs, 0, gs.Ts], Tm), gs.ctm);
        onGlyph({ op: k, item: j, off: i, len: step, code, font: f.ok ? f : null, dict: d, uni: f.ok ? f.uni.get(code) : undefined, w0, c: ap(M, w0 / 2, .3) });
        Tm = mul([1, 0, 0, 1, adv, 0], Tm);
      }
    });
  };
  ops.forEach((o, k) => {
    const a = o.args, v = x => a[x]?.v;
    switch (o.op) {
      case 'q': stack.push({ ...gs }); break;
      case 'Q': if (stack.length) gs = stack.pop(); break;
      case 'cm': if (a.length === 6) gs.ctm = mul(a.map(x => x.v), gs.ctm); break;
      case 'BT': Tm = Tlm = I; break;
      case 'Tf': gs.fontName = v(0); gs.fs = v(1) ?? 0; break;
      case 'Tc': gs.Tc = v(0) ?? 0; break;
      case 'Tw': gs.Tw = v(0) ?? 0; break;
      case 'Tz': gs.Th = (v(0) ?? 100) / 100; break;
      case 'TL': gs.TL = v(0) ?? 0; break;
      case 'Ts': gs.Ts = v(0) ?? 0; break;
      case 'Td': Tlm = mul([1, 0, 0, 1, v(0) ?? 0, v(1) ?? 0], Tlm); Tm = Tlm; break;
      case 'TD': gs.TL = -(v(1) ?? 0); Tlm = mul([1, 0, 0, 1, v(0) ?? 0, v(1) ?? 0], Tlm); Tm = Tlm; break;
      case 'Tm': if (a.length === 6) Tlm = Tm = a.map(x => x.v); break;
      case 'T*': nextLine(); break;
      case 'Tj': show(k, [v(0) || new Uint8Array()]); break;
      case 'TJ': show(k, (v(0) || []).map(x => x.t === 'n' ? x.v : x.t === 's' ? x.v : 0)); break;
      case "'": nextLine(); show(k, [v(0) || new Uint8Array()]); break;
      case '"': gs.Tw = v(0) ?? 0; gs.Tc = v(1) ?? 0; nextLine(); show(k, [v(2) || new Uint8Array()]); break;
      default: break;
    }
  });
}

function pageContent(doc, page) {
  const node = page.node, contents = node.get(PDFName.of('Contents')), looked = doc.context.lookup(contents);
  const refs = looked instanceof PDFArray ? looked.asArray() : [contents];
  const chunks = refs.map(r => streamBytes(doc.context.lookup(r)));
  const len = chunks.reduce((s, c) => s + c.length + 1, 0), bytes = new Uint8Array(len);
  let off = 0; for (const c of chunks) { bytes.set(c, off); off += c.length; bytes[off++] = 10; }
  const res = node.Resources?.() || node.lookup(PDFName.of('Resources'));
  return { bytes, res: res instanceof PDFDict ? res : undefined, contents };
}

/** những ký tự mỗi font (theo tên BaseFont) đã dùng trong tài liệu nguồn: BaseFont -> Map(chữ -> mã) */
const usedCache = new WeakMap();
export function usedGlyphs(srcDoc) {
  if (usedCache.has(srcDoc)) return usedCache.get(srcDoc);
  const used = new Map();
  for (const pg of srcDoc.getPages()) {
    try {
      const { bytes, res } = pageContent(srcDoc, pg);
      walk(parseOps(bytes), res, g => {
        if (!g.font || !g.uni) return;
        let m = used.get(g.font.base); if (!m) used.set(g.font.base, m = new Map());
        if (!m.has(g.uni)) m.set(g.uni, g.code);
      });
    } catch { /* trang lỗi: bỏ qua */ }
  }
  usedCache.set(srcDoc, used);
  return used;
}

const strip = s => s.normalize('NFKC').replace(/\s+/g, '');

/**
 * Thử sửa tại chỗ các dòng `edits` ([{ poly, old, text }]) trên trang. used: kết quả usedGlyphs của tài liệu nguồn.
 * Trả về { done: Set(chỉ số edit làm được), restore() } — nội dung trang chỉ bị thay khi done không rỗng.
 */
export function editInPlace(doc, page, edits, used) {
  let pc;
  try { pc = pageContent(doc, page); } catch { return { done: new Set() }; }
  const ops = parseOps(pc.bytes), glyphs = [];
  walk(ops, pc.res, g => glyphs.push(g));
  const opItems = new Map();   // op -> items (mảng: Uint8Array | number) đang sửa
  const itemsOf = k => {
    if (!opItems.has(k)) {
      const o = ops[k], a = o.args;
      const raw = o.op === 'TJ' ? (a[0]?.v || []).map(x => x.t === 'n' ? x.v : x.t === 's' ? x.v : 0)
        : [(o.op === '"' ? a[2]?.v : a[0]?.v) || new Uint8Array()];
      opItems.set(k, raw.map(x => typeof x === 'number' ? x : Array.from(x)));
    }
    return opItems.get(k);
  };
  const pending = [];   // [{ k, item, off, len, bytes }] thay đổi trên từng chuỗi
  const done = new Set();
  edits.forEach((e, ei) => {
    const G = glyphs.filter(g => e.poly && inside(e.poly, g.c) && g.uni !== undefined && !/^\s*$/.test(g.uni));
    if (!G.length || G.some(g => !g.font || [...g.uni].length !== 1)) return;
    if (G.map(g => g.uni).join('').normalize('NFKC') !== strip(e.old)) return;
    // phần khác nhau giữa chữ cũ và chữ mới
    const o = e.old, n = e.text;
    let p = 0; while (p < o.length && p < n.length && o[p] === n[p]) p++;
    let s = 0; while (s < o.length - p && s < n.length - p && o[o.length - 1 - s] === n[n.length - 1 - s]) s++;
    const oldSeg = o.slice(p, o.length - s), newSeg = n.slice(p, n.length - s);
    // chỗ cũ có dấu cách / chữ mới xuống dòng: dùng cách cũ (thêm dấu cách thì được, nếu font có)
    if (/\s/.test(oldSeg) || /[^\S ]/.test(newSeg) || (!oldSeg && !newSeg)) return;
    const start = [...o.slice(0, p)].filter(ch => !/\s/.test(ch)).length;
    const seg = G.slice(start, start + [...oldSeg].length);
    const anchor = seg[0] || G[start - 1] || G[0];
    if (!anchor) return;
    if (seg.some(g => g.op !== anchor.op || g.item !== anchor.item || g.dict !== anchor.dict)) return; // nằm gọn trong 1 chuỗi
    const f = anchor.font, usedMap = used?.get(f.base);
    // mã cho từng chữ mới: chỉ chữ font này đã dùng trong file (chắc chắn có hình chữ); font không nhúng: theo bảng mã
    const codes = [];
    for (const ch of newSeg) {
      let c = usedMap?.get(ch);
      if (c === undefined && !f.embedded && !f.twoByte) for (const [code, u] of f.uni) if (u === ch) { c = code; break; }
      if (c === undefined) return;
      codes.push(c);
    }
    // độ rộng đổi mà phía sau còn chữ ở lệnh khác (đặt vị trí riêng) -> chữ sẽ đè / hở: dùng cách cũ
    const wOld = seg.reduce((a, g) => a + g.w0, 0), wNew = codes.reduce((a, c) => a + f.fi.width(c), 0);
    const last = seg.length ? seg[seg.length - 1] : anchor, after = G.slice(G.indexOf(last) + 1);
    if (Math.abs(wOld - wNew) > .002 && after.some(g => g.op !== anchor.op)) return;
    const bytes = codes.flatMap(c => f.twoByte ? [c >> 8, c & 255] : [c]);
    const off = seg.length ? seg[0].off : (G.indexOf(anchor) < start ? anchor.off + anchor.len : anchor.off);
    const len = seg.reduce((a, g) => a + g.len, 0);
    if (pending.some(x => x.k === anchor.op && x.item === anchor.item)) return; // 2 chỗ sửa trong cùng chuỗi: để đơn giản, dùng cách cũ
    pending.push({ k: anchor.op, item: anchor.item, off, len, bytes });
    done.add(ei);
  });
  if (!done.size) return { done };
  for (const x of pending) {
    const items = itemsOf(x.k), arr = items[x.item];
    arr.splice(x.off, x.len, ...x.bytes);
  }
  const parts = [];
  ops.forEach((o, k) => {
    if (opItems.has(k)) {
      const tj = '[' + opItems.get(k).map(x => typeof x === 'number' ? num(x) : hex(Uint8Array.from(x))).join(' ') + '] TJ';
      parts.push(bytesOf(o.op === "'" ? 'T* ' + tj : o.op === '"' ? `${num(o.args[0].v)} Tw ${num(o.args[1].v)} Tc T* ${tj}` : tj));
    } else parts.push(pc.bytes.subarray(o.s, o.e));
    parts.push(bytesOf('\n'));
  });
  const len = parts.reduce((a, b) => a + b.length, 0), out = new Uint8Array(len);
  let off = 0; for (const b of parts) { out.set(b, off); off += b.length; }
  const node = page.node, ref = doc.context.register(doc.context.flateStream(out));
  node.set(PDFName.of('Contents'), doc.context.obj([ref]));
  page.contentStream = undefined; page.contentStreamRef = undefined;
  return { done, restore() { node.set(PDFName.of('Contents'), pc.contents); page.contentStream = undefined; page.contentStreamRef = undefined; } };
}
