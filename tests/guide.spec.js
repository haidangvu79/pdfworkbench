// Hướng dẫn cho người mới, file mẫu, cảnh báo chữ ký số, Giới thiệu, Báo lỗi.
import { test, expect } from '@playwright/test';
import { PDFDocument, PDFName, PDFNumber, PDFHexString, PDFString } from 'pdf-lib';
import { openApp, addFiles, setLang } from './helpers.js';

test('first launch: the quick tour spotlights the real buttons, and only runs once', async ({ page }) => {
  await openApp(page, { guide: true });
  const card = page.locator('.tour-card');
  await expect(card).toBeVisible();
  await expect(card).toContainText('1 / 4');
  // khoanh sáng đúng khối "chọn việc"
  const hole = await page.locator('.tour-hole').boundingBox(), tasks = await page.locator('#empty .tasks').boundingBox();
  expect(Math.abs(hole.x + 6 - tasks.x)).toBeLessThan(3); expect(Math.abs(hole.width - 12 - tasks.width)).toBeLessThan(3);
  await page.keyboard.press('ArrowRight');
  await expect(card).toContainText('2 / 4');
  await page.click('.tour-card [data-go="-1"]');
  await expect(card).toContainText('1 / 4');
  await page.click('.tour-card [data-go=skip]');
  await expect(page.locator('.tour')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#empty')).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.locator('.tour')).toHaveCount(0);                 // đã xem rồi: không tự chạy lại
});

test('guide panel: task cards with button-like keys; sample file opens with a form and a tour', async ({ page }) => {
  await openApp(page, { viewer: true });
  await page.keyboard.press('F1');
  await expect(page.locator('.helpg .g-card')).toHaveCount(9);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await expect(page.locator('.helpg .g-card').first().locator('.gk').first()).toBeVisible();
  await page.click('.helpg [data-sample]');
  await expect(page.locator('.viewer')).toBeVisible();
  await expect(page.locator('.tour-card')).toBeVisible();
  await expect(page.locator('.tour-card h3')).toHaveText('Thumbnails');
  for (let i = 0; i < 7; i++) { if (!(await page.locator('.tour').count())) break; await page.keyboard.press('Enter'); }
  await expect(page.locator('.tour')).toHaveCount(0);
  await expect(page.locator('.viewer .textLayer span', { hasText: 'Attestation' }).first()).toBeVisible();
  // "Chỉ cho tôi" của thẻ Ký giấy tờ -> sang bàn trang + tour bàn trang
  await page.keyboard.press('F1');
  await page.locator('.helpg .g-card').nth(1).locator('[data-show]').click();
  await expect(page.locator('.tour-card h3')).toHaveText('Pages');
});

test('guide is translated (Vietnamese)', async ({ page }) => {
  await openApp(page);
  await setLang(page, 'vi');
  await expect(page.locator('[data-guide-sample]')).toHaveText('Thử với file mẫu');
  await page.click('[data-guide-help]');
  await expect(page.locator('.helpg .g-card h3').first()).toContainText('Xem, tô sáng, ghi chú');
});

test('digitally signed PDF: warning on open, badge in the viewer, reminder on save', async ({ page }) => {
  const doc = await PDFDocument.create(); doc.addPage([595, 842]).drawText('Signed contract', { x: 50, y: 780 });
  const sig = doc.context.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite', SubFilter: 'ETSI.CAdES.detached', ByteRange: [0, 100, 200, 300].map(n => PDFNumber.of(n)), Contents: PDFHexString.of('00'.repeat(32)), M: PDFString.of('D:20261217') });
  doc.context.register(sig); void PDFName;
  const bytes = Buffer.from(await doc.save({ useObjectStreams: false }));
  await openApp(page, { viewer: true });
  await page.setInputFiles('#fileIn', { name: 'contrat-signe.pdf', mimeType: 'application/pdf', buffer: bytes });
  await expect(page.locator('#toast')).toContainText('digital signature');
  await expect(page.locator('.viewer .vw-signed')).toBeVisible();
  await page.locator('.viewer .vw-container').focus();
  const dl = page.waitForEvent('download'); await page.keyboard.press('Control+s'); await dl;
  await expect(page.locator('#toast')).toContainText('no longer carries a valid signature');
});

test('About shows version + licences; Report prepares details without file names', async ({ page }) => {
  await openApp(page);
  await addFiles(page, 'bail.pdf');
  await page.click('#bMore'); await page.click('#moreMenu [data-act=about]');
  await expect(page.locator('.about .ab-ver')).toContainText('PDF Workbench 1.0');
  await page.click('.about summary');
  await expect(page.locator('.ab-pre')).toContainText('pdf-lib');
  await expect(page.locator('.ab-pre')).toContainText('SIL OPEN FONT LICENSE');
  await page.click('.about [data-report]');
  await page.click('.report summary');
  const tech = await page.locator('.report [data-tech]').textContent();
  expect(tech).toContain('File 1: pdf, 2 p');
  expect(tech).not.toContain('bail');
});
