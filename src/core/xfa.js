// Form XFA "động" (Adobe LiveCycle, vd: formulaire de demande d'habilitation…).
// Loại PDF này không có nội dung trang thật: trang chỉ ghi "Please wait…", form được
// Adobe Reader dựng từ XML. pdf.js (enableXfa) dựng lại form thành HTML; ở đây:
//   - renderXfaPage(): dựng một trang (sửa được các ô) vào một khung
//   - rasterXfa():     chụp trang thành canvas (SVG foreignObject) để dùng như trang ảnh
//   - saveXfa():       ghi giá trị đã sửa vào lại form (vẫn là form Adobe)
import { PDFDocument, PDFName } from 'pdf-lib';
import { pdfjsLib, openPdf } from './pdfjs.js';
import xfaCss from './xfa.css?raw';

// bản chụp: bỏ nền xanh của ô nhập, viền "bắt buộc", thanh cuộn
const RASTER_CSS = '.xfaLayer{--xfa-unfocused-field-background:none}.xfaLayer *:required{outline:none}textarea{overflow:hidden;resize:none}select{appearance:none;-webkit-appearance:none;background-image:none}';
const linkService = { addLinkAttributes() {}, getDestinationHash: () => '#', getAnchorUrl: () => '#', eventBus: { dispatch() {} } };

let styled = false;
function ensureStyle() {
  if (styled) return;
  const st = document.createElement('style'); st.textContent = xfaCss; document.head.append(st); styled = true;
}

export const openXfaDoc = (bytes, password) => openPdf({ data: bytes.slice(), enableXfa: true, ...(password !== undefined ? { password } : {}) });

/** Danh sách chọn do script Adobe nạp (pdf.js không chạy script) -> rỗng.
 *  Ô rỗng: đổi thành ô chữ để vẫn thấy và sửa được giá trị; giá trị lạ: thêm vào danh sách. */
function fixSelects(node) {
  if (!node || typeof node !== 'object') return;
  if (node.name === 'select') {
    const a = node.attributes || {}, v = a.value, opts = (node.children || []).filter(o => o.name === 'option');
    if (!opts.length) {
      node.name = 'input';
      node.attributes = { ...a, type: 'text', class: ['xfaTextfield'], value: v ?? '' };
      node.children = [];
      return;
    }
    if (v != null && !opts.some(o => o.attributes?.value === v)) node.children.push({ name: 'option', attributes: { value: v }, value: v });
  }
  (node.children || []).forEach(fixSelects);
}

/** Dựng trang idx vào div (div được đặt cỡ theo trang). intent: 'display' (sửa được) | 'print' */
export async function renderXfaPage(s, idx, div, scale = 1, intent = 'display') {
  ensureStyle();
  const page = await s.js.getPage(idx + 1), vp = page.getViewport({ scale });
  const html = await page.getXfa(); fixSelects(html);
  div.style.width = vp.width + 'px'; div.style.height = vp.height + 'px';
  const inner = document.createElement('div'); div.replaceChildren(inner);
  pdfjsLib.XfaLayer.render({ viewport: vp.clone({ dontFlip: true }), div: inner, xfaHtml: html, annotationStorage: s.js.annotationStorage, linkService, intent });
  return vp;
}

const toDataURL = blob => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });

export class XfaRasterError extends Error {}

/** Trang XFA -> canvas, tỉ lệ `scale` so với kích thước trang (1 = 72 dpi). */
export async function rasterXfa(s, idx, scale) {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-30000px;top:0;pointer-events:none;contain:strict;width:3000px;height:3000px';
  document.body.append(host);
  try {
    const box = document.createElement('div'); box.style.cssText = 'position:relative;background:#fff;overflow:hidden'; host.append(box);
    const vp = await renderXfaPage(s, idx, box, 1, 'print');
    const clone = box.cloneNode(true);
    // giá trị đang nhập nằm ở thuộc tính DOM, không nằm trong HTML -> chép sang thuộc tính
    const from = box.querySelectorAll('input,textarea,select'), to = clone.querySelectorAll('input,textarea,select');
    from.forEach((el, i) => {
      const d = to[i];
      if (el.type === 'checkbox' || el.type === 'radio') d.toggleAttribute('checked', el.checked);
      else if (el.tagName === 'TEXTAREA') d.textContent = el.value;
      else if (el.tagName === 'SELECT') [...d.options].forEach((o, j) => o.toggleAttribute('selected', j === el.selectedIndex));
      else d.setAttribute('value', el.value);
    });
    await Promise.all([...clone.querySelectorAll('img')].map(async im => {
      const u = im.getAttribute('src'); if (!u || u.startsWith('data:')) return;
      if (!u.startsWith('blob:')) { im.remove(); return; }
      try { im.setAttribute('src', await toDataURL(await (await fetch(u)).blob())); } catch { im.remove(); }
    }));
    const w = Math.ceil(vp.width), h = Math.ceil(vp.height);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">`
      + `<div xmlns="http://www.w3.org/1999/xhtml"><style>${(xfaCss + RASTER_CSS).replace(/</g, '&lt;')}</style>${new XMLSerializer().serializeToString(clone)}</div></foreignObject></svg>`;
    const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await img.decode();
    const c = document.createElement('canvas'); c.width = Math.round(w * scale); c.height = Math.round(h * scale);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    try { g.getImageData(0, 0, 1, 1); } catch { throw new XfaRasterError('tainted'); } // Safari cũ: không cho đọc lại ảnh
    return c;
  } finally { host.remove(); }
}

/** Bytes PDF đã ghi giá trị mới vào form (vẫn là form XFA, mở bằng Adobe Reader).
 *  Bỏ chữ ký "quyền mở rộng" của Adobe (/Perms): file đã sửa thì chữ ký đó hết hiệu lực
 *  và Reader sẽ báo lỗi khi mở. */
export async function saveXfa(s) {
  const bytes = await s.js.saveDocument();
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    if (!doc.catalog.has(PDFName.of('Perms'))) return bytes;
    doc.catalog.delete(PDFName.of('Perms'));
    return await doc.save({ useObjectStreams: false });
  } catch (e) { console.warn(e); return bytes; }
}

/** Sau khi sửa: ghi vào bytes của nguồn và mở lại (để lịch sử phiên lưu đúng bản mới). */
export async function commitXfa(s) {
  const bytes = await saveXfa(s), old = s.js;
  s.bytes = bytes.slice(); s.js = await openXfaDoc(bytes);
  s.blobKey = undefined; s.v = (s.v || 0) + 1;
  setTimeout(() => old.destroy(), 10000);
  return bytes;
}
