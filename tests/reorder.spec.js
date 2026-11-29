import { test, expect } from '@playwright/test';
import { openApp, addFiles } from './helpers.js';

const keys = page => page.locator('.pg .th').evaluateAll(els => els.map(e => e.dataset.key.replace(/@\d+$/, '').split(':')[1]));

async function drag(page, from, x, y) {
  const b = await from.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  const steps = 12;
  for (let i = 1; i <= steps; i++) await page.mouse.move(b.x + b.width / 2 + (x - b.x - b.width / 2) * i / steps, b.y + b.height / 2 + (y - b.y - b.height / 2) * i / steps);
  await expect(page.locator('.drop-bar')).toBeVisible();
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => { await openApp(page); });

test('mouse drag reorders, also when dropped in a gap or past the end', async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 800 });
  await addFiles(page, 'a.pdf', 'stack.pdf');                     // 3 + 6 trang -> nhiều hàng
  const n = await page.locator('.pg').count();
  expect(n).toBe(9);
  await expect(page.locator('.pg .th img')).toHaveCount(9);            // đợi thumbnail xong (bố cục ổn định)
  const k0 = await keys(page);
  const p = i => page.locator('.pg').nth(i);

  // thả vào KHE giữa trang 3 và 4 (không trúng trang nào)
  const r3 = await p(2).boundingBox(), r4 = await p(3).boundingBox();
  if (Math.abs(r3.y - r4.y) < 5) await drag(page, p(0), (r3.x + r3.width + r4.x) / 2, r3.y + r3.height / 2);
  else await drag(page, p(0), r3.x + r3.width + 6, r3.y + r3.height / 2);
  await expect.poll(() => keys(page)).toEqual([k0[1], k0[2], k0[0], ...k0.slice(3)]);
  await expect(page.locator('.pg.sel')).toHaveCount(1);              // vẫn chọn đúng trang vừa kéo

  // thả ra NGOÀI cuối hàng cuối -> về cuối
  const k1 = await keys(page), last = await p(n - 1).boundingBox();
  await drag(page, p(1), last.x + last.width + 60, last.y + last.height / 2);
  await expect.poll(() => keys(page)).toEqual([k1[0], ...k1.slice(2), k1[1]]);

  // Esc huỷ
  const k2 = await keys(page), b = await p(0).boundingBox();
  await page.mouse.move(b.x + 20, b.y + 20); await page.mouse.down(); await page.mouse.move(b.x + 200, b.y + 40, { steps: 5 });
  await page.keyboard.press('Escape'); await page.mouse.up();
  expect(await keys(page)).toEqual(k2);
  await expect(page.locator('.drag-ghost')).toHaveCount(0);

  // bấm thường vẫn là chọn trang (không bị coi là kéo)
  await p(4).click();
  await expect(p(4)).toHaveClass(/sel/);
});
