// Lỗi tìm được khi rà soát v0.18: giải phóng file cũ, nút "Điền form" chỉ khi đúng file có form.
import { test, expect } from '@playwright/test';
import { openApp, addFiles } from './helpers.js';
const stats = page => page.evaluate(() => window.__pdfwStats());

test('new session releases the files of the previous one (memory)', async ({ page }) => {
  await openApp(page);
  await addFiles(page, 'a.pdf', 'b.pdf', 'stack.pdf');
  expect((await stats(page)).sources).toBe(3);
  await page.click('[data-act=clear]');
  await expect(page.locator('.pg')).toHaveCount(0);
  await expect.poll(async () => (await stats(page)).sources).toBe(0);
  await addFiles(page, 'a.pdf');
  expect((await stats(page)).sources).toBe(1);
  await expect(page.locator('.pg .th img').first()).toBeVisible();     // bộ máy PDF vẫn chạy sau khi đóng file cũ
});

test('deleted pages stay restorable by undo (their file is kept)', async ({ page }) => {
  await openApp(page);
  await addFiles(page, 'a.pdf', 'b.pdf');
  await page.locator('.pg').first().click(); await page.keyboard.press('Control+a'); await page.keyboard.press('Delete');
  await expect(page.locator('.pg')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.pg')).toHaveCount(5);
  await expect(page.locator('.pg .th img').last()).toBeVisible();
});

test('viewer shows "Fill form" only for a file that has a form', async ({ page }) => {
  await openApp(page, { viewer: true });
  await addFiles(page, 'form.pdf');
  await expect(page.locator('.viewer [data-form]')).toHaveCount(1);
  await page.click('.viewer [data-mode=edit]');
  await page.click('[data-act=clear]'); await expect(page.locator('.pg')).toHaveCount(0);
  await addFiles(page, 'stack.pdf');
  await expect(page.locator('.viewer')).toBeVisible();
  await expect(page.locator('.viewer [data-form]')).toHaveCount(0);
});
