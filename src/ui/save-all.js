// "Lưu PDF": xuất mọi trang trên bàn (đúng thứ tự, góc xoay, chữ ký) thành 1 file.
// Dùng chung cho nút Lưu trên thanh công cụ, nút nổi trên điện thoại, "Xong & lưu" khi ký.
import { store } from '../core/store.js';
import { buildPdf, download, baseName } from '../core/output.js';
import { t } from '../core/i18n.js';
import { run, toast } from './feedback.js';

export async function saveAllPdf() {
  if (!store.pages.length) return;
  const name = baseName() + '.pdf';
  await run(t('merge.busy', { n: store.pages.length }), async () => {
    download(await buildPdf(store.pages), name, 'application/pdf');
    toast(t('merge.done', { name }));
  });
}
