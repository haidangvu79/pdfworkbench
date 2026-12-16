// Che thông tin chỉ đúng vùng: chữ dưới ô che bị xoá thật, phần còn lại của trang vẫn là chữ.
import { test, expect } from '@playwright/test';
import { openApp, addFiles, download, pageText, imagesOnPage, dragOnPaper } from './helpers.js';

test.beforeEach(async ({ page }) => { await openApp(page); });
const report = page => page.evaluate(() => window.__pdfwRedaction());

test('Chrome-made PDF (Type0 / Identity-H fonts, Vietnamese): only the covered words are removed', async ({ page }) => {
  await addFiles(page, 'chrome-letter.pdf');
  await page.locator('.pg').first().click();
  await page.click('[data-act=edit]');
  await page.click('[data-m=redact]');
  await dragOnPaper(page, .155, .066, .322, .086);    // "Jean-Pierre Nguyễn"
  await dragOnPaper(page, .17, .128, .52, .146);      // số IBAN (ô che cắt ngang đường kẻ bảng)
  await page.click('[data-ok]');
  const out = await download(page, () => page.click('[data-act=save]'));
  const txt = (await pageText(out.bytes, 0)).replace(/\s+/g, ' ');
  for (const s of ['Nguyễn', 'Jean-Pierre', 'FR76', '7890', '5678']) expect(txt).not.toContain(s);
  for (const s of ['Je soussigné', 'né le 12/04/1985', 'Trần Thị Mai', 'IBAN', 'Téléphone', '06 98 76 54 32', 'Fait à Antony'])
    expect(txt).toContain(s);
  expect(await report(page)).toMatchObject({ vector: 1, raster: 0 });
  expect(await imagesOnPage(out.bytes, 0)).toBeLessThanOrEqual(1);   // (logo có thể là ảnh) — trang không bị chụp thành ảnh
  if (process.env.SAVE_OUT) (await import('node:fs')).writeFileSync(process.env.SAVE_OUT, out.bytes);
});

test('a scanned page (picture under the box) still falls back to a picture', async ({ page }) => {
  await addFiles(page, 'scan-small.pdf');
  await page.locator('.pg').first().click();
  await page.click('[data-act=edit]');
  await page.click('[data-m=redact]');
  await dragOnPaper(page, .2, .2, .6, .3);
  await page.click('[data-ok]');
  const out = await download(page, () => page.click('[data-act=save]'));
  await expect(page.locator('#toast')).toContainText('saved as image');
  expect(await report(page)).toMatchObject({ vector: 0, raster: 1 });
  expect(await imagesOnPage(out.bytes, 0)).toBe(1);
});

test('if the check after redaction fails, the page falls back to a picture made from the ORIGINAL content', async ({ page }) => {
  await addFiles(page, 'bail.pdf');
  await page.locator('.pg').nth(1).click();
  await page.click('[data-act=edit]');
  await page.click('[data-m=redact]');
  await dragOnPaper(page, .08, .47, .7, .5);
  await page.click('[data-ok]');
  await page.evaluate(() => { globalThis.__pdfwFailVerify = true; });
  const out = await download(page, () => page.click('[data-act=save]'));
  expect(await report(page)).toMatchObject({ vector: 0, raster: 1 });
  expect(await pageText(out.bytes, 1)).toBe('');                      // ảnh: không còn chữ
  expect(await imagesOnPage(out.bytes, 1)).toBe(1);
  expect(await pageText(out.bytes, 0)).toContain('CONTRAT');
});
