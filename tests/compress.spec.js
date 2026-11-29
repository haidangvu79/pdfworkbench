import { test, expect } from '@playwright/test';
import { openApp, addFiles, download, pageCount, pageText, openTool, waitIdle } from './helpers.js';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';

/** Các ảnh trong file: [{ filter, w, h, smask }] */
async function images(bytes) {
  const d = await PDFDocument.load(bytes);
  return d.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype'))?.toString() === '/Image')
    .map(([, o]) => ({ filter: String(o.dict.get(PDFName.of('Filter'))), w: o.dict.get(PDFName.of('Width')).asNumber(), smask: !!o.dict.get(PDFName.of('SMask')), cs: String(o.dict.get(PDFName.of('ColorSpace'))) }));
}

test.beforeEach(async ({ page }) => { await openApp(page); });

test('compress keeps text, shrinks photos, keeps transparency', async ({ page }) => {
  await addFiles(page, 'photo-report.pdf');
  await openTool(page, 'compress');
  await expect(page.locator('#compress [data-now]')).toContainText('KB');          // dung lượng trước khi nén
  const out = await download(page, () => page.click('#compress [data-action=go]'));
  await waitIdle(page);
  await expect(page.locator('#compress .cz-row')).toHaveCount(2);                   // Trước / Sau
  await expect(page.locator('#compress .cz-row em')).toContainText('%');
  expect(out.bytes.length).toBeLessThan(1_000_000 * .5);                // ~0,9 MB -> < 0,5 MB
  expect(await pageCount(out.bytes)).toBe(1);
  expect(await pageText(out.bytes, 0)).toContain('RAPPORT AVEC PHOTO'); // chữ vẫn là chữ
  const im = await images(out.bytes);
  const photo = im.find(i => i.w > 400);
  expect(photo.filter).toBe('/DCTDecode');
  expect(im.some(i => i.smask)).toBe(true);                           // logo trong suốt vẫn còn mặt nạ
  expect(im.filter(i => i.cs === '/DeviceGray').length).toBeGreaterThanOrEqual(1); // mặt nạ không bị đổi sang RGB
});

test('compress to a maximum size', async ({ page }) => {
  await addFiles(page, 'photo-report.pdf');
  await openTool(page, 'compress');
  await page.fill('#compress [data-opt=maxmb]', '0.1');
  const out = await download(page, () => page.click('#compress [data-action=go]'));
  await waitIdle(page);
  expect(out.bytes.length).toBeLessThanOrEqual(100_000);
  await expect(page.locator('#compress [data-result]')).toContainText('limit');
});
