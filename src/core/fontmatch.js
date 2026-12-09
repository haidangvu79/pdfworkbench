// Tìm font để viết lại chữ cho giống chữ gốc trong PDF. Thứ tự ưu tiên:
//   1. font nhúng trong chính file PDF — nếu nó có đủ mọi ký tự cần gõ (font nhúng thường chỉ chứa
//      các ký tự đã dùng trong file: "subset")                                    -> giống hệt
//   2. font cài trên máy có đúng tên đó (Chrome / Edge trên máy tính, người dùng cho phép) -> giống hệt
//   3. font miễn phí cùng kích thước chữ (metric-compatible): Arimo≈Arial/Helvetica, Tinos≈Times,
//      Cousine≈Courier, Carlito≈Calibri, Caladea≈Cambria, Gelasio≈Georgia          -> rất gần, cùng độ rộng
//   4. theo nhóm (có chân / không chân / đơn cách)                                -> gần
import { store } from './store.js';
import { ensureFonts } from './lazyfonts.js';

// ---------- tên font ----------
const ALIAS = [ // [mẫu tên gốc, tên hiển thị / tên cho Word, font thay thế]
  [/^(arial|arialmt|helvetica|helv|arimo|liberationsans|nimbussans|nimbussansl|freesans|swiss)$/, 'Arial', 'Arimo'],
  [/^(times|timesnewroman|timesroman|tinos|liberationserif|nimbusroman|nimbusromno9l|freeserif|timesnewromanps)$/, 'Times New Roman', 'Tinos'],
  [/^(courier|couriernew|cousine|liberationmono|nimbusmono|freemono|couriernewps)$/, 'Courier New', 'Cousine'],
  [/^(calibri|carlito)$/, 'Calibri', 'Carlito'],
  [/^(cambria|caladea)$/, 'Cambria', 'Caladea'],
  [/^(georgia|gelasio)$/, 'Georgia', 'Gelasio'],
];
const SERIF = /times|serif|roman|georgia|garamond|cambria|palatino|bookman|book ?antiqua|century|minion|baskerville|caslon|caladea|tinos|gelasio|didot|bodoni|cochin|charter|merriweather|source ?serif|noto ?serif|pt ?serif|droid ?serif/i;
const MONO = /mono|courier|consol|menlo|monaco|cousine|code|typewriter|lucida ?console|fixed/i;

/** "ABCDEF+TimesNewRomanPS-BoldItalicMT" -> { family: 'Times New Roman', bold, italic, ps: 'TimesNewRomanPS-BoldItalicMT' } */
export function parseFontName(raw = '') {
  const ps = String(raw).replace(/^[A-Z]{6}\+/, '').trim();
  let base = ps, style = '';
  const m = ps.match(/^(.*?)[-,](.*)$/);
  if (m) { base = m[1]; style = m[2]; }
  // kiểu chữ dính liền tên: "ArialBold", "Calibri Bold", "TimesNewRomanPSMT"
  const sm = base.match(/^(.*?)(Bold|Italic|Oblique|Black|Heavy|Semibold|SemiBold|Light|Medium|Regular)+$/);
  if (sm && sm[1].length > 2) { style = base.slice(sm[1].length) + style; base = sm[1]; }
  base = base.replace(/(PSMT|PS|MT)$/, '').replace(/\s+(Bold|Italic|Regular)$/i, '');
  const bold = /bold|black|heavy|semibold|demi/i.test(style) || /bold|black|heavy/i.test(base);
  const italic = /italic|oblique|kursiv/i.test(style) || /italic|oblique/i.test(base);
  const key = base.toLowerCase().replace(/[^a-z0-9]/g, '');
  const alias = ALIAS.find(([re]) => re.test(key));
  // CamelCase -> có dấu cách: "SegoeUI" -> "Segoe UI", "OpenSans" -> "Open Sans"
  const spaced = base.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/[_]+/g, ' ').trim()
    .replace(/^Deja Vu\b/, 'DejaVu').replace(/\bP T\b/, 'PT').replace(/\bI T C\b/, 'ITC');
  return { ps, family: alias ? alias[1] : spaced || 'Arial', display: spaced || alias?.[1] || 'Arial', similar: alias?.[2] || null, bold, italic };
}

/** Tên font cho Word (Word tự dùng font đó nếu máy có) */
export const wordFontName = raw => parseFontName(raw).family;

/** Font thay thế cùng kích thước (hoặc theo nhóm) */
export function similarFamily(raw, hint = '') {
  const f = parseFontName(raw);
  if (f.similar) return f.similar;
  const s = f.family + ' ' + hint;
  return MONO.test(s) ? 'Cousine' : SERIF.test(s) && !/sans/i.test(s) ? 'Tinos' : 'Arimo';
}
const STACK = { Arimo: 'Arimo, "Inter UI", sans-serif', Tinos: 'Tinos, Gelasio, serif', Cousine: 'Cousine, monospace', Carlito: 'Carlito, Arimo, sans-serif', Caladea: 'Caladea, Tinos, serif', Gelasio: 'Gelasio, Tinos, serif' };

// ---------- 1. font nhúng trong PDF ----------
const embedded = new Map(); // "src|loadedName" -> Promise<{ family, has(cp) } | null>

async function embeddedFace(srcId, page, loadedName) {
  const k = srcId + '|' + loadedName;
  if (!embedded.has(k)) embedded.set(k, (async () => {
    if (!page.commonObjs.has(loadedName)) await page.getOperatorList();
    if (!page.commonObjs.has(loadedName)) return null;
    const f = page.commonObjs.get(loadedName);
    if (!f || f.isType3Font || f.missingFile) return null;
    const family = 'pdfw-' + Math.random().toString(36).slice(2, 8) + '-' + loadedName;
    if (f.data?.length) { // dữ liệu font (pdf.js đã chuyển sang OpenType, bảng cmap có mã Unicode)
      const data = f.data.slice ? f.data.slice() : f.data;
      const face = new FontFace(family, data);
      await face.load(); document.fonts.add(face);
      return { family, has: canvasHas(family) };
    }
    // không có dữ liệu (đã giải phóng): dùng font pdf.js đã nạp vào trang, tên = loadedName
    if ([...document.fonts].some(ff => ff.family.replace(/"/g, '') === loadedName)) return { family: loadedName, has: canvasHas(loadedName) };
    return null;
  })().catch(() => null));
  return embedded.get(k);
}

// font có ký tự này không: đo cùng ký tự với 3 font dự phòng khác nhau; nếu font chính có ký tự thì các kết quả bằng nhau
// (font dự phòng phải nạp xong trước khi đo: xem preloadProbe)
let probe = null;
const PROBES = ['Cousine', 'Tinos', '"Dancing Script"'];
const preloadProbe = text => Promise.all(PROBES.map(f => document.fonts.load(`100px ${f}`, text || 'a').catch(() => null)));
const canvasHas = family => cp => {
  probe ??= document.createElement('canvas').getContext('2d');
  const ch = String.fromCodePoint(cp), w = fb => { probe.font = `100px "${family}", ${fb}`; return probe.measureText(ch).width; };
  return Math.abs(w('Cousine') - w('Tinos')) < .01 && Math.abs(w('Cousine') - w('"Dancing Script"')) < .01;
};

// ---------- 2. font cài trên máy (Local Font Access, Chrome/Edge máy tính) ----------
let localList = null; // FontData[] sau khi người dùng cho phép
const localFaces = new Map();
export const canUseLocalFonts = () => typeof window !== 'undefined' && 'queryLocalFonts' in window;
export const localFontsAllowed = () => !!localList;
/** Phải gọi trong một lần bấm của người dùng (trình duyệt hỏi quyền) */
export async function allowLocalFonts() {
  if (!canUseLocalFonts()) return false;
  try { localList = await window.queryLocalFonts(); return true; } catch { return false; }
}
async function localFace(raw) {
  if (!localList?.length) return null;
  const f = parseFontName(raw), want = f.ps.toLowerCase().replace(/[^a-z0-9]/g, '');
  const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  let hit = localList.find(x => norm(x.postscriptName) === want);
  if (!hit) { // cùng họ + đúng đậm / nghiêng
    const fam = localList.filter(x => norm(x.family) === norm(f.family));
    hit = fam.find(x => /bold/i.test(x.style) === f.bold && /italic|oblique/i.test(x.style) === f.italic) || null;
  }
  if (!hit) return null;
  if (!localFaces.has(hit.postscriptName)) localFaces.set(hit.postscriptName, (async () => {
    const family = 'pwlocal-' + hit.postscriptName;
    const face = new FontFace(family, await (await hit.blob()).arrayBuffer());
    await face.load(); document.fonts.add(face);
    return { family, label: hit.fullName, has: canvasHas(family) };
  })().catch(() => null));
  return localFaces.get(hit.postscriptName);
}

// ---------- chọn font ----------
/**
 * @param p          trang trên bàn
 * @param fontName   tên font của mảnh chữ (pdf.js, = loadedName)
 * @param text       chữ sẽ viết (để kiểm tra font có đủ ký tự)
 * @returns { css, weight, style, source: 'pdf'|'local'|'similar', name, similar, missing: string }
 */
export async function resolveFont(p, fontName, text) {
  ensureFonts('pdf', 'hand'); // font thay thế + font dùng để dò ký tự
  const s = store.sources.get(p.src);
  let raw = '', hint = '', face = null, flags = {};
  if (s?.kind === 'pdf' && fontName) {
    const page = await s.js.getPage(p.idx + 1);
    if (!page.commonObjs.has(fontName)) await page.getOperatorList();
    const f = page.commonObjs.has(fontName) ? page.commonObjs.get(fontName) : null;
    raw = f?.name || ''; hint = f?.fallbackName || '';
    face = await embeddedFace(p.src, page, fontName);
    flags = { bold: !!(f?.bold || f?.black), italic: !!f?.italic };
  }
  const info = parseFontName(raw);
  const bold = info.bold || !!flags.bold, italic = info.italic || !!flags.italic;
  const chars = [...new Set([...String(text).replace(/\s/g, '')])];
  await preloadProbe(chars.join(''));
  const missingIn = fc => chars.filter(ch => !fc.has(ch.codePointAt(0))).join('');
  const sim = similarFamily(raw, hint), simCss = STACK[sim];
  const base = { name: info.display, similar: sim, bold, italic };
  if (face) {
    const miss = missingIn(face);
    if (!miss) return { ...base, css: `"${face.family}", ${simCss}`, weight: 400, style: 'normal', source: 'pdf', missing: '' };
    base.missing = miss;
  } else base.missing = '';
  const lf = await localFace(raw);
  if (lf && !missingIn(lf)) return { ...base, css: `"${lf.family}", ${simCss}`, weight: 400, style: 'normal', source: 'local', local: lf.label };
  return { ...base, css: simCss, weight: bold ? 700 : 400, style: italic ? 'italic' : 'normal', source: 'similar', embeddedMissing: !!face };
}
