// Giải phóng file đã mở mà không còn dùng tới (không còn trang nào trên bàn, và hoàn tác / làm lại cũng
// không đưa lại được): xoá bản sao trong bộ nhớ, đóng tài liệu pdf.js (bên worker), quên thumbnail, kết quả OCR.
// Trước đây "Phiên mới" / mở phiên trong Lịch sử giữ lại mọi file cũ: mở vài file scan lớn là trình duyệt đầy RAM.
import { store, historySnapshots } from './store.js';
import { forgetThumbs } from './thumbs.js';
import { ocrCache } from './textlayer.js';

export function releaseSource(id, s = store.sources.get(id)) {
  if (!s) return;
  if (store.sources.get(id) === s) store.sources.delete(id);
  try { s.js?.destroy(); } catch { /* đã đóng */ }
  if (typeof s.url === 'string' && s.url.startsWith('blob:')) URL.revokeObjectURL(s.url);
  forgetThumbs(id);
  for (const k of [...ocrCache.keys()]) if (k.startsWith(id + ':')) ocrCache.delete(k);
}

export function releaseUnused() {
  const used = new Set(store.pages.map(p => p.src)), sigs = new Set();
  for (const p of store.pages) for (const o of p.ov || []) if (o.sig) sigs.add(o.sig);
  for (const snap of historySnapshots()) {
    for (const m of snap.matchAll(/"src":"([^"]+)"/g)) used.add(m[1]);
    for (const m of snap.matchAll(/"sig":"([^"]+)"/g)) sigs.add(m[1]);
  }
  for (const [id, s] of [...store.sources]) if (!used.has(id) && s.kind !== 'blank') releaseSource(id, s);
  // ảnh chữ / chữ ký chỉ để đặt lên trang (không nằm trong thư viện chữ ký) mà không còn trang nào dùng
  for (const [id, g] of [...store.signatures]) if (g.hidden && !sigs.has(id)) store.signatures.delete(id);
}
