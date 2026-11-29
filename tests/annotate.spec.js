import { test, expect } from '@playwright/test';
import { openApp, addFiles, download, pageText, imagesOnPage, dragOnPaper, clickOnPaper } from './helpers.js';

test.beforeEach(async ({ page }) => { await openApp(page); });

test('annotate: highlight, text, stamp, drawing', async ({ page }) => {
  await addFiles(page, 'bail.pdf');
  await page.locator('.pg').nth(1).click();
  await page.click('[data-act=edit]');
  await expect(page.locator('.sheet .paper')).toBeVisible();
  const ov = page.locator('.sheet .paper .ov');

  await page.click('[data-m=highlight]');
  await dragOnPaper(page, .1, .47, .55, .5);
  await expect(ov).toHaveCount(1);

  await page.click('[data-m=text]');
  await page.fill('[data-newtext]', 'Bonjour — Tiếng Việt');
  await clickOnPaper(page, .1, .2);
  await expect(ov).toHaveCount(2);

  await page.click('[data-m=stamp]');
  await page.locator('.stamps button').first().click();
  await expect(ov).toHaveCount(3);

  await page.click('[data-m=draw]');
  await dragOnPaper(page, .6, .7, .8, .75);
  await expect(ov).toHaveCount(4);

  await page.click('[data-ok]');
  await expect(page.locator('.pg').nth(1).locator('.th[data-comp]')).toBeVisible();
  const out = await download(page, () => page.click('[data-act=save]'));
  expect(await imagesOnPage(out.bytes, 1)).toBe(3);                 // chữ, con dấu, nét vẽ (tô sáng là hình vẽ vector)
  expect(await pageText(out.bytes, 1)).toContain('Fait');           // trang vẫn giữ chữ gốc
});

test('redaction really removes the hidden text', async ({ page }) => {
  await addFiles(page, 'bail.pdf');
  await page.locator('.pg').nth(1).click();
  await page.click('[data-act=edit]');
  await page.click('[data-m=redact]');
  await dragOnPaper(page, .08, .47, .7, .5);                         // dòng "Fait à … le …"
  await page.click('[data-ok]');
  await expect(page.locator('#toast')).toContainText('images');
  const out = await download(page, () => page.click('[data-act=save]'));
  expect(await pageText(out.bytes, 1)).toBe('');                     // trang đã thành ảnh: không còn chữ nào
  expect(await pageText(out.bytes, 0)).toContain('CONTRAT');         // trang khác giữ nguyên
});
