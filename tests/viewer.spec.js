// Trình xem PDF: mở 1 file thì vào trình xem; điều hướng, thu phóng, tìm (không dấu), mục lục, in, về bàn trang.
import { test, expect } from '@playwright/test';
import { openApp, addFiles } from './helpers.js';

const vw = page => page.locator('.viewer');
const pg = page => page.locator('.viewer [data-pg]');

test('one file opens in the viewer; navigation, zoom, back to the desk at the same page', async ({ page }) => {
  await openApp(page, { viewer: true });
  await addFiles(page, 'stack.pdf');                                   // 6 trang
  await expect(vw(page)).toBeVisible();
  await expect(page.locator('.viewer .page')).toHaveCount(6);
  await expect(page.locator('.viewer .page canvas').first()).toBeVisible();
  await expect(page.locator('.viewer .vw-of')).toHaveText('/ 6');
  // gõ số trang
  await pg(page).fill('4'); await pg(page).press('Enter');
  await expect(pg(page)).toHaveValue('4');
  await page.click('.viewer [data-next]'); await expect(pg(page)).toHaveValue('5');
  await page.click('.viewer [data-prev]'); await expect(pg(page)).toHaveValue('4');
  // thu phóng: nút + và ô chọn
  const w0 = (await page.locator('.viewer .page').first().boundingBox()).width;
  await page.click('.viewer [data-zin]');
  await expect.poll(async () => (await page.locator('.viewer .page').first().boundingBox()).width).toBeGreaterThan(w0 * 1.2);
  await page.selectOption('.viewer [data-zsel]', 'page-fit');
  const box = await page.locator('.viewer .vw-container').boundingBox();
  await expect.poll(async () => (await page.locator('.viewer .page').nth(3).boundingBox()).height).toBeLessThanOrEqual(box.height);
  // Ctrl + cuộn = thu phóng
  const w1 = (await page.locator('.viewer .page').nth(3).boundingBox()).width;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down('Control'); await page.mouse.wheel(0, -300); await page.keyboard.up('Control');
  await expect.poll(async () => (await page.locator('.viewer .page').nth(3).boundingBox()).width).toBeGreaterThan(w1 * 1.3);
  // phím tắt của bàn trang không chạy khi đang xem (Delete không xoá trang)
  await page.keyboard.press('Delete');
  // về bàn trang, đúng trang đang xem được chọn
  const cur = await pg(page).inputValue();
  await page.click('.viewer [data-mode=edit]');
  await expect(vw(page)).toHaveCount(0);
  await expect(page.locator('.pg')).toHaveCount(6);
  await expect(page.locator('.pg.sel')).toHaveCount(1);
  await expect(page.locator('.pg').nth(+cur - 1)).toHaveClass(/sel/);
  // nút "View" (có chữ, nhóm cuối thanh công cụ) đưa lại trình xem, đúng trang đang chọn
  // công tắc Xem | Chỉnh sửa ở cùng chỗ trên bàn trang: "View" đưa lại trình xem, đúng trang đang chọn
  await expect(page.locator('header [data-mode=edit]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('header [data-mode=view]');
  await expect(vw(page)).toBeVisible();
  await expect(pg(page)).toHaveValue(cur);
});

test('search ignores accents and case, highlights matches; text is selectable', async ({ page }) => {
  await openApp(page, { viewer: true });
  await addFiles(page, 'article.pdf');
  await expect(page.locator('.viewer .textLayer span').first()).toBeAttached();
  await page.click('.viewer .vw-name');                               // bấm vào thanh trên (mất focus khỏi trang) rồi mới Ctrl+F
  await page.keyboard.press('Control+f');
  await expect(page.locator('.viewer [data-q]')).toBeFocused();
  await page.keyboard.type('DEMARCHES');                              // không dấu, viết hoa
  await expect(page.locator('.viewer [data-res]')).toHaveText(/^1 of \d+$/);
  const total = +(await page.locator('.viewer [data-res]').textContent()).split(' of ')[1];
  expect(total).toBeGreaterThanOrEqual(8);
  await expect(page.locator('.viewer .textLayer .highlight').first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('.viewer [data-res]')).toHaveText(`2 of ${total}`);
  await page.fill('.viewer [data-q]', 'zzzqqq');
  await expect(page.locator('.viewer [data-res]')).toHaveText('Not found');
  await page.keyboard.press('Escape');
  await expect(page.locator('.viewer .vw-findbar')).toBeHidden();
  const [d] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]); // Ctrl+S = tải PDF, không phải "lưu trang web"
  expect(d.suggestedFilename()).toMatch(/\.pdf$/);
});

test('outline (bookmarks) and thumbnails', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page, { viewer: true });
  await addFiles(page, 'stack-bookmarks.pdf');
  await expect(page.locator('.viewer .vw-side')).toBeVisible();      // màn hình rộng: cột bên mở sẵn
  await expect(page.locator('.viewer .vw-th')).toHaveCount(6);
  await page.locator('.viewer .vw-th').nth(2).click();
  await expect(pg(page)).toHaveValue('3');
  await expect(page.locator('.viewer .vw-th').nth(2)).toHaveClass(/on/);
  await page.click('.viewer [data-tab=outline]');
  await expect(page.locator('.viewer .vw-outline button')).toHaveText(['Facture 001', 'Facture 002', 'Relance']);
  await page.locator('.viewer .vw-outline button', { hasText: 'Relance' }).click();
  await expect(pg(page)).not.toHaveValue('3');
});

test('shows the edits made in the app; several files stay on the desk; print renders every page', async ({ page }) => {
  await openApp(page, { viewer: true });
  await addFiles(page, 'a.pdf', 'b.pdf');                             // nhiều file -> bàn trang
  await expect(page.locator('.pg')).toHaveCount(5);
  await expect(vw(page)).toHaveCount(0);
  await page.locator('.pg').first().click();
  await page.keyboard.press('r');                                     // xoay trang 1
  await page.click('header [data-mode=view]');
  await expect(vw(page)).toBeVisible();
  await expect(page.locator('.viewer .page')).toHaveCount(5);
  const b = await page.locator('.viewer .page').first().boundingBox(), b2 = await page.locator('.viewer .page').nth(1).boundingBox();
  expect(b.width).toBeGreaterThan(b.height);                          // trang đã xoay hiện nằm ngang
  expect(b2.width).toBeLessThan(b2.height);
  // in: thay window.print để không mở hộp thoại thật
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed = document.querySelectorAll('#print-pages img').length; }; });
  await page.click('.viewer [data-print]');
  await expect.poll(() => page.evaluate(() => window.__printed)).toBe(5);
});

test('closing the viewer does not break the PDF engine (reopen at once, open another file)', async ({ page }) => {
  await openApp(page, { viewer: true });
  await addFiles(page, 'stack.pdf');
  await expect(page.locator('.viewer .page canvas').first()).toBeVisible();
  for (let i = 0; i < 3; i++) {                                       // đóng rồi mở lại ngay, có sửa (phải dựng PDF mới)
    await page.click('.viewer [data-mode=edit]');
    await page.locator('.pg').nth(i).click(); await page.keyboard.press('r');
    await page.click('header [data-mode=view]');
    await expect(page.locator('.viewer .page canvas').first()).toBeVisible();
  }
  await page.click('.viewer [data-mode=edit]');
  await addFiles(page, 'a.pdf');                                      // tài liệu mới vẫn mở được, có ảnh thu nhỏ
  await expect(page.locator('.pg')).toHaveCount(9);
  await expect(page.locator('.pg .th img').last()).toBeVisible();
  await expect(page.locator('#toast')).not.toContainText('Cannot');
});

test('sidebar thumbnails all get drawn, also for a heavy file (desk hidden behind the viewer)', async ({ page }) => {
  const { PDFDocument } = await import('pdf-lib');
  const { readFileSync } = await import('node:fs');
  const { fx } = await import('./helpers.js');
  const doc = await PDFDocument.create(), jpg = await doc.embedJpg(readFileSync(fx('scan.jpg')));
  for (let i = 0; i < 14; i++) { const p = doc.addPage([595, 842]); p.drawImage(jpg, { x: 20, y: 20, width: 555, height: 800 }); p.drawText('Page ' + (i + 1), { x: 40, y: 40, size: 30 }); }
  const buffer = Buffer.from(await doc.save());
  await openApp(page, { viewer: true });
  await page.setInputFiles('#fileIn', { name: 'lourd.pdf', mimeType: 'application/pdf', buffer });
  await expect(vw(page)).toBeVisible();
  await expect(page.locator('.vw-side')).toBeVisible();
  const ths = page.locator('.vw-th');
  await expect(ths).toHaveCount(14);
  // sửa trong lúc thumbnail còn đang vẽ (thêm ghi chú) -> bàn trang (ẩn) vẽ lại
  await page.locator('.viewer .vw-container').focus(); await page.keyboard.press('n');
  const pb = await page.locator('.viewer .page').first().boundingBox();
  await page.mouse.click(pb.x + 100, pb.y + 100);
  await page.locator('.vw-pop textarea').fill('x'); await page.keyboard.press('Control+Enter');
  for (let i = 0; i < 14; i += 3) { await ths.nth(i).scrollIntoViewIfNeeded(); await page.waitForTimeout(150); }
  await ths.nth(13).scrollIntoViewIfNeeded();
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.vw-th canvas')].filter(c => c.width > 1).length), { timeout: 30000 }).toBe(14);
});

test('sidebar thumbnails still appear when the shared thumbnail queue does not answer', async ({ page }) => {
  await openApp(page, { viewer: true });
  await page.evaluate(() => { globalThis.__pdfwNoThumbs = true; });
  await addFiles(page, 'stack.pdf');
  await expect(page.locator('.vw-side')).toBeVisible();
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.vw-th canvas')].filter(c => c.width > 1).length), { timeout: 15000 }).toBe(6);
});
