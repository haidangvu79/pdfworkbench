// Form PDF thường (AcroForm: CERFA, hồ sơ hành chính…): pdf.js dựng các ô nhập thật (HTML) trên trang,
// giá trị nằm trong annotationStorage của tài liệu; "lưu" = pdf.js ghi giá trị + hình hiển thị vào file.
// Khi xuất từ bàn làm việc, form được "làm phẳng": giá trị thành nội dung thường của trang, không sửa lại được.
import { PDFDocument, PDFName, PDFDict, PDFTextField, PDFDropdown, PDFOptionList, pushGraphicsState, popGraphicsState, translate, drawObject } from 'pdf-lib';
import { dataURLToBytes } from './util.js';
import { pdfjsLib, openPdf } from './pdfjs.js';
import annotCss from './annot.css?raw';

let styled = false;
const ensureStyle = () => { if (styled) return; const st = document.createElement('style'); st.textContent = annotCss; document.head.append(st); styled = true; };
const linkService = { addLinkAttributes() {}, getDestinationHash: () => '#', getAnchorUrl: () => '#', executeNamedAction() {}, executeSetOCGState() {}, eventBus: { dispatch() {} }, isInPresentationMode: false };

/** Tài liệu có ô form điền được không */
export async function hasFormFields(js) {
  try { const f = await js.getFieldObjects(); return !!f && Object.keys(f).length > 0; } catch { return false; }
}

/** Dựng trang idx (canvas + lớp ô nhập) vào div. */
export async function renderFormPage(s, idx, div, scale) {
  ensureStyle();
  const page = await s.js.getPage(idx + 1), vp = page.getViewport({ scale });
  div.style.width = vp.width + 'px'; div.style.height = vp.height + 'px';
  div.style.setProperty('--scale-factor', scale);
  const c = document.createElement('canvas'), k = devicePixelRatio || 1;
  c.width = Math.ceil(vp.width * k); c.height = Math.ceil(vp.height * k);
  c.style.width = vp.width + 'px'; c.style.height = vp.height + 'px';
  const layer = document.createElement('div'); layer.className = 'annotationLayer';
  div.replaceChildren(c, layer);
  // ENABLE_FORMS: không vẽ ô form lên canvas — ô nhập HTML nằm đè lên đúng chỗ
  await page.render({ canvasContext: c.getContext('2d'), viewport: page.getViewport({ scale: scale * k }), annotationMode: pdfjsLib.AnnotationMode.ENABLE_FORMS, annotationCanvasMap: new Map() }).promise;
  const annotations = await page.getAnnotations({ intent: 'display' });
  await new pdfjsLib.AnnotationLayer({ div: layer, page, viewport: vp.clone({ dontFlip: true }) }).render({
    annotations, linkService, renderForms: true, annotationStorage: s.js.annotationStorage,
    enableScripting: false, hasJSActions: false, fieldObjects: await s.js.getFieldObjects(), downloadManager: null,
  });
}

/** pdf.js (3.11) ghi /V vào ô hiển thị (widget) thay vì vào trường cha khi trường có nhiều "con" —
 *  phần lớn trình đọc PDF lại đọc giá trị ở trường cha. Chuyển /V lên trường cha. */
async function fixFieldValues(bytes) {
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false }), V = PDFName.of('V'), P = PDFName.of('Parent');
    let changed = false;
    for (const page of doc.getPages()) {
      for (const w of page.node.Annots()?.asArray() || []) {
        const wd = doc.context.lookup(w); if (!(wd instanceof PDFDict)) continue;
        const v = wd.get(V), parent = wd.lookup(P);
        if (!v || !(parent instanceof PDFDict) || parent.get(PDFName.of('FT')) == null) continue;
        parent.set(V, v); wd.delete(V); changed = true;
      }
    }
    return changed ? await doc.save({ useObjectStreams: false }) : bytes;
  } catch (e) { console.warn('fixFieldValues', e); return bytes; }
}

/** Ghi giá trị đã điền vào file (form vẫn điền tiếp được), cập nhật nguồn. */
export async function commitForm(s) {
  const bytes = await fixFieldValues(await s.js.saveDocument()), old = s.js;
  s.bytes = bytes.slice(); s.js = await openPdf({ data: bytes });
  s.blobKey = undefined; s.v = (s.v || 0) + 1;
  setTimeout(() => old.destroy(), 10000);
  return bytes;
}

/** Ảnh PNG của một dòng chữ (dùng khi ô thiếu hình hiển thị, vd: chữ có dấu tiếng Việt mà phông của form không có) */
function textPng(text, wPt, hPt) {
  const k = 4, c = document.createElement('canvas'); c.width = Math.max(1, Math.round(wPt * k)); c.height = Math.max(1, Math.round(hPt * k));
  const g = c.getContext('2d'), lines = String(text).split(/\r?\n/);
  let size = Math.min(hPt * .62, 12) * k; g.font = `${size}px Helvetica, Arial, sans-serif`;
  const widest = Math.max(...lines.map(l => g.measureText(l).width)), lh = size * 1.2;
  if (widest > c.width - 4 * k || lh * lines.length > c.height) { size *= Math.min((c.width - 4 * k) / widest, c.height / (lh * lines.length)); g.font = `${size}px Helvetica, Arial, sans-serif`; }
  g.fillStyle = '#000'; g.textBaseline = 'middle';
  const top = lines.length === 1 ? c.height / 2 : size * .7;
  lines.forEach((l, i) => g.fillText(l, 2 * k, top + i * size * 1.2));
  return dataURLToBytes(c.toDataURL('image/png'));
}

/** Bản đã làm phẳng của nguồn (giá trị thành nội dung thường của trang), dùng khi xuất.
 *  Ô có hình hiển thị (AP) -> vẽ đúng hình đó; ô thiếu AP nhưng có giá trị chữ -> vẽ chữ bằng ảnh.
 *  Lỗi -> null (xuất như thường). */
export async function flattenedDoc(s) {
  try {
    const doc = await PDFDocument.load(s.bytes, { updateMetadata: false });
    const form = doc.getForm(), fields = form.getFields();
    if (!fields.length) return null;
    for (const field of fields) {
      for (const widget of field.acroField.getWidgets()) {
        let page; try { page = form.findWidgetPage(widget); } catch { continue; }
        const r = widget.getRectangle();
        try {
          const key = page.node.newXObject('FlatWidget', form.findWidgetAppearanceRef(field, widget));
          page.pushOperators(pushGraphicsState(), translate(r.x, r.y), drawObject(key), popGraphicsState());
        } catch {
          const v = field instanceof PDFTextField ? field.getText() : (field instanceof PDFDropdown || field instanceof PDFOptionList) ? field.getSelected().join(', ') : '';
          if (v) page.drawImage(await doc.embedPng(textPng(v, r.width, r.height)), { x: r.x, y: r.y, width: r.width, height: r.height });
        }
      }
      try { form.removeField(field); } catch { /* ô lạ: để nguyên */ }
    }
    return doc;
  } catch (e) { console.warn('flatten', e); return null; }
}
