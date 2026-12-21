// Test hiệu năng — chạy riêng: PERF=1 npx playwright test tests/perf.spec.js --project=desktop
// Cần sinh file thử trước: python3 tests/perf/make-fixtures.py
// Ngưỡng (BUDGET) đặt cho máy build; máy chậm hơn có thể đặt PERF_SLOW=2 để nhân ngưỡng lên.
import { test, expect } from '@playwright/test';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const F = name => fileURLToPath(new URL(`./perf/.out/${name}`, import.meta.url));
const K = +(process.env.PERF_SLOW || 1);
test.skip(!process.env.PERF, 'chỉ chạy khi PERF=1');
test.setTimeout(240_000);

const deskFirst = page => page.addInitScript(() => localStorage.setItem('pdf-blv.settings', JSON.stringify({ openIn: 'desk' })));

async function measure(page, file, count) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await deskFirst(page);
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

// Khởi động: tải trang -> sẵn sàng (bàn trống hiện ra)
test('startup', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const t0 = Date.now();
  await page.goto('./'); await expect(page.locator('#empty')).toBeVisible();
  const ready = Date.now() - t0;
  const nav = await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; return { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd) }; });
  const heap = await page.evaluate(() => Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6));
  console.log('PERF startup', JSON.stringify({ ready, ...nav, heapMB: heap }));
});

// Mở 1 file -> trình xem: trang đầu hiện ra, nhảy tới trang cuối
for (const [name, n] of [['scan40.pdf', 40], ['text1000.pdf', 1002]]) test('viewer ' + name, async ({ page }) => {
  test.skip(!existsSync(F(name)), 'chưa sinh file thử');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./'); await expect(page.locator('#empty')).toBeVisible();
  await page.evaluate(() => { window.__lt = []; new PerformanceObserver(l => l.getEntries().forEach(e => window.__lt.push(e.duration))).observe({ type: 'longtask', buffered: true }); });
  const t0 = Date.now();
  await page.setInputFiles('#fileIn', F(name));
  await expect(page.locator('.viewer .page').first().locator('canvas')).toBeVisible({ timeout: 120_000 });
  const firstPage = Date.now() - t0;
  await expect(page.locator('.viewer .page')).toHaveCount(n);
  const t1 = Date.now();
  await page.fill('.viewer [data-pg]', String(n)); await page.press('.viewer [data-pg]', 'Enter');
  await expect(page.locator(`.viewer .page[data-page-number="${n}"] canvas`)).toBeVisible({ timeout: 60_000 });
  const jumpLast = Date.now() - t1;
  // sửa 1 trang rồi mở lại trình xem (phải dựng lại PDF từ bàn trang)
  await page.click('.viewer [data-mode=edit]');
  await page.locator('.pg').first().click(); await page.keyboard.press('r');
  const t2 = Date.now();
  await page.click('header [data-mode=view]');
  await expect(page.locator('.viewer .page').first().locator('canvas')).toBeVisible({ timeout: 120_000 });
  const reopenEdited = Date.now() - t2;
  const lt = await page.evaluate(() => Math.round(Math.max(0, ...window.__lt)));
  const heap = await page.evaluate(() => Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6));
  console.log('PERF viewer', name, JSON.stringify({ firstPage, jumpLast, reopenEdited, longTaskMax: lt, heapMB: heap }));
});
