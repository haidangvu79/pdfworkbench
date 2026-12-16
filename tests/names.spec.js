// Tên file xuất: <tên gốc>-merged / -extracted / -edited / -compressed…
import { test, expect } from '@playwright/test';
import { openApp, addFiles, download, openTool } from './helpers.js';

test.beforeEach(async ({ page }) => { await openApp(page); });
const save = page => download(page, () => page.click('[data-act=save]'));

test('output names follow the original file name and what was done', async ({ page }) => {
  await addFiles(page, 'bail.pdf');
  expect((await save(page)).name).toBe('bail-copy.pdf');                 // không đổi gì
  await page.locator('.pg').nth(1).click();
  await openTool(page, 'merge');
  expect((await download(page, () => page.click('#merge [data-action=selection]'))).name).toBe('bail-extracted.pdf');
  await page.keyboard.press('Delete');                                   // trang 2 vẫn đang được chọn                                   // còn 1/2 trang
  await expect(page.locator('.pg')).toHaveCount(1);
  const all = () => download(page, () => page.click('#merge [data-action=all]'));
  expect((await all()).name).toBe('bail-extracted.pdf');
  await addFiles(page, 'a.pdf');
  expect((await all()).name).toBe('bail-merged.pdf');
  await openTool(page, 'compress');
  expect((await download(page, () => page.click('#compress [data-action=go]'))).name).toBe('bail-compressed.pdf');
});

test('rotating a page gives -edited; a name typed by the user is used as is', async ({ page }) => {
  await addFiles(page, 'a.pdf');
  await page.locator('.pg').first().click();
  await page.keyboard.press('r');
  expect((await save(page)).name).toBe('a-edited.pdf');
  await openTool(page, 'merge');
  await page.fill('[data-global=outName]', 'Dossier CAF');
  await page.locator('[data-global=outName]').blur();
  expect((await download(page, () => page.click('#merge [data-action=all]'))).name).toBe('Dossier CAF.pdf');
});
