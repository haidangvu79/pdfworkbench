// Nhập file vào bàn. Mỗi importer nhận một loại file và tạo ra một "nguồn" (source).
// Thêm định dạng mới = thêm một importer vào mảng `importers`.
import { PDFDocument } from 'pdf-lib';
import { normalizeImage } from './image.js';
import { store, commit, newPageId, newSourceId } from './store.js';
import { t } from './i18n.js';
import { dataURLToBytes } from './util.js';
import { openPdfWithPassword } from './pdfjs.js';
import { hasFormFields } from './acroform.js';

const COLORS = ['#c8322b', '#2364aa', '#1f7a4d', '#b7791f', '#7b3fa0', '#0f8b8d', '#a33d6d', '#5c6b2f'];
let colorIdx = 0;

export const importers = [
  {
    id: 'pdf',
    accept: 'application/pdf,.pdf',
    match: f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name),
    async load(f, bytes) {
      let encrypted = false, ars;
      try {
        const pl = await PDFDocument.load(bytes, { updateMetadata: false });
        // tỉ lệ rộng/cao từng trang (chưa xoay trên bàn) — biết ngay, không cần chờ thumbnail (xoay trang, trình sửa)
        ars = pl.getPages().map(pg => { const b = pg.getCropBox(), r = ((pg.getRotation().angle % 180) + 180) % 180; return r ? b.height / b.width : b.width / b.height; });
      } catch (e) { if (/encrypt/i.test(e.message)) encrypted = true; else throw e; }
      const { doc: js, userProtected } = await openPdfWithPassword(bytes, f.name, { enableXfa: true }); // enableXfa chỉ có tác dụng với form XFA "thuần"
      if (js.isPureXfa) return { kind: 'xfa', bytes, js, count: js.numPages, userProtected, warn: t('imp.xfa', { name: f.name }) };
      const form = !encrypted && await hasFormFields(js), signed = hasDigitalSignature(bytes);
      return {
        kind: 'pdf', bytes, js, count: js.numPages, encrypted: encrypted || userProtected, userProtected, form, ars, signed,
        warn: [signed && t('imp.signed', { name: f.name }), (encrypted || userProtected) ? t('imp.encrypted', { name: f.name }) : form ? t('imp.form', { name: f.name }) : null].filter(Boolean).join(' ') || null,
      };
    },
  },
  {
    id: 'image',
    accept: 'image/*',
    match: f => /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name),
    async load(f, bytes) {
      const im = await normalizeImage(bytes, f.type);
      return { kind: 'image', bytes: im.bytes, mime: im.mime, w: im.w, h: im.h, url: im.url, count: 1 };
    },
  },
];

export const acceptAttr = () => importers.map(i => i.accept).join(',');

/** File có chữ ký số (PAdES / Acrobat…): từ điển chữ ký luôn có /ByteRange, nằm ở dạng không nén
 *  (vì /Contents phải ở đúng vị trí byte) -> tìm thẳng trong bytes là đủ. Sửa rồi lưu = chữ ký mất hiệu lực. */
export function hasDigitalSignature(bytes) {
  const pat = [47, 66, 121, 116, 101, 82, 97, 110, 103, 101]; // "/ByteRange"
  for (let i = bytes.indexOf(47); i >= 0 && i <= bytes.length - pat.length; i = bytes.indexOf(47, i + 1)) {
    let k = 1; while (k < pat.length && bytes[i + k] === pat[k]) k++;
    if (k === pat.length) return true;
  }
  return false;
}

/** Nhập danh sách File, trả về { added, warnings, errors }. */
const BIG_MOBILE = 80e6; // điện thoại: file > 80 MB dễ làm trình duyệt hết RAM
const coarse = matchMedia('(pointer: coarse)').matches;

/** Đọc 1 file thành nguồn (chưa đưa lên bàn). -> { pages, warn } ; lỗi thì ném Error có thông báo dịch sẵn */
export async function loadFile(f) {
  const imp = importers.find(i => i.match(f));
  if (!imp) throw new Error(t('imp.unsupported', { name: f.name }));
  try {
    const src = await imp.load(f, new Uint8Array(await f.arrayBuffer()));
    const id = newSourceId();
    store.sources.set(id, { name: f.name, color: COLORS[colorIdx++ % COLORS.length], ...src });
    return { sourceId: id, kind: src.kind, warn: src.warn, pages: Array.from({ length: src.count }, (_, i) => ({ id: newPageId(), src: id, idx: i, rot: 0 })) };
  } catch (e) {
    console.error(e);
    const key = e.message === 'PASSWORD_CANCEL' ? 'imp.passwordCancel' : /password/i.test(e.name + e.message) ? 'imp.password' : 'imp.failed';
    throw new Error(t(key, { name: f.name }));
  }
}

export async function importFiles(files) {
  const added = [], warnings = [], errors = [], forms = [];
  for (const f of files) {
    if (coarse && f.size > BIG_MOBILE) warnings.push(t('imp.bigMobile', { name: f.name, mb: Math.round(f.size / 1e6) }));
    try {
      const r = await loadFile(f);
      if (r.warn) warnings.push(r.warn);
      if (r.kind === 'xfa' || store.sources.get(r.sourceId)?.form) forms.push(r.sourceId);
      added.push(...r.pages);
    } catch (e) { errors.push(e.message); }
  }
  if (added.length) commit(s => s.pages.push(...added));
  return { added: added.length, warnings, errors, forms };
}

/** Thêm các trang ảnh đã xử lý sẵn (vd: từ máy scan). items: [{ canvas, name }] */
export function addCanvasPages(items, { scan = false } = {}) {
  const added = [];
  for (const { canvas, name } of items) {
    const url = canvas.toDataURL('image/jpeg', .85), id = newSourceId();
    store.sources.set(id, { name, kind: 'image', bytes: dataURLToBytes(url), mime: 'image/jpeg', w: canvas.width, h: canvas.height, url, count: 1, scan, color: COLORS[colorIdx++ % COLORS.length] });
    added.push({ id: newPageId(), src: id, idx: 0, rot: 0 });
  }
  if (added.length) commit(s => s.pages.push(...added));
  return added.length;
}

/** Nguồn "trang trắng" dùng chung. */
export function blankSourceId() {
  for (const [id, s] of store.sources) if (s.kind === 'blank') return id;
  const id = newSourceId();
  store.sources.set(id, { name: t('blank.name'), kind: 'blank', color: '#9a9da3', count: 1 });
  return id;
}
