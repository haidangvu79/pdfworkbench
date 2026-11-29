// Test hiệu năng — chạy riêng: PERF=1 npx playwright test tests/perf.spec.js --project=desktop
// Cần sinh file thử trước: python3 tests/perf/make-fixtures.py
// Ngưỡng (BUDGET) đặt cho máy build; máy chậm hơn có thể đặt PERF_SLOW=2 để nhân ngưỡng lên.
import { test, expect } from '@playwright/test';
import { existsSync } from 'node:fs';

const F = name => new URL(`./perf/.out/${name}`, import.meta.url).pathname;
const K = +(process.env.PERF_SLOW || 1);
test.skip(!process.env.PERF, 'chỉ chạy khi PERF=1');
test.setTimeout(240_000);

async function measure(page, file, count) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./'); await expect(page.locator('#empty')).toBeVisible();
  await page.evaluate(() => { window.__lt = []; new PerformanceObserver(l => l.getEntries().forEach(e => window.__lt.push(e.duration))).observe({ type: 'longtask', buffered: true }); });
  const t0 = Date.now();
  await page.setInputFiles('#fileIn', file);
  await expect(page.locator('.pg')).toHaveCount(count, { timeout: 120_000 });
  const imported = Date.now() - t0;
  await expect(page.locator('.pg .th img').first()).toBeVisible({ timeout: 120_000 });
  const firstThumb = Date.now() - t0;
  // bấm chọn trang trong lúc thumbnail vẫn đang vẽ
  const clicks = [];
  for (let i = 0; i < 5; i++) {
    const ms = await page.evaluate(i => new Promise(r => {
      const el = document.querySelectorAll('.pg')[i], t = performance.now();
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'mouse' }));
      el.click(); requestAnimationFrame(() => setTimeout(() => r(performance.now() - t)));
    }), i);
    clicks.push(Math.round(ms)); await page.waitForTimeout(400);
  }
  await expect.poll(() => page.locator('.pg .th img').count(), { timeout: 120_000 }).toBeGreaterThanOrEqual(Math.min(count, 20));
  const allVisible = Date.now() - t0;
  const lt = await page.evaluate(() => ({ max: Math.round(Math.max(0, ...window.__lt)), sum: Math.round(window.__lt.reduce((a, b) => a + b, 0)) }));
  const heap = await page.evaluate(() => Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6));
  const r = { imported, firstThumb, allVisible, clickMax: Math.max(...clicks), longTaskMax: lt.max, longTaskSum: lt.sum, heapMB: heap };
  console.log('PERF', file.split('/').pop(), JSON.stringify(r));
  return r;
}

test('scan 40 pages (77 MB)', async ({ page }) => {
  test.skip(!existsSync(F('scan40.pdf')), 'chưa sinh file thử');
  const r = await measure(page, F('scan40.pdf'), 40);
  expect(r.longTaskMax).toBeLessThan(400 * K);
  expect(r.firstThumb).toBeLessThan(3000 * K);
  expect(r.clickMax).toBeLessThan(150 * K);
});

test('text 204 pages', async ({ page }) => {
  test.skip(!existsSync(F('text204.pdf')), 'chưa sinh file thử');
  const r = await measure(page, F('text204.pdf'), 204);
  expect(r.longTaskMax).toBeLessThan(300 * K);
  expect(r.clickMax).toBeLessThan(80 * K);
});
