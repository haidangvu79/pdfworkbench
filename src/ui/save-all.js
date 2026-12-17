// "Lưu PDF": xuất mọi trang trên bàn (đúng thứ tự, góc xoay, chữ ký) thành 1 file.
// Dùng chung cho nút Lưu trên thanh công cụ, nút nổi trên điện thoại, "Xong & lưu" khi ký.
import { store } from '../core/store.js';
import { buildPdf, download, outName, redactionReport } from '../core/output.js';
import { t } from '../core/i18n.js';
import { run, toast } from './feedback.js';

export async function saveAllPdf() {
  if (!store.pages.length) return;
  const name = outName(store.pages);
  await run(t('merge.busy', { n: store.pages.length }), async () => {
    download(await buildPdf(store.pages), name, 'application/pdf');
    const r = redactionReport();
    const signed = [...new Set(store.pages.map(p => store.sources.get(p.src)).filter(s => s?.signed))];
    toast([r?.raster ? t('rd.rasterized', { n: r.raster }) : t('merge.done', { name }), ...signed.map(s => t('save.signed', { name: s.name }))].join(' '),
      r?.raster || signed.length ? 9000 : undefined);
  });
}
