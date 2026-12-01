// Trình sửa nhiều trang (cuộn liên tục) và các thao tác nhanh: phím tắt, gõ chữ trên trang,
// tô sáng bám chữ, chép / dán, menu chuột phải, đường gióng.
import { test, expect } from '@playwright/test';
import { openApp, addFiles, dragOnPaper, typeOnPaper } from './helpers.js';

test.beforeEach(async ({ page }) => {
  await openApp(page);
  await addFiles(page, 'bail.pdf');                                      // 2 trang
  await page.locator('.pg').first().click();
  await page.click('[data-act=edit]');
});
const pageOv = (page, n) => page.locator(`.sheet .paper:nth-child(${n}) .ov:not(.hl-preview)`);

test('all pages in one scrolling view, keyboard tools, one undo history', async ({ page }) => {
  await expect(page.locator('.sheet .paper')).toHaveCount(2);
  await page.keyboard.press('r');                                         // R = che đen
  await expect(page.locator('.sheet .ed-pages')).toHaveAttribute('data-mode', 'redact');
  await dragOnPaper(page, .1, .1, .5, .15);
  await page.keyboard.press('PageDown');
  await expect(page.locator('[data-pgnum]')).toHaveText('2 / 2');
  await dragOnPaper(page, .1, .4, .5, .45);
  await expect(pageOv(page, 1)).toHaveCount(1); await expect(pageOv(page, 2)).toHaveCount(1);
  await page.keyboard.press('Escape');                                    // Esc: bỏ chọn / về công cụ Chọn, không đóng
  await page.keyboard.press('Control+z'); await expect(pageOv(page, 2)).toHaveCount(0);
  await page.keyboard.press('Control+z'); await expect(pageOv(page, 1)).toHaveCount(0);
  await page.keyboard.press('Control+y'); await page.keyboard.press('Control+y');
  await expect(page.locator('.sheet .ov.redact')).toHaveCount(2);
  await page.click('[data-ok]');
  await expect(page.locator('.pg .badge.edited')).toHaveCount(2);
});

test('type text on the page, double-click to edit it', async ({ page }) => {
  await page.keyboard.press('t');
  await typeOnPaper(page, .1, .3, 'Bonjour');
  const ov = pageOv(page, 1);
  await expect(ov).toHaveCount(1);
  const w1 = (await ov.boundingBox()).width;
  await page.keyboard.press('v');
  await ov.click(); await ov.click();                                     // nháy đúp (2 lần bấm)
  const ta = page.locator('.sheet .ed-inline');
  await expect(ta).toHaveValue('Bonjour');
  await page.keyboard.press('Control+a'); await page.keyboard.type('Bonjour à tous'); await page.keyboard.press('Enter');
  await expect(ta).toHaveCount(0);
  await expect(ov).toHaveCount(1);
  await expect.poll(async () => (await ov.boundingBox()).width).toBeGreaterThan(w1 * 1.5); // dài hơn, cùng cỡ chữ
});

test('highlight follows the text line', async ({ page }) => {
  await page.keyboard.press('h');
  await dragOnPaper(page, .15, .14, .40, .14);                            // trên dòng "Article 1 : …"
  const hl = pageOv(page, 1);
  await expect(hl).toHaveCount(1);
  const s = await hl.evaluate(e => ({ cy: parseFloat(e.style.top), h: parseFloat(e.style.height), w: parseFloat(e.style.width) }));
  expect(Math.abs(s.cy - 13.9)).toBeLessThan(1.2);                        // đúng dòng chữ
  expect(s.h).toBeLessThan(2.5);                                          // cao bằng dòng chữ
  expect(s.w).toBeGreaterThan(20); expect(s.w).toBeLessThan(30);
  await dragOnPaper(page, .15, .14, .30, .193);                           // kéo qua 3 dòng -> 3 ô
  await expect(hl).toHaveCount(4);
});

test('copy / paste to another page, duplicate, right-click menu', async ({ page }) => {
  await page.keyboard.press('m');
  await page.locator('.stamps button').first().click();                   // con dấu trên trang 1
  await expect(pageOv(page, 1)).toHaveCount(1);
  await pageOv(page, 1).first().click();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('PageDown');
  await page.keyboard.press('Control+v');
  await expect(pageOv(page, 2)).toHaveCount(1);
  await page.keyboard.press('Control+d');
  await expect(pageOv(page, 2)).toHaveCount(2);
  await pageOv(page, 2).last().click({ button: 'right' });
  await page.click('.ctx-menu [data-ctx=all]');                           // "Đặt lên mọi trang"
  await expect(pageOv(page, 1)).toHaveCount(2);
  await pageOv(page, 1).last().click({ button: 'right' });
  await page.click('.ctx-menu [data-ctx=del]');
  await expect(pageOv(page, 1)).toHaveCount(1);
});

test('snap guides while moving', async ({ page }) => {
  await page.keyboard.press('m');
  await page.locator('.stamps button').first().click();
  const ov = pageOv(page, 1).first(), b = await ov.boundingBox(), paper = await page.locator('.sheet .paper.active').boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down();
  await page.mouse.move(paper.x + paper.width / 2 + 3, b.y + b.height / 2 + 40, { steps: 6 }); // gần giữa trang
  await expect(page.locator('.sheet .guide.v')).toHaveCount(1);
  await page.mouse.up();
  await expect(page.locator('.sheet .guide')).toHaveCount(0);
  expect(Math.abs(await ov.evaluate(e => parseFloat(e.style.left)) - 50)).toBeLessThan(.1); // đã hít vào giữa
});
