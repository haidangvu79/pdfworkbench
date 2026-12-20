import { test, expect } from '@playwright/test';
import { openApp, addFiles, download, imagesOnPage, pageCount, waitIdle } from './helpers.js';

/** Giá trị trong form XFA của một file (pdf.js bản Node, enableXfa) */
async function xfaJson(bytes) {
  const m = await import('pdfjs-dist/legacy/build/pdf.mjs'), pdfjs = m.getDocument ? m : m.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), enableXfa: true, isEvalSupported: false, verbosity: 0 }).promise;
  expect(doc.isPureXfa).toBe(true);
  return JSON.stringify(await (await doc.getPage(1)).getXfa());
}

test.beforeEach(async ({ page }) => { await openApp(page); });

test('opens an Adobe XFA form, fills it, saves the form and exports pages', async ({ page }) => {
  await addFiles(page, 'xfa-form.pdf');
  await expect(page.locator('#toast')).toContainText('XFA');
  const sheet = page.locator('.sheet');
  await expect(sheet.locator('.xfa-page')).toHaveCount(1);              // mở thẳng chế độ điền
  const inputs = sheet.locator('.xfa-page input[type=text], .xfa-page textarea');
  await expect(inputs.first()).toHaveValue('DUPONT');
  await expect(sheet.locator('.xfa-page input[value="FRANCE"]')).toHaveCount(1); // danh sách rỗng -> ô chữ
  await inputs.first().fill('MARTIN');

  const saved = await download(page, () => sheet.locator('[data-saveform]').click());
  const json = await xfaJson(saved.bytes);
  expect(json).toContain('MARTIN');
  expect(json).toContain('FRANCE');

  await sheet.locator('[data-done]').click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('.pg .th img')).toBeVisible();              // thumbnail (ảnh chụp form) đã có

  const out = await download(page, () => page.click('[data-act=save]'));
  await waitIdle(page);
  expect(await pageCount(out.bytes)).toBe(1);
  expect(await imagesOnPage(out.bytes, 0)).toBe(1);                      // trang form -> ảnh

  await page.locator('.pg').first().click();                            // mở lại: giá trị mới còn đó
  await page.click('[data-act=form]');
  await expect(page.locator('.sheet .xfa-page input[type=text], .sheet .xfa-page textarea').first()).toHaveValue('MARTIN');
});
