// Dựng PDF không được nhân bản font / ảnh dùng chung giữa các trang (trước: 30 trang chung 1 ảnh 0,2 MB -> 5,4 MB).
import { test, expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { readFileSync } from 'node:fs';
import { openApp, fx, download } from './helpers.js';

test('shared images / fonts stay shared after an edit (rotate) and after redaction', async ({ page }) => {
  await openApp(page);
  const doc = await PDFDocument.create(), jpg = await doc.embedJpg(readFileSync(fx('scan.jpg'))), f = await doc.embedFont('Helvetica');
  for (let i = 0; i < 30; i++) { const p = doc.addPage([595, 842]); p.drawImage(jpg, { x: 20, y: 20, width: 555, height: 300 }); p.drawText('Page ' + (i + 1), { x: 40, y: 600, size: 30, font: f }); }
  const buffer = Buffer.from(await doc.save());
  await page.setInputFiles('#fileIn', { name: 'lourd.pdf', mimeType: 'application/pdf', buffer });
  await expect(page.locator('.pg')).toHaveCount(30);
  await page.locator('.pg').first().click(); await page.keyboard.press('r');
  let out = await download(page, () => page.click('[data-act=save]'));
  expect(out.bytes.length).toBeLessThan(buffer.length * 1.2);
  // + che thông tin trên trang 2 (trang đó có bản chép riêng, các trang khác vẫn dùng chung)
  await page.locator('.pg').nth(1).click();
  await page.click('[data-act=edit]'); await page.click('[data-m=redact]');
  const b = await page.locator('.sheet .paper.active').boundingBox();
  await page.mouse.move(b.x + b.width * .05, b.y + b.height * .25); await page.mouse.down();
  await page.mouse.move(b.x + b.width * .6, b.y + b.height * .32, { steps: 5 }); await page.mouse.up();
  await page.click('[data-ok]');
  out = await download(page, () => page.click('[data-act=save]'));
  expect(out.bytes.length).toBeLessThan(buffer.length * 2.5);
  expect((await PDFDocument.load(out.bytes)).getPageCount()).toBe(30);
});
