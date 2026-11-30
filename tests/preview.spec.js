import { test, expect } from '@playwright/test';
import { openApp, addFiles } from './helpers.js';

test.beforeEach(async ({ page }) => { await openApp(page); });

test('preview: zoom, sharper render, next page, close', async ({ page }) => {
  await addFiles(page, 'a.pdf');
  await page.locator('.pg').first().dblclick();
  const modal = page.locator('#modal'), img = page.locator('#mImg'), lvl = page.locator('#mLvl');
  await expect(modal).toHaveClass(/on/);
  await expect(img).toHaveAttribute('src', /^data:image/);
  await expect(lvl).toHaveText('100%');
  await expect(page.locator('#mOut')).toBeDisabled();
  const w1 = (await img.boundingBox()).width, n1 = await img.evaluate(e => e.naturalWidth);
  await page.click('#mIn'); await page.click('#mIn'); await page.click('#mIn');
  await expect(lvl).toHaveText('200%');
  expect((await img.boundingBox()).width / w1).toBeGreaterThan(1.9);
  await expect.poll(() => img.evaluate(e => e.naturalWidth)).toBeGreaterThan(n1 * 1.1); // vẽ lại nét hơn
  await page.keyboard.press('0');
  await expect(lvl).toHaveText('100%');
  await expect(page.locator('#mCap')).toContainText('1');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#mCap')).toContainText('2');
  await page.keyboard.press('Escape');
  await expect(modal).not.toHaveClass(/on/);
  await expect(page.locator('.pg')).toHaveCount(3);                 // Esc chỉ đóng xem trước
});
