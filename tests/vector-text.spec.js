// Chữ gõ thêm được ghi thành chữ thật trong PDF (font chuẩn Helvetica / Times), đúng chỗ như ảnh xem trước.
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openApp, addFiles, typeOnPaper, download, imagesOnPage } from './helpers.js';

let ok = true; try { execFileSync('pdftotext', ['-v'], { stdio: 'ignore' }); } catch { ok = false; }
test.skip(!ok, 'cần poppler-utils');
const d = mkdtempSync(join(tmpdir(), 'vec-'));
const save = (bytes, n) => { const f = join(d, n); writeFileSync(f, bytes); return f; };
const bbox = f => execFileSync('pdftotext', ['-bbox', '-f', '1', '-l', '1', f, '-']).toString();

test('typed text is real text (searchable): French with standard fonts, Vietnamese with embedded Arimo', async ({ page }) => {
  await openApp(page); await addFiles(page, 'a.pdf');
  await page.locator('.pg').first().click(); await page.click('[data-act=edit]');
  await page.click('[data-m=text]');
  await typeOnPaper(page, .2, .3, 'Fait à Antony, le 16/12/2026 — 1 234,56 €');
  await typeOnPaper(page, .2, .5, 'Nguyễn Văn Ánh — Trường Đại học, Hà Nội: ỷ ợ ữ ặ ẫ');
  await page.click('[data-ok]');
  const out = await download(page, () => page.click('[data-act=save]'));
  const f = save(out.bytes, 'a.pdf'), txt = execFileSync('pdftotext', ['-f', '1', '-l', '1', f, '-']).toString();
  expect(txt).toContain('Fait à Antony, le 16/12/2026 — 1 234,56 €');   // chữ thật
  expect(txt).toContain('Nguyễn Văn Ánh — Trường Đại học, Hà Nội: ỷ ợ ữ ặ ẫ');                             // tiếng Việt: chữ thật, font Arimo nhúng vào file
  const fonts = execFileSync('pdffonts', [f]).toString();
  expect(fonts).toMatch(/Helvetica/);
  expect(fonts).toMatch(/Arimo-Regular\s+CID TrueType\s+Identity-H\s+yes/);
  expect(await imagesOnPage(out.bytes, 0)).toBe(0);                      // không còn ảnh chữ nào
  // vị trí: chữ bắt đầu ở khoảng x = 20 % bề rộng trang, y ≈ 30 % chiều cao
  const m = bbox(f).match(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="[\d.]+" yMax="([\d.]+)">Fait<\/word>/);
  const W = +bbox(f).match(/<page width="([\d.]+)"/)[1], H = +bbox(f).match(/height="([\d.]+)"/)[1];
  expect(Math.abs(+m[1] / W - .2)).toBeLessThan(.03);
  expect(Math.abs((+m[2] + +m[3]) / 2 / H - .3)).toBeLessThan(.03);
});

test('edited text in a metric-compatible font becomes real text when "remove for good" is off', async ({ page }) => {
  await openApp(page); await addFiles(page, 'bail.pdf');
  await page.locator('.pg').first().click(); await page.click('[data-act=edit]'); await page.keyboard.press('e'); await page.waitForTimeout(400);
  await page.locator('[data-erase]').uncheck();
  const b = await page.locator('.sheet .paper.active').boundingBox();
  await page.mouse.click(b.x + b.width * .19, b.y + b.height * .079);
  await page.locator('.sheet .ed-inline').fill('CONTRAT DE BAIL MEUBLÉ'); await page.keyboard.press('Enter');
  await page.click('[data-ok]');
  const out = await download(page, () => page.click('[data-act=save]'));
  const f = save(out.bytes, 'b.pdf');
  const txt = execFileSync('pdftotext', ['-f', '1', '-l', '1', f, '-']).toString().replace(/\s+/g, ' ');
  expect(txt).toContain('CONTRAT DE BAIL');                           // (chữ cũ vẫn nằm dưới ô che nên pdftotext có thể tách dòng)
  expect(txt).toContain('MEUBLÉ');
  expect(execFileSync('pdffonts', [f]).toString()).toMatch(/Helvetica-Bold/);
});
