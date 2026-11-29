import { test, expect } from '@playwright/test';
import { openApp, addFiles, download, pageCount } from './helpers.js';

// pdf.js chạy trong Web Worker; khi môi trường chặn Worker thì app vẫn chạy (trên luồng chính)
for (const blocked of [false, true]) {
  test(`pdf.js ${blocked ? 'without' : 'with'} a Web Worker`, async ({ page }) => {
    if (blocked) await page.addInitScript(() => { globalThis.__PDFJS_NO_WORKER__ = true; });
    await openApp(page);
    await addFiles(page, 'bail.pdf');
    await expect(page.locator('.pg .th img')).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.dataset.pdfjs)).toBe(blocked ? 'main' : 'worker');
    const out = await download(page, () => page.click('[data-act=save]'));
    expect(await pageCount(out.bytes)).toBe(2);
  });
}

test('scanned pages get fast thumbnails (right orientation)', async ({ page }) => {
  await openApp(page);
  await addFiles(page, 'scan-small.pdf');
  await expect(page.locator('.pg .th img')).toHaveCount(2);
  expect(await page.evaluate(() => +document.documentElement.dataset.scanThumbs)).toBeGreaterThanOrEqual(2); // (có thể vẽ lại ở cỡ to hơn)
  const ar = await page.locator('.pg .th img').evaluateAll(els => els.map(e => e.naturalWidth / e.naturalHeight));
  expect(ar[0]).toBeLessThan(1);                                        // trang dọc
  expect(ar[1]).toBeGreaterThan(1);                                     // trang có /Rotate 90 -> ngang
  const out = await download(page, () => page.click('[data-act=save]'));
  expect(await pageCount(out.bytes)).toBe(2);
});
