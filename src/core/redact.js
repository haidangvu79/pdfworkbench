// Che thông tin "chỉ đúng vùng": thay vì biến cả trang thành ảnh, sửa trực tiếp nội dung trang PDF:
//   - chữ: bỏ từng ký tự nằm dưới ô che (thay bằng khoảng dịch tương đương để chữ còn lại không xê dịch);
//   - hình vẽ vector nằm gọn trong ô che: bỏ;
//   - form XObject (nội dung lồng): xử lý đệ quy, dùng bản sao đã sửa;
//   - chú thích (link, ô form…) chạm ô che, ảnh thu nhỏ của trang (/Thumb): bỏ;
//   - thẻ ActualText / Alt của đoạn có ký tự bị bỏ: bỏ (nếu không chữ cũ vẫn đọc được qua đó).
// Không chắc chắn được (ảnh / ảnh nhúng nằm dưới ô che, font lạ, hình vẽ phức tạp cắt ngang ô che…)
// -> báo unsafe, trang đó được chuyển thành ảnh như trước. Kết quả còn được KIỂM TRA LẠI (output.js:
// verifyRedactions) bằng pdf.js: không còn ký tự nào dưới ô che + phần ngoài ô che giống hệt bản gốc;
// sai lệch -> cũng chuyển thành ảnh. Nên trong mọi trường hợp chữ dưới ô che đều bị xoá thật.
import { PDFName, PDFArray, PDFDict, PDFNumber, PDFRawStream, PDFStream, decodePDFRawStream } from 'pdf-lib';
import { Font, Encodings } from '@pdf-lib/standard-fonts';

// ---------- hình học ----------
export const I = [1, 0, 0, 1, 0, 0];
export const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
export const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export const quad = (m, x0, y0, x1, y1) => [ap(m, x0, y0), ap(m, x1, y0), ap(m, x1, y1), ap(m, x0, y1)];
export function area(p) { let s = 0; for (let i = 0; i < p.length; i++) { const [a, b] = p[i], [c, d] = p[(i + 1) % p.length]; s += a * d - b * c; } return Math.abs(s) / 2; }
/** cắt đa giác lồi `subj` theo đa giác lồi `clip` (Sutherland–Hodgman) */
function clipPoly(subj, clip) {
  let out = subj;
  const ccw = (() => { let s = 0; for (let i = 0; i < clip.length; i++) { const [a, b] = clip[i], [c, d] = clip[(i + 1) % clip.length]; s += a * d - b * c; } return s > 0; })();
  for (let i = 0; i < clip.length && out.length; i++) {
    const A = clip[i], B = clip[(i + 1) % clip.length], inp = out; out = [];
    const side = P => { const v = (B[0] - A[0]) * (P[1] - A[1]) - (B[1] - A[1]) * (P[0] - A[0]); return ccw ? v : -v; };
    for (let j = 0; j < inp.length; j++) {
      const P = inp[j], Q = inp[(j + 1) % inp.length], sp = side(P), sq = side(Q);
      if (sp >= 0) out.push(P);
      if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); out.push([P[0] + t * (Q[0] - P[0]), P[1] + t * (Q[1] - P[1])]); }
    }
  }
  return out;
}
export const overlapArea = (a, b) => { const c = clipPoly(a, b); return c.length > 2 ? area(c) : 0; };
export function inside(poly, [x, y]) {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) r = !r;
  }
  return r;
}
const bboxOf = pts => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } return [x0, y0, x1, y1]; };
const boxPoly = ([x0, y0, x1, y1]) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

// ---------- đọc nội dung trang (lexer) ----------
const isWS = c => c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
const isDelim = c => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
const KEYWORDS = new Set(['true', 'false', 'null']);

class Lexer {
  constructor(b) { this.b = b; this.p = 0; }
  skip() {
    const b = this.b;
    for (;;) {
      while (this.p < b.length && isWS(b[this.p])) this.p++;
      if (b[this.p] === 37) { while (this.p < b.length && b[this.p] !== 10 && b[this.p] !== 13) this.p++; continue; }
      return;
    }
  }
  /** một đối tượng (toán hạng) hoặc { op } */
  next() {
    this.skip();
    const b = this.b; if (this.p >= b.length) return null;
    const c = b[this.p];
    if (c === 47) { // /Name
      let s = ''; this.p++;
      while (this.p < b.length && !isWS(b[this.p]) && !isDelim(b[this.p])) {
        if (b[this.p] === 35 && this.p + 2 < b.length) { s += String.fromCharCode(parseInt(String.fromCharCode(b[this.p + 1], b[this.p + 2]), 16)); this.p += 3; }
        else s += String.fromCharCode(b[this.p++]);
      }
      return { t: 'name', v: s };
    }
    if (c === 40) return { t: 's', v: this.literal() };
    if (c === 60 && b[this.p + 1] === 60) { this.p += 2; const d = new Map(); for (;;) { this.skip(); if (b[this.p] === 62 && b[this.p + 1] === 62) { this.p += 2; return { t: 'd', v: d }; } const k = this.next(); if (!k) return { t: 'd', v: d }; const v = this.next(); d.set(k.v, v); } }
    if (c === 60) { this.p++; let h = ''; while (this.p < b.length && b[this.p] !== 62) { if (!isWS(b[this.p])) h += String.fromCharCode(b[this.p]); this.p++; } this.p++; if (h.length % 2) h += '0'; const u = new Uint8Array(h.length / 2); for (let i = 0; i < u.length; i++) u[i] = parseInt(h.substr(i * 2, 2), 16); return { t: 's', v: u }; }
    if (c === 91) { this.p++; const a = []; for (;;) { this.skip(); if (this.p >= b.length) return { t: 'a', v: a }; if (b[this.p] === 93) { this.p++; return { t: 'a', v: a }; } const o = this.next(); if (!o || o.op) return { t: 'a', v: a }; a.push(o); } }
    if (c === 93 || c === 62 || c === 41 || c === 123 || c === 125) { this.p++; return this.next(); } // ký tự lạc: bỏ qua
    let s = ''; const st = this.p;
    while (this.p < b.length && !isWS(b[this.p]) && !isDelim(b[this.p])) s += String.fromCharCode(b[this.p++]);
    if (this.p === st) { this.p++; return this.next(); }
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return { t: 'n', v: parseFloat(s) };
    if (/^[+-]?[\d.]+$/.test(s)) return { t: 'n', v: parseFloat(s.replace(/^([+-]?)\.*/, '$1')) || 0 };
    if (KEYWORDS.has(s)) return { t: 'k', v: s };
    return { op: s };
  }
  literal() {
    const b = this.b, out = []; let depth = 1; this.p++;
    while (this.p < b.length) {
      const c = b[this.p++];
      if (c === 92) {
        const e = b[this.p++];
        const map = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12, 40: 40, 41: 41, 92: 92 };
        if (e in map) out.push(map[e]);
        else if (e >= 48 && e <= 55) { let v = e - 48; for (let k = 0; k < 2 && b[this.p] >= 48 && b[this.p] <= 55; k++) v = v * 8 + b[this.p++] - 48; out.push(v & 255); }
        else if (e === 13) { if (b[this.p] === 10) this.p++; }
        else if (e !== 10) out.push(e);
      } else if (c === 40) { depth++; out.push(c); }
      else if (c === 41) { if (--depth === 0) break; out.push(c); }
      else out.push(c);
    }
    return Uint8Array.from(out);
  }
}

/** danh sách lệnh { op, args, s, e } (s..e: vị trí byte trong nội dung gốc) */
export function parseOps(b) {
  const L = new Lexer(b), ops = []; let args = [], s = -1;
  for (;;) {
    L.skip(); const pos = L.p;
    const o = L.next(); if (!o) break;
    if (s < 0) s = pos;
    if (!o.op) { args.push(o); continue; }
    if (o.op === 'BI') { // ảnh nhúng: BI <cặp khoá/giá trị> ID <dữ liệu> EI
      const d = new Map();
      for (;;) { const k = L.next(); if (!k || k.op === 'ID') break; d.set(k.v, L.next()); }
      L.p++; // 1 khoảng trắng sau ID
      let q = L.p;
      while (q < b.length - 1 && !(b[q] === 69 && b[q + 1] === 73 && (q === 0 || isWS(b[q - 1])) && (q + 2 >= b.length || isWS(b[q + 2]) || isDelim(b[q + 2])))) q++;
      L.p = Math.min(b.length, q + 2);
      ops.push({ op: 'BI', args: [{ t: 'd', v: d }], s, e: L.p });
    } else ops.push({ op: o.op, args, s, e: L.p });
    args = []; s = -1;
  }
  return ops;
}

// ---------- ghi lại toán hạng ----------
export const num = n => { const v = Math.round(n * 1000) / 1000; return Object.is(v, -0) ? '0' : String(v); };
export const hex = u => '<' + Array.from(u, x => x.toString(16).padStart(2, '0')).join('') + '>';
const nameOut = s => '/' + Array.from(s, ch => { const c = ch.charCodeAt(0); return c < 33 || c > 126 || '#()<>[]{}/%'.includes(ch) ? '#' + c.toString(16).padStart(2, '0') : ch; }).join('');
function ser(o) {
  if (!o) return 'null';
  switch (o.t) {
    case 'n': return num(o.v);
    case 'name': return nameOut(o.v);
    case 's': return hex(o.v);
    case 'a': return '[' + o.v.map(ser).join(' ') + ']';
    case 'd': return '<<' + [...o.v].map(([k, v]) => nameOut(k) + ' ' + ser(v)).join(' ') + '>>';
    default: return String(o.v);
  }
}

// ---------- font: tách mã ký tự + độ rộng ----------
const STD_ALIAS = [
  [/^(Helvetica|Arial|ArialMT|Arimo|LiberationSans)(?:[-,](.*))?$/i, 'Helvetica'],
  [/^(Times(?:-Roman)?|TimesNewRoman(?:PS)?(?:MT)?|Tinos|LiberationSerif)(?:[-,](.*))?$/i, 'Times'],
  [/^(Courier|CourierNew(?:PS)?(?:MT)?|Cousine|LiberationMono)(?:[-,](.*))?$/i, 'Courier'],
];
function stdFontFor(base) {
  base = base.replace(/^[A-Z]{6}\+/, '');
  if (/^Symbol/i.test(base)) return 'Symbol';
  if (/^ZapfDingbats/i.test(base)) return 'ZapfDingbats';
  for (const [re, fam] of STD_ALIAS) {
    const m = base.match(re); if (!m) continue;
    const st = (m[2] || '').toLowerCase(), b = /bold/.test(st), i = /italic|oblique/.test(st);
    if (fam === 'Times') return b && i ? 'Times-BoldItalic' : b ? 'Times-Bold' : i ? 'Times-Italic' : 'Times-Roman';
    return fam + (b && i ? '-BoldOblique' : b ? '-Bold' : i ? '-Oblique' : '');
  }
  return null;
}
let winAnsiNames = null;
export function winAnsi() {
  if (!winAnsiNames) {
    winAnsiNames = [];
    for (const cp of Encodings.WinAnsi.supportedCodePoints) { const { code, name } = Encodings.WinAnsi.encodeUnicodeCodePoint(cp); winAnsiNames[code] = name; }
  }
  return winAnsiNames;
}
const n = (d, k) => { const v = d?.lookup(PDFName.of(k)); return v instanceof PDFNumber ? v.asNumber() : undefined; };
const nm = (d, k) => { const v = d?.lookup(PDFName.of(k)); return v instanceof PDFName ? v.decodeText() : undefined; };

/** { twoByte, width(code) -> em, ok } — ok=false: không đọc chắc chắn được font này */
export function fontInfo(dict) {
  const sub = nm(dict, 'Subtype');
  if (sub === 'Type0') {
    const enc = nm(dict, 'Encoding');
    if (enc !== 'Identity-H') return { ok: false };
    const desc = dict.lookup(PDFName.of('DescendantFonts'), PDFArray)?.lookup(0, PDFDict);
    const DW = n(desc, 'DW') ?? 1000, W = desc?.lookup(PDFName.of('W'));
    const w = new Map();
    if (W instanceof PDFArray) {
      const a = W.asArray().map(x => desc.context.lookup(x));
      for (let i = 0; i < a.length;) {
        const c0 = a[i]?.asNumber?.(); if (c0 === undefined) break;
        if (a[i + 1] instanceof PDFArray) { a[i + 1].asArray().forEach((x, k) => w.set(c0 + k, desc.context.lookup(x)?.asNumber?.() ?? DW)); i += 2; }
        else { const c1 = a[i + 1]?.asNumber?.(), v = a[i + 2]?.asNumber?.(); if (c1 === undefined || v === undefined) break; for (let c = c0; c <= c1 && c - c0 < 65536; c++) w.set(c, v); i += 3; }
      }
    }
    const fdesc = desc?.lookup(PDFName.of('FontDescriptor'), PDFDict);
    return { ok: true, twoByte: true, width: c => (w.get(c) ?? DW) / 1000, ...vert(fdesc) };
  }
  const fdesc = dict.lookup(PDFName.of('FontDescriptor'));
  const fd = fdesc instanceof PDFDict ? fdesc : undefined;
  const widths = dict.lookup(PDFName.of('Widths')), first = n(dict, 'FirstChar') ?? 0, missing = n(fd, 'MissingWidth') ?? 0;
  if (sub === 'Type3') {
    const fm = dict.lookup(PDFName.of('FontMatrix'), PDFArray)?.asArray().map(x => dict.context.lookup(x).asNumber()) || [.001, 0, 0, .001, 0, 0];
    if (!(widths instanceof PDFArray) || fm[1] || fm[2]) return { ok: false };
    const arr = widths.asArray().map(x => dict.context.lookup(x)?.asNumber?.() ?? 0);
    return { ok: true, twoByte: false, width: c => (arr[c - first] ?? 0) * fm[0], asc: .8, desc: -.2 };
  }
  if (widths instanceof PDFArray) {
    const arr = widths.asArray().map(x => dict.context.lookup(x)?.asNumber?.() ?? missing);
    return { ok: true, twoByte: false, width: c => (c >= first && c - first < arr.length ? arr[c - first] : missing) / 1000, ...vert(fd) };
  }
  // font chuẩn (14 font) không có bảng độ rộng: lấy số đo chuẩn theo bảng mã
  const std = stdFontFor(nm(dict, 'BaseFont') || '');
  if (!std) return { ok: false };
  const F = Font.load(std), enc = dict.lookup(PDFName.of('Encoding'));
  let names = [];
  const builtin = () => { const r = []; for (const m of F.CharMetrics) if (m.C >= 0) r[m.C] = m.N; return r; };
  const encName = enc instanceof PDFName ? enc.decodeText() : enc instanceof PDFDict ? nm(enc, 'BaseEncoding') : undefined;
  if (encName === 'WinAnsiEncoding' && std !== 'Symbol' && std !== 'ZapfDingbats') names = winAnsi().slice();
  else if (!encName || encName === 'StandardEncoding' || std === 'Symbol' || std === 'ZapfDingbats') names = builtin();
  else return { ok: false }; // MacRoman… hiếm gặp
  const diff = enc instanceof PDFDict ? enc.lookup(PDFName.of('Differences')) : null;
  if (diff instanceof PDFArray) {
    let code = 0;
    for (const x of diff.asArray().map(v => dict.context.lookup(v))) {
      if (x instanceof PDFNumber) code = x.asNumber(); else if (x instanceof PDFName) names[code++] = x.decodeText();
    }
  }
  return { ok: true, twoByte: false, std: true, names, width: c => (F.getWidthOfGlyph(names[c] || '') ?? 0) / 1000, asc: .75, desc: -.2 };
}
function vert(fd) {
  const a = n(fd, 'Ascent'), d = n(fd, 'Descent');
  return { asc: a > 0 && a < 1500 ? Math.min(a / 1000, .9) : .75, desc: d < 0 && d > -800 ? Math.max(d / 1000, -.3) : -.2 };
}

// ---------- xử lý nội dung ----------
export const bytesOf = s => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
export function streamBytes(obj) {
  if (obj instanceof PDFRawStream) return decodePDFRawStream(obj).decode();
  if (obj?.getUnencodedContents) return obj.getUnencodedContents();
  throw new Error('stream');
}
const MAX_DEPTH = 8;

/**
 * Lọc một dòng nội dung (của trang hoặc form XObject).
 * ctx: { polys, doc, removedQuads, fontCache, unsafe, counter }
 * trả về bytes mới, hoặc null nếu không đổi gì
 */
function filterContent(bytes, res, gs0, ctx, depth) {
  const ops = parseOps(bytes), repl = new Map(), drop = new Set(), localRenames = [];
  const stack = []; let gs = { ...gs0 }, Tm = I, Tlm = I;
  let path = [], pathPts = [], segs = 0, clip = false, hasCurve = false;
  const mc = []; const taintedMc = new Set();
  const fontsDict = res?.lookup(PDFName.of('Font'));
  const xobjDict = res?.lookup(PDFName.of('XObject'));
  const props = res?.lookup(PDFName.of('Properties'));
  const hit = q => ctx.polys.some(p => overlapArea(q, p) > 0);
  let changed = false;

  const font = () => {
    if (!gs.fontName || !(fontsDict instanceof PDFDict)) return null;
    const d = fontsDict.lookup(PDFName.of(gs.fontName));
    if (!(d instanceof PDFDict)) return null;
    if (!ctx.fontCache.has(d)) { let fi; try { fi = fontInfo(d); } catch { fi = { ok: false }; } ctx.fontCache.set(d, fi); }
    return ctx.fontCache.get(d);
  };

  /** items: [Uint8Array | number]; trả về items mới nếu có ký tự bị bỏ */
  function show(items) {
    const f = font();
    let removedAny = false, gapOpen = false; const outItems = [];
    if (!f || !f.ok) {
      // không đọc được font: nếu đoạn chữ có thể chạm ô che -> không an toàn
      const Trm = mul(mul([gs.fs * gs.Th, 0, 0, gs.fs, 0, gs.Ts], Tm), gs.ctm);
      const len = items.reduce((s, it) => s + (typeof it === 'number' ? 0 : it.length), 0);
      if (hit(quad(Trm, -2, -1, len + 2, 2))) ctx.unsafe ||= 'font';
      return null;
    }
    if (!gs.fs) { ctx.unsafe ||= 'font-size'; return null; }
    const Trm0 = [gs.fs * gs.Th, 0, 0, gs.fs, 0, gs.Ts];
    for (const it of items) {
      if (typeof it === 'number') {
        Tm = mul([1, 0, 0, 1, -it / 1000 * gs.fs * gs.Th, 0], Tm);
        if (gapOpen) outItems[outItems.length - 1] += it; else outItems.push(it); // khoảng dịch gốc nằm giữa vùng bị bỏ: gộp luôn
        continue;
      }
      let cur = [];
      const step = f.twoByte ? 2 : 1;
      for (let i = 0; i + step <= it.length; i += step) {
        const code = f.twoByte ? (it[i] << 8) | it[i + 1] : it[i];
        const w0 = f.width(code);
        const tw = !f.twoByte && code === 32 ? gs.Tw : 0;
        const adv = (w0 * gs.fs + gs.Tc + tw) * gs.Th;
        const M = mul(mul(Trm0, Tm), gs.ctm);
        // phần lõi của ký tự (bỏ bớt phần trên / dưới để không ăn sang dòng bên cạnh)
        const gw = Math.max(w0, .05);
        const core = quad(M, 0, Math.max(f.desc, -.15), gw, Math.min(f.asc, .7));
        const ca = area(core);
        const kill = ca > 0 ? ctx.polys.some(p => overlapArea(core, p) >= .4 * ca) : ctx.polys.some(p => inside(p, ap(M, gw / 2, .3)));
        if (kill) {
          removedAny = true;
          ctx.removedQuads.push(quad(M, 0, f.desc, gw, f.asc));
          if (cur.length) { outItems.push(Uint8Array.from(cur)); cur = []; }
          // gộp các khoảng của ký tự liền nhau bị bỏ thành MỘT số: nếu ghi từng số, độ rộng từng ký tự
          // (vd. 556 = chữ số, 722 = 'D') để lộ nội dung đã che
          const gap = -adv / gs.Th / gs.fs * 1000, last = outItems.length - 1;
          if (gapOpen && typeof outItems[last] === 'number') outItems[last] += gap; else outItems.push(gap);
          gapOpen = true;
        } else { for (let k = 0; k < step; k++) cur.push(it[i + k]); gapOpen = false; }
        Tm = mul([1, 0, 0, 1, adv, 0], Tm);
      }
      if (cur.length) outItems.push(Uint8Array.from(cur));
    }
    if (removedAny) for (const k of mc) taintedMc.add(k);
    return removedAny ? outItems : null;
  }
  const tj = items => '[' + items.map(x => typeof x === 'number' ? num(x) : hex(x)).join(' ') + '] TJ';
  const nextLine = () => { Tlm = mul([1, 0, 0, 1, 0, -gs.TL], Tlm); Tm = Tlm; };

  ops.forEach((o, idx) => {
    const a = o.args, v = k => a[k]?.v;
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
      case 'Tm': if (a.length === 6) { Tlm = Tm = a.map(x => x.v); } break;
      case 'T*': nextLine(); break;
      case 'Tj': { const r = show([v(0) || new Uint8Array()]); if (r) { repl.set(idx, tj(r)); changed = true; } break; }
      case 'TJ': { const r = show((v(0) || []).map(x => x.t === 'n' ? x.v : x.t === 's' ? x.v : 0)); if (r) { repl.set(idx, tj(r)); changed = true; } break; }
      case "'": { nextLine(); const r = show([v(0) || new Uint8Array()]); if (r) { repl.set(idx, 'T* ' + tj(r)); changed = true; } break; }
      case '"': { gs.Tw = v(0) ?? 0; gs.Tc = v(1) ?? 0; nextLine(); const r = show([v(2) || new Uint8Array()]); if (r) { repl.set(idx, `${num(gs.Tw)} Tw ${num(gs.Tc)} Tc T* ${tj(r)}`); changed = true; } break; }
      case 'm': case 'l': case 'c': case 'v': case 'y': case 'h': {
        path.push(idx); segs++;
        if (o.op === 'c' || o.op === 'v' || o.op === 'y') hasCurve = true;
        for (let k = 0; k + 1 < a.length; k += 2) pathPts.push(ap(gs.ctm, a[k].v, a[k + 1].v));
        break;
      }
      case 're': {
        path.push(idx); segs += 4;
        const [x, y, w, h] = a.map(t => t.v);
        if (a.length === 4) pathPts.push(...quad(gs.ctm, x, y, x + w, y + h));
        break;
      }
      case 'W': case 'W*': clip = true; path.push(idx); break;
      case 'S': case 's': case 'f': case 'F': case 'f*': case 'B': case 'B*': case 'b': case 'b*': case 'n': {
        if (o.op !== 'n' && pathPts.length) {
          const bb = bboxOf(pathPts), bp = boxPoly(bb);
          if (hit(bp)) {
            const within = ctx.polys.some(p => bp.every(pt => inside(p, pt)));
            if (within && !clip) { for (const k of path) drop.add(k); drop.add(idx); changed = true; }
            else if (segs > 40 || (hasCurve && (bb[2] - bb[0]) < 150 && (bb[3] - bb[1]) < 150)) {
              // đường cong nhỏ/vừa (chữ đã đổi thành nét vẽ / chữ ký vector) hoặc hình phức tạp cắt ngang ô che
              ctx.unsafe ||= 'vector';
            }
          }
        }
        path = []; pathPts = []; segs = 0; clip = false; hasCurve = false;
        break;
      }
      case 'BI': if (hit(quad(gs.ctm, 0, 0, 1, 1))) ctx.unsafe ||= 'image'; break;
      case 'Do': {
        const name = v(0), xo = xobjDict instanceof PDFDict ? xobjDict.lookup(PDFName.of(name)) : null;
        if (!(xo instanceof PDFStream)) break;
        const st = nm(xo.dict, 'Subtype');
        if (st === 'Image') { if (hit(quad(gs.ctm, 0, 0, 1, 1))) ctx.unsafe ||= 'image'; break; }
        if (st !== 'Form') break;
        const mArr = xo.dict.lookup(PDFName.of('Matrix'));
        const M = mArr instanceof PDFArray ? mArr.asArray().map(x => xo.dict.context.lookup(x)?.asNumber?.() ?? 0) : I;
        const fctm = mul(M, gs.ctm);
        const bb = xo.dict.lookup(PDFName.of('BBox'));
        const bbv = bb instanceof PDFArray ? bb.asArray().map(x => xo.dict.context.lookup(x)?.asNumber?.() ?? 0) : null;
        if (bbv && !hit(quad(fctm, bbv[0], bbv[1], bbv[2], bbv[3]))) break; // form không chạm ô che
        if (depth >= MAX_DEPTH) { ctx.unsafe ||= 'depth'; break; }
        let fb; try { fb = streamBytes(xo); } catch { ctx.unsafe ||= 'stream'; break; }
        const fres = xo.dict.lookup(PDFName.of('Resources'));
        const r = filterContent(fb, fres instanceof PDFDict ? fres : res, { ...gs, ctm: fctm }, ctx, depth + 1);
        if (r) {
          const d = {};
          for (const [k, val] of xo.dict.entries()) { const key = k.decodeText(); if (!['Length', 'Filter', 'DecodeParms'].includes(key)) d[key] = val; }
          const ref = ctx.doc.context.register(ctx.doc.context.flateStream(r, d));
          const newName = `PWR${++ctx.counter.n}`;
          xobjDict.set(PDFName.of(newName), ref);
          const rn = { dict: xobjDict, from: name, to: newName, deletable: false };
          ctx.renamed.push(rn); localRenames.push(rn);
          repl.set(idx, `${nameOut(newName)} Do`); changed = true;
        }
        break;
      }
      case 'BDC': case 'BMC': mc.push(idx); break;
      case 'EMC': mc.pop(); break;
      default: break;
    }
  });

  // đoạn đánh dấu có ký tự bị bỏ: bỏ ActualText / Alt / E (chữ thay thế vẫn chứa nội dung cũ)
  for (const k of taintedMc) {
    const o = ops[k]; if (o.op !== 'BDC' || drop.has(k)) continue;
    const tag = o.args[0], pr = o.args[1];
    const strip = m => { const c = new Map(m); for (const key of ['ActualText', 'Alt', 'E']) c.delete(key); return c; };
    if (pr?.t === 'd' && ['ActualText', 'Alt', 'E'].some(x => pr.v.has(x))) { repl.set(k, `${ser(tag)} ${ser({ t: 'd', v: strip(pr.v) })} BDC`); changed = true; }
    else if (pr?.t === 'name' && props instanceof PDFDict) {
      const pd = props.lookup(PDFName.of(pr.v));
      if (pd instanceof PDFDict && ['ActualText', 'Alt', 'E'].some(x => pd.has(PDFName.of(x)))) {
        const mcid = pd.lookup(PDFName.of('MCID'));
        repl.set(k, `${ser(tag)} ${mcid instanceof PDFNumber ? `<</MCID ${mcid.asNumber()}>>` : '<<>>'} BDC`); changed = true;
      }
    }
  }
  if (!changed) return null;
  const parts = [];
  ops.forEach((o, idx) => {
    if (drop.has(idx)) return;
    parts.push(repl.has(idx) ? bytesOf(repl.get(idx)) : bytes.subarray(o.s, o.e), bytesOf('\n'));
  });
  const len = parts.reduce((s, p) => s + p.length, 0), out = new Uint8Array(len);
  let off = 0; for (const p of parts) { out.set(p, off); off += p.length; }
  // tên form gốc không còn được dùng ở mức này -> bỏ được (khi hoàn tất), để bản gốc không còn nằm trong file
  for (const r of localRenames) r.deletable = !usesName(out, r.from);
  return out;
}

/**
 * Che vùng trên một trang (đối tượng PDFPage của pdf-lib). polys: các ô che, toạ độ PDF của trang.
 * Trả về { ok, reason, removedQuads, restore() } — ok=false: không làm được an toàn, trang giữ nguyên.
 * Gọi TRƯỚC khi vẽ lớp phủ (chữ ký, ô đen…) lên trang.
 */
export function redactPage(doc, page, polys) {
  const node = page.node, ctx = { polys, doc, removedQuads: [], fontCache: new Map(), unsafe: null, counter: { n: 0 }, renamed: [] };
  const contents = node.get(PDFName.of('Contents'));
  const looked = doc.context.lookup(contents);
  const refs = looked instanceof PDFArray ? looked.asArray() : [contents];
  let bytes;
  try {
    const chunks = refs.map(r => streamBytes(doc.context.lookup(r)));
    const len = chunks.reduce((s, c) => s + c.length + 1, 0); bytes = new Uint8Array(len);
    let off = 0; for (const c of chunks) { bytes.set(c, off); off += c.length; bytes[off++] = 10; }
  } catch { return { ok: false, reason: 'stream' }; }
  const res = node.Resources?.() || node.lookup(PDFName.of('Resources'));
  let out;
  try { out = filterContent(bytes, res instanceof PDFDict ? res : undefined, { ctm: I, fontName: null, fs: 0, Tc: 0, Tw: 0, Th: 1, TL: 0, Ts: 0 }, ctx, 0); }
  catch (e) { return { ok: false, reason: 'parse:' + e.message }; }
  if (ctx.unsafe) { for (const r of ctx.renamed) r.dict.delete(PDFName.of(r.to)); return { ok: false, reason: ctx.unsafe }; }
  const newRef = doc.context.register(doc.context.flateStream(out || bytes));
  node.set(PDFName.of('Contents'), doc.context.obj([newRef]));
  page.contentStream = undefined; page.contentStreamRef = undefined; // pdf-lib: lần vẽ sau tạo dòng nội dung mới
  return {
    ok: true, removedQuads: ctx.removedQuads, changed: !!out,
    /** trả lại nội dung gốc (khi kiểm tra lại thấy sai) */
    restore() {
      const arr = doc.context.lookup(node.get(PDFName.of('Contents')));
      if (arr instanceof PDFArray) { const i = arr.indexOf(newRef); if (i >= 0) { arr.remove(i); refs.slice().reverse().forEach(r => arr.insert(i, r)); } }
    },
    /** sau khi kiểm tra đạt: bỏ những thứ còn chứa nội dung cũ */
    finalize() {
      for (const r of ctx.renamed) if (r.deletable) r.dict.delete(PDFName.of(r.from));
      node.delete(PDFName.of('Thumb'));
      node.delete(PDFName.of('PieceInfo'));
      const annots = node.lookup(PDFName.of('Annots'));
      if (annots instanceof PDFArray) {
        for (let i = annots.size() - 1; i >= 0; i--) {
          const a = annots.lookup(i);
          const rc = a instanceof PDFDict ? a.lookup(PDFName.of('Rect')) : null;
          if (!(rc instanceof PDFArray)) continue;
          const [x0, y0, x1, y1] = rc.asArray().map(x => doc.context.lookup(x)?.asNumber?.() ?? 0);
          const q = boxPoly([Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]);
          if (polys.some(p => overlapArea(q, p) > 0)) annots.remove(i);
        }
      }
    },
  };
}
const usesName = (bytes, name) => parseOps(bytes).some(o => o.op === 'Do' && o.args[0]?.v === name);
