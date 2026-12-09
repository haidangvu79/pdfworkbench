import { test, expect } from '@playwright/test';
import { openApp, addFiles } from './helpers.js';

test.beforeEach(async ({ page }) => { await openApp(page); });

const order = page => page.locator('.pg .th').evaluateAll(els => els.map(e => e.dataset.key).join(' '));

test('long-press then drag reorders pages', async ({ page, context }) => {
  await addFiles(page, 'a.pdf');
  await expect(page.locator('.pg')).toHaveCount(3);
  const before = await order(page);
  const a = await page.locator('.pg').nth(0).boundingBox(), c = await page.locator('.pg').nth(2).boundingBox();
  const cdp = await context.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const [x0, y0, x1, y1] = [a.x + a.width / 2, a.y + a.height / 2, c.x + c.width * .85, c.y + c.height / 2];
  await touch('touchStart', x0, y0);
  await page.waitForTimeout(550);                                     // nhấn giữ
  for (let i = 1; i <= 15; i++) { await touch('touchMove', x0 + (x1 - x0) * i / 15, y0 + (y1 - y0) * i / 15); await page.waitForTimeout(16); }
  await touch('touchEnd');
  await expect.poll(() => order(page)).not.toBe(before);
  const keys = (await order(page)).split(' ');
  expect(keys[keys.length - 1]).toBe(before.split(' ')[0]);           // trang 1 đã sang cuối
});

test('tools drawer and floating save button', async ({ page }) => {
  await expect(page.locator('#fabSave')).toBeHidden();
  await addFiles(page, 'a.pdf');
  await expect(page.locator('#fabSave')).toBeVisible();
  await page.tap('#fab');
  await expect(page.locator('body')).toHaveClass(/drawer-open/);
  await page.tap('#drawerBack', { position: { x: 30, y: 30 } }); // phần nền phía trên ngăn kéo (giữa màn hình có thể bị ngăn kéo che)
  await expect(page.locator('body')).not.toHaveClass(/drawer-open/);
});
