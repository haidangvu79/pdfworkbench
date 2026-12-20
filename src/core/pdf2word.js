// PDF -> Word: dựng lại đoạn văn từ lớp chữ của PDF (pdf.js), kèm ảnh cắt từ trang.
// Không phải bản sao bố cục: ưu tiên chữ sửa được, đúng thứ tự đọc.
//   - chữ: gom mảnh -> dòng -> đoạn; giữ cỡ chữ, đậm / nghiêng, căn giữa, thụt lề, khoảng cách giữa đoạn
//   - 2 cột: phát hiện khe dọc giữa trang -> đọc hết cột trái rồi cột phải
//   - ảnh: lấy vị trí từ danh sách lệnh vẽ, cắt từ ảnh render của trang, chèn đúng chỗ theo chiều dọc
//   - trang không có chữ (scan) -> dùng kết quả OCR nếu đã chạy, không thì chèn cả trang thành ảnh
//   - bảng: chưa nhận dạng (thành các dòng có tab)
import { store } from './store.js';
import { pdfjsLib } from './pdfjs.js';
import { ocrCache } from './textlayer.js';
import { buildDocx } from './docx.js';
import { pageToCanvas } from './output.js';
import { step } from './output.js';
import { rotRect } from './crop.js';
import { wordFontName } from './fontmatch.js';

const { Util, OPS } = pdfjsLib;
const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const toBytes = (c, mime, q) => new Promise(r => c.toBlob(b => b.arrayBuffer().then(a => r(new Uint8Array(a))), mime, q));

function fontInfo(page, fontName, styles) {
  let f = null;
  try { f = page.commonObjs.has(fontName) ? page.commonObjs.get(fontName) : null; } catch { /* chưa nạp */ }
  const name = f?.name || '', fam = (styles[fontName]?.fontFamily || '') + ' ' + name;
  const bold = f?.bold || f?.black || /bold|black|heavy|semibold|demi/i.test(name);
  const italic = f?.italic || /italic|oblique/i.test(name);
  // tên font thật (Word tự dùng nếu máy có); không có tên thì theo nhóm
  const font = name ? wordFontName(name) : /courier|mono/i.test(fam) ? 'Courier New' : /times|serif|roman|georgia|garamond|cambria/i.test(fam) && !/sans/i.test(fam) ? 'Times New Roman' : 'Arial';
  return { bold: !!bold, italic: !!italic, font };
}

/** Mảnh chữ của trang (toạ độ pt, gốc trên-trái, theo hướng hiển thị của PDF) */
async function textItems(page, vp) {
  const tc = await page.getTextContent();
  const items = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue; // mảnh chỉ có dấu cách (pdf.js chèn vào khe): khoảng cách tính lại theo vị trí
    const m = Util.transform(vp.transform, it.transform);
    const size = Math.hypot(m[2], m[3]);
    if (!(size > 1)) continue;
    const horiz = Math.abs(m[1]) < Math.abs(m[0]) * .2; // chỉ xử lý chữ nằm ngang; chữ xoay vẫn giữ nhưng không gom dòng chính xác
    const w = it.width * vp.scale;
    items.push({ str: it.str, x: m[4], base: m[5], w: horiz ? w : 0, size, top: m[5] - size * .85, fontName: it.fontName, ...fontInfo(page, it.fontName, tc.styles) });
  }
  return items;
}

/** Giá trị đã điền trong form (AcroForm) -> mảnh chữ, vì lớp chữ của PDF không chứa chúng */
async function formItems(page, vp, storage) {
  const out = [];
  for (const a of await page.getAnnotations().catch(() => [])) {
    if (a.subtype !== 'Widget' || !a.rect) continue;
    let v = storage?.getValue?.(a.id, { value: a.fieldValue })?.value ?? a.fieldValue;
    if (a.checkBox || a.radioButton) { if (v == null || v === 'Off' || v === false || (a.radioButton && v !== a.buttonValue && v !== true)) continue; v = '☒'; }
    if (Array.isArray(v)) v = v.join(', ');
    if (typeof v !== 'string' || !v.trim()) continue;
    const [x1, y1, x2, y2] = Util.normalizeRect(a.rect);
    const pa = Util.applyTransform([x1, y1], vp.transform), pb = Util.applyTransform([x2, y2], vp.transform);
    const x = Math.min(pa[0], pb[0]), top = Math.min(pa[1], pb[1]), h = Math.abs(pb[1] - pa[1]), w = Math.abs(pb[0] - pa[0]);
    const size = Math.min(12, Math.max(7, (a.textSize || h * .7)));
    v.split(/\r\n|\r|\n/).forEach((str, i) => { if (str.trim()) out.push({ str, x: x + 2, base: top + Math.min(h, size * 1.2) * (i + 1) - size * .2, w: Math.min(w, str.length * size * .5), size, top: top + size * 1.2 * i, bold: false, italic: false, font: 'Arial' }); });
  }
  return out;
}

/** Vị trí các ảnh trên trang (pt, gốc trên-trái) */
async function imageBoxes(page, vp) {
  const ops = await page.getOperatorList();
  const boxes = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i], a = ops.argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() || ctm;
    else if (fn === OPS.transform) ctm = Util.transform(ctm, a);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(ctm); if (Array.isArray(a?.[0]) && a[0].length === 6) ctm = Util.transform(ctm, a[0]); }
    else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() || ctm;
    else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintJpegXObject) {
      const m = Util.transform(vp.transform, ctm);
      const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([u, v]) => [m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5]]);
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      const x0 = Math.max(0, Math.min(...xs)), y0 = Math.max(0, Math.min(...ys)), x1 = Math.min(vp.width, Math.max(...xs)), y1 = Math.min(vp.height, Math.max(...ys));
      if (x1 - x0 > vp.width * .04 && y1 - y0 > vp.height * .02) boxes.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }
  }
  // gộp ảnh trùng / chồng lên nhau (ảnh + mặt nạ, ảnh cắt lát)
  const out = [];
  for (const b of boxes.sort((p, q) => p.y - q.y || p.x - q.x)) {
    const o = out.find(c => b.x < c.x + c.w && c.x < b.x + b.w && b.y < c.y + c.h + 2 && c.y < b.y + b.h + 2);
    if (o) { const x = Math.min(o.x, b.x), y = Math.min(o.y, b.y); o.w = Math.max(o.x + o.w, b.x + b.w) - x; o.h = Math.max(o.y + o.h, b.y + b.h) - y; o.x = x; o.y = y; }
    else out.push({ ...b });
  }
  return out;
}

/** Mảnh chữ -> dòng (mỗi dòng có thể gồm nhiều "đoạn ngang" cách nhau khe lớn) */
function toLines(items) {
  const lines = [];
  for (const it of [...items].sort((a, b) => a.base - b.base || a.x - b.x)) {
    const l = lines.find(l => Math.abs(l.base - it.base) < Math.min(l.size, it.size) * .45);
    if (l) { l.items.push(it); l.size = Math.max(l.size, it.size); }
    else lines.push({ base: it.base, size: it.size, items: [it] });
  }
  for (const l of lines) { l.items.sort((a, b) => a.x - b.x); segment(l, 1.2); }
  return lines.sort((a, b) => a.base - b.base);
}

/** Chia dòng thành các "đoạn ngang" khi khe giữa 2 mảnh > em × cỡ chữ */
function segment(l, em) {
  l.segs = [];
  for (const it of l.items) {
    const s = l.segs[l.segs.length - 1], gap = s ? it.x - s.x1 : 0;
    if (!s || gap > l.size * em) l.segs.push({ x0: it.x, x1: it.x + it.w, items: [it], gapBefore: gap });
    else { s.items.push(it); s.x1 = Math.max(s.x1, it.x + it.w); }
  }
  l.x0 = l.segs[0].x0; l.x1 = Math.max(...l.segs.map(s => s.x1));
  l.top = Math.min(...l.items.map(i => i.top));
  return l;
}

/** Tìm khe giữa 2 cột (x, pt) hoặc null */
function gutter(lines, W) {
  const segs = lines.flatMap(l => l.segs);
  if (segs.length < 12) return null;
  const step = 4, n = Math.ceil(W / step), cover = new Array(n).fill(0);
  for (const s of segs) for (let i = Math.floor(s.x0 / step); i <= Math.min(n - 1, Math.floor(s.x1 / step)); i++) cover[i]++;
  let best = null;
  for (let i = Math.floor(n * .3); i < n * .7; i++) {
    if (cover[i] > segs.length * .04) continue;
    let j = i; while (j + 1 < n * .7 && cover[j + 1] <= segs.length * .04) j++;
    if ((j - i + 1) * step >= 8 && (!best || cover[i] < best.c)) best = { x: (i + j + 1) / 2 * step, c: cover[i] };
    i = j;
  }
  if (!best) return null;
  const L = segs.filter(s => s.x1 <= best.x), R = segs.filter(s => s.x0 >= best.x);
  const wide = a => median(a.map(s => s.x1 - s.x0)) >= W * .2; // cột chữ thật (bảng: ô hẹp -> không tính)
  return L.length >= segs.length * .25 && R.length >= segs.length * .25 && L.length >= 6 && R.length >= 6 && wide(L) && wide(R) ? best.x : null;
}

/** Dòng (đã thuộc 1 cột) -> các đoạn văn */
function paragraphs(lines, colX0, colX1) {
  const steps = [];
  for (let i = 1; i < lines.length; i++) { const d = lines[i].base - lines[i - 1].base; if (d > 0 && Math.abs(lines[i].size - lines[i - 1].size) < 1) steps.push(d / lines[i].size); }
  const lead = Math.min(1.8, Math.max(1.05, median(steps) || 1.2)); // khoảng dòng thường gặp (theo em)
  const width = colX1 - colX0;
  const paras = [];
  let cur = null;
  lines.forEach((l, i) => {
    const prev = lines[i - 1];
    const gap = prev ? (l.base - prev.base) / l.size : 99;
    const sameSize = prev && Math.abs(l.size - prev.size) <= Math.max(.6, prev.size * .12);
    const prevShort = prev && prev.x1 < colX0 + width * .75 && /[.:;!?…»)]\s*$/.test(lineText(prev));
    const bullet = /^\s*([•·▪‣◦●■]|[–—*-]\s|\d{1,2}[.)]\s|[a-z][.)]\s)/.test(lineText(l));
    const breakHere = !cur || bullet || !sameSize || gap > lead * 1.35 || prevShort || l.segs.length > 1 || prev.segs.length > 1
      || Math.abs(l.x0 - prev.x0) > l.size * 3 && !(i >= 2 && Math.abs(l.x0 - lines[i - 2].x0) < l.size) // thụt dòng đầu thì vẫn cùng đoạn
        && !(Math.abs((l.x0 + l.x1) / 2 - (prev.x0 + prev.x1) / 2) < l.size && l.x0 > colX0 + width * .08); // 2 dòng cùng căn giữa
    if (breakHere) { cur = { lines: [l], gapBefore: prev ? (l.top - (prev.base + prev.size * .25)) : 0 }; paras.push(cur); }
    else cur.lines.push(l);
  });
  return { paras, lead };
}

const lineText = l => l.items.map(i => i.str).join('');

/** Ghép các mảnh của một dòng thành runs (thêm dấu cách khi có khe, tab giữa các đoạn ngang) */
function lineRuns(l, sizeOf) {
  const runs = [];
  const push = (text, it, tab = false) => {
    const r = runs[runs.length - 1], st = { bold: it.bold, italic: it.italic, size: sizeOf(it.size), font: it.font };
    if (!tab && r && !r.tab && r.bold === st.bold && r.italic === st.italic && r.size === st.size && r.font === st.font) r.text += text;
    else runs.push({ text, tab, ...st });
  };
  l.segs.forEach((s, si) => {
    let prevEnd = null, prevStr = '';
    s.items.forEach((it, ii) => {
      let text = it.str;
      if (ii === 0 && si > 0) { push(text, it, true); prevEnd = it.x + it.w; prevStr = text; return; }
      if (prevEnd != null && it.x - prevEnd > it.size * .18 && !/\s$/.test(prevStr) && !/^\s/.test(text)) text = ' ' + text;
      push(text, it);
      prevEnd = it.x + it.w; prevStr = text;
    });
  });
  return runs;
}

const ptRound = v => Math.round(v * 2) / 2;

/** Trang PDF có chữ -> blocks */
async function pdfPageBlocks(p, s, crop, opts) {
  const page = await s.js.getPage(p.idx + 1);
  const rotation = (page.rotate + (p.rot || 0)) % 360;
  const vp = page.getViewport({ scale: 1, rotation });
  const W = vp.width, H = vp.height;
  let items = [...await textItems(page, vp), ...await formItems(page, vp, s.js.annotationStorage)];
  const inCrop = (x, y) => !crop || (x >= crop.x0 && x <= crop.x1 && y >= crop.y0 && y <= crop.y1);
  items = items.filter(i => inCrop(i.x + i.w / 2, i.base - i.size / 2));
  let imgs = opts.images ? await imageBoxes(page, vp) : [];
  imgs = imgs.filter(b => inCrop(b.x + b.w / 2, b.y + b.h / 2) && !(b.w * b.h > W * H * .7)); // ảnh nền cả trang: bỏ
  const lines = toLines(items);
  const minX = Math.min(...lines.map(l => l.x0), ...imgs.map(b => b.x), W * .12);
  const maxX = Math.max(...lines.map(l => l.x1), ...imgs.map(b => b.x + b.w), W * .88);
  const minY = Math.min(...lines.map(l => l.top), ...imgs.map(b => b.y), H * .1);
  const margins = { left: Math.max(18, Math.min(minX, 90)), right: Math.max(18, Math.min(W - maxX, 90)), top: Math.max(18, Math.min(minY - 2, 90)), bottom: 36 };
  const avail = W - margins.left - margins.right;
  // chữ quá rộng so với khổ giấy (vd: mảnh chữ ước lượng sai) -> thu cỡ chữ nhẹ để không tràn dòng
  const sizeOf = sz => ptRound(Math.min(72, Math.max(5, sz)));

  const g = gutter(lines, W);
  const units = []; // { y, col, kind, ... }: trộn đoạn văn và ảnh theo thứ tự đọc
  const addParas = (ls, cx0, cx1, col) => {
    // trong 1 cột: dòng dàn đều 2 bên (chạm mép phải) không tách; còn lại tách khi khe > 2,5 em (cột bảng, nhãn … giá trị)
    const edge = Math.max(...ls.map(l => l.x1)); // mép phải thật của chữ trong cột
    const maxGap = l => Math.max(0, ...l.items.slice(1).map((it, i) => it.x - (l.items[i].x + l.items[i].w)));
    ls = ls.map(l => segment({ ...l }, l.x1 >= edge - l.size * 1.5 && maxGap(l) < l.size * 4 ? Infinity : 2.5));
    const { paras, lead } = paragraphs(ls, cx0, cx1);
    for (const pa of paras) units.push({ y: pa.lines[0].top, col, kind: 'p', pa, lead, cx0, cx1 });
  };
  if (!g) addParas(lines, margins.left, W - margins.right, 0);
  else {
    // tách từng dòng theo khe giữa 2 cột; đoạn ngang vắt qua khe (tiêu đề) = toàn chiều rộng
    const left = [], right = [], full = [];
    const sub = (l, segs) => ({ ...l, segs, items: segs.flatMap(s => s.items), x0: segs[0].x0, x1: Math.max(...segs.map(s => s.x1)) });
    for (const l of lines) {
      if (l.segs.some(s => s.x0 < g - 2 && s.x1 > g + 2)) { full.push(l); continue; }
      const a = l.segs.filter(s => s.x1 <= g + 2), b = l.segs.filter(s => s.x0 >= g - 2);
      if (a.length) left.push(sub(l, a));
      if (b.length) right.push(sub(l, b));
    }
    const colTop = Math.min(...left.map(l => l.top), ...right.map(l => l.top));
    addParas(full.filter(l => l.top < colTop), margins.left, W - margins.right, 0);
    addParas(left, margins.left, g, 1);
    addParas(right, g, W - margins.right, 2);
    addParas(full.filter(l => l.top >= colTop), margins.left, W - margins.right, 3);
  }
  for (const b of imgs) units.push({ y: b.y, col: g ? (b.x + b.w / 2 < g ? 1 : 2) : 0, kind: 'img', b });
  units.sort((a, b) => a.col - b.col || a.y - b.y);
  // khung cột trong Word: cột trái bắt đầu ở lề trái, cột phải ở chỗ chữ cột phải bắt đầu
  let colSpace = 0, rightStart = 0;
  if (g) {
    const L1 = units.filter(u => u.col === 1), R1 = units.filter(u => u.col === 2);
    const leftEnd = Math.max(...L1.map(u => u.pa ? Math.max(...u.pa.lines.map(l => l.x1)) : u.b.x + u.b.w), margins.left + 1);
    rightStart = Math.min(...R1.map(u => u.pa ? Math.min(...u.pa.lines.map(l => l.x0)) : u.b.x), g);
    colSpace = Math.max(6, rightStart - leftEnd);
    for (const u of units) if (u.col === 1) u.cx0 = margins.left; else if (u.col === 2) { u.cx0 = rightStart; u.cx1 = W - margins.right; }
  }
  if (globalThis.__P2W_DEBUG) console.log('P2W', JSON.stringify({ g, W, margins, units: units.filter(u => u.pa).map(u => ({ col: u.col, cx: [u.cx0, u.cx1], lines: u.pa.lines.map(l => [Math.round(l.x0), Math.round(l.x1), l.segs.length, lineText(l).slice(0, 30)]) })) }));

  const parts = [{ cols: 1, blocks: [] }, { cols: 2, space: colSpace, blocks: [] }, { cols: 1, blocks: [] }];
  const partOf = col => parts[col === 0 ? 0 : col === 3 ? 2 : 1];
  let render = null, colBroken = false;
  const scale = 2; // ảnh cắt ở 144 dpi
  let lastBottom = 0, lastCol = null;
  for (const u of units) {
    if (u.col !== lastCol) { lastBottom = u.y; lastCol = u.col; }
    const before = Math.max(0, Math.min(72, u.y - lastBottom));
    const colStart = u.col === 2 ? rightStart : margins.left;
    const colW = u.col === 1 || u.col === 2 ? (avail - colSpace) / 2 : avail;
    let blk;
    if (u.kind === 'img') {
      render ??= await renderPage(page, scale, rotation);
      const c = document.createElement('canvas'), b = u.b;
      c.width = Math.max(1, Math.round(b.w * scale)); c.height = Math.max(1, Math.round(b.h * scale));
      c.getContext('2d').drawImage(render, b.x * scale, b.y * scale, b.w * scale, b.h * scale, 0, 0, c.width, c.height);
      const photo = c.width * c.height > 250_000;
      const data = await toBytes(c, photo ? 'image/jpeg' : 'image/png', .85);
      c.width = c.height = 0;
      const k = Math.min(1, colW / b.w);
      blk = { type: 'img', data, mime: photo ? 'image/jpeg' : 'image/png', wPt: b.w * k, hPt: b.h * k, indent: k < 1 ? 0 : Math.min(Math.max(0, b.x - colStart), colW - b.w), before };
      lastBottom = b.y + b.h;
    } else {
      const { pa, lead } = u;
      const L = pa.lines, first = L[0];
      const runs = [];
      L.forEach((l, i) => {
        const r = lineRuns(l, sizeOf);
        if (i > 0 && runs.length) {
          const prevR = runs[runs.length - 1];
          if (/[-‐]$/.test(prevR.text) && /^[a-zà-ỹ]/.test(r[0]?.text || '') && !/\s[-‐]$/.test(prevR.text)) prevR.text = prevR.text.slice(0, -1); // gạch nối cuối dòng
          else if (!/\s$/.test(prevR.text) && !/^\s/.test(r[0]?.text || '')) r[0] && (r[0].text = ' ' + r[0].text);
        }
        for (const x of r) { const pr = runs[runs.length - 1]; if (pr && !x.tab && !pr.tab && pr.bold === x.bold && pr.italic === x.italic && pr.size === x.size && pr.font === x.font) pr.text += x.text; else runs.push(x); }
      });
      // căn giữa: các dòng cách đều 2 mép cột, không chạm lề trái
      const colMid = (u.cx0 + u.cx1) / 2, cw = u.cx1 - u.cx0;
      const centered = L.every(l => Math.abs((l.x0 + l.x1) / 2 - colMid) < cw * .04) && L.some(l => l.x0 > u.cx0 + cw * .08) && L.every(l => l.segs.length === 1);
      const right = !centered && L.every(l => Math.abs(l.x1 - u.cx1) < first.size) && first.x0 > u.cx0 + cw * .4;
      const align = centered ? 'center' : right ? 'right' : 'left';
      const indent = align === 'left' ? Math.max(0, Math.min(...L.map(l => l.x0)) - colStart) : 0;
      // nhiều "đoạn ngang" trên 1 dòng (bảng, nhãn … giá trị): điểm dừng tab đúng vị trí
      const tabs = L.length === 1 && first.segs.length > 1 ? first.segs.slice(1).map(sg => sg.x0 - colStart).filter(x => x > indent + 2) : null;
      blk = { type: 'p', runs, align, indent, tabs, before, lineFactor: L.length > 1 ? Math.min(2, Math.max(1, lead / 1.17)) : 0 };
      lastBottom = L[L.length - 1].base + L[L.length - 1].size * .3;
    }
    const part = partOf(u.col);
    if (!part.blocks.length) blk.before = 0;
    if (u.col === 2 && !colBroken) { blk.colBreak = true; colBroken = true; blk.before = 0; }
    part.blocks.push(blk);
  }
  if (render) { render.width = render.height = 0; }
  page.cleanup();
  return { wPt: W, hPt: H, margins, parts: parts.filter(pt => pt.blocks.length) };
}

async function renderPage(page, scale, rotation) {
  const vp = page.getViewport({ scale, rotation });
  const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp }).promise;
  return c;
}

/** Trang không có chữ: dùng OCR (nếu đã chạy) hoặc chèn cả trang thành ảnh */
async function imagePageBlocks(p, wPt, hPt) {
  const ocr = ocrCache.get(p.src + ':' + p.idx);
  if (ocr?.lines?.length && (((p.rot || 0) % 360 + 360) % 360) === (ocr.rot || 0)) {
    const items = ocr.lines.map(l => ({ str: l.str, x: l.x * wPt, w: l.w * wPt, size: l.h * hPt * .8, base: (l.y + l.h * .85) * hPt, top: l.y * hPt, bold: false, italic: false, font: 'Arial' }));
    const lines = toLines(items).map(l => segment(l, 2.5));
    const margins = { left: 40, right: 40, top: 36, bottom: 36 };
    const { paras, lead } = paragraphs(lines, margins.left, wPt - margins.right);
    let lastBottom = 0;
    const blocks = paras.map(pa => {
      const L = pa.lines, before = Math.max(0, Math.min(72, L[0].top - lastBottom));
      lastBottom = L[L.length - 1].base + L[L.length - 1].size * .3;
      const runs = [];
      L.forEach((l, i) => lineRuns(l, sz => ptRound(Math.min(36, Math.max(7, sz)))).forEach((r, j) => { if (i > 0 && j === 0 && r.text) r.text = ' ' + r.text; runs.push(r); }));
      return { type: 'p', runs, before, indent: Math.max(0, Math.min(...L.map(l => l.x0)) - margins.left), lineFactor: L.length > 1 ? Math.min(2, Math.max(1, lead / 1.17)) : 0 };
    });
    return { wPt, hPt, margins, blocks, ocr: true };
  }
  return null;
}

/** Cả trang thành 1 ảnh (giữ nguyên hình, không sửa chữ được) */
async function wholePageImage(p, opts) {
  const c = await pageToCanvas(p, opts.dpi || 150);
  const data = await toBytes(c, 'image/jpeg', .85);
  const wPt = c.width / (opts.dpi || 150) * 72, hPt = c.height / (opts.dpi || 150) * 72;
  c.width = c.height = 0;
  return { wPt, hPt, margins: { left: 0, right: 0, top: 0, bottom: 0 }, blocks: [{ type: 'img', data, mime: 'image/jpeg', wPt: wPt - 1, hPt: hPt - 2, indent: 0, before: 0 }], image: true };
}

/**
 * pages (trang trên bàn) -> { blob, stats: { text, ocr, image } }
 * opts: { mode: 'text' | 'image', images: true }
 */
export async function pdfToDocx(pages, opts = {}, title = '') {
  const out = [], stats = { text: 0, ocr: 0, image: 0 };
  for (let i = 0; i < pages.length; i++) {
    await step('prog.word', i + 1, pages.length);
    const p = pages[i], s = store.sources.get(p.src);
    let pg = null;
    if (opts.mode !== 'image' && s.kind === 'pdf') {
      const page = await s.js.getPage(p.idx + 1), rot = ((p.rot || 0) % 360 + 360) % 360;
      const vp = page.getViewport({ scale: 1, rotation: (page.rotate + rot) % 360 });
      const r = p.crop && rotRect(p.crop, rot); // khung cắt: lưu theo hướng chưa xoay trên bàn
      const crop = r ? { x0: (r.cx - r.w / 2) * vp.width, x1: (r.cx + r.w / 2) * vp.width, y0: (r.cy - r.h / 2) * vp.height, y1: (r.cy + r.h / 2) * vp.height } : null;
      const tc = await page.getTextContent();
      if (tc.items.map(t => t.str).join('').trim().length >= 8 || s.form) { pg = await pdfPageBlocks(p, s, crop, { images: opts.images !== false }); stats.text++; }
      else { pg = await imagePageBlocks(p, vp.width, vp.height); if (pg) stats.ocr++; }
    }
    if (!pg) { pg = await wholePageImage(p, opts); stats.image++; }
    out.push(pg);
  }
  return { blob: buildDocx(out, { title }), stats };
}
