// Lưu file trên điện thoại: iOS không có thư mục Tải về quen thuộc, nên khi máy hỗ trợ
// Web Share (chia sẻ file) ta hỏi người dùng: "Chia sẻ / Lưu vào Tệp" hoặc "Tải về".
// Phải bấm nút mới chia sẻ được (trình duyệt yêu cầu thao tác của người dùng).
import { setSaver, saveBlobDefault } from '../core/output.js';
import { openSheet } from './sheet.js';
import { t } from '../core/i18n.js';
import { esc } from '../core/util.js';

const coarse = matchMedia('(pointer: coarse)').matches;
const fmtSize = b => b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';

export function mountSaver() {
  if (!coarse || !navigator.canShare) return; // máy tính: tải về như thường
  setSaver((blob, name) => {
    const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
    if (!navigator.canShare({ files: [file] })) return saveBlobDefault(blob, name);
    const sh = openSheet({ title: t('save.title'), html: `
      <p class="save-file"><b>${esc(name)}</b><span>${fmtSize(blob.size)}</span></p>
      <div class="sheet-foot"><button data-dl>${t('save.download')}</button><span class="grow"></span>
        <button class="primary" data-share>${t('save.share')}</button></div>` });
    sh.$('[data-share]').onclick = async () => {
      try { await navigator.share({ files: [file], title: name }); sh.close(); }
      catch (e) { if (e.name !== 'AbortError') { saveBlobDefault(blob, name); sh.close(); } }
    };
    sh.$('[data-dl]').onclick = () => { saveBlobDefault(blob, name); sh.close(); };
  });
}
