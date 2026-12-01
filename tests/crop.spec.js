import { test, expect } from '@playwright/test';
import { openApp, addFiles, download, pageCount, pageText, openTool, waitIdle, dragOnPaper } from './helpers.js';
import { PDFDocument } from 'pdf-lib';

const boxes = async bytes => (await PDFDocument.load(bytes)).getPages().map(p => { const b = p.getMediaBox(); return [Math.round(b.width), Math.round(b.height)]; });

test.beforeEach(async ({ page }) => { await openApp(page); });

test('auto-trim margins keeps the text and makes the page smaller', async ({ page }) => {
  await addFiles(page, 'bail.pdf');                                   // A4, chữ chỉ ở phần trên
  await openTool(page, 'crop');
  await page.click('#crop [data-action=auto]');
  await expect(page.locator('#toast')).toContainText('2');
  await waitIdle(page);
  const out = await download(page, () => page.click('[data-act=save]'));
  const b = await boxes(out.bytes);
  expect(b[0][0]).toBeLessThan(595); expect(b[0][1]).toBeLessThan(842);
  expect(await pageText(out.bytes, 0)).toContain('CONTRAT DE LOCATION'); // chữ vẫn là chữ
  // khổ A4: nội dung đã cắt được đặt vào giữa trang A4
  await page.selectOption('#crop [data-opt=fit]', 'a4');
  await page.click('#crop [data-action=fit]');
  const out2 = await download(page, () => page.click('[data-act=save]'));
  expect(await boxes(out2.bytes)).toEqual([[595, 842], [595, 842]]);
  expect(await pageText(out2.bytes, 0)).toContain('CONTRAT DE LOCATION');
  // bỏ cắt -> trang như cũ
  await page.click('#crop [data-action=reset]');
  const out3 = await download(page, () => page.click('[data-act=save]'));
  expect(await boxes(out3.bytes)).toEqual([[595, 842], [595, 842]]);
});

test('crop by hand in the page editor, survives rotation', async ({ page }) => {
  await addFiles(page, 'bail.pdf');
  await page.locator('.pg').first().click();
  await openTool(page, 'crop');
  await page.click('#crop [data-action=manual]');
  await expect(page.locator('.sheet .ed-pages')).toHaveAttribute('data-mode', 'crop');
  await dragOnPaper(page, .1, .05, .9, .5);                           // giữ nửa trên
  await expect(page.locator('.sheet .ov.crop')).toHaveCount(1);
  await page.click('[data-ok]');
  const out = await download(page, () => page.click('[data-act=save]'));
  const [[w, h]] = await boxes(out.bytes);
  expect(w / 595).toBeCloseTo(.8, 1); expect(h / 842).toBeCloseTo(.45, 1);
  expect(await pageCount(out.bytes)).toBe(2);
  // xoay trang rồi mở lại trình sửa: khung cắt vẫn bao đúng phần trên của nội dung (nay nằm bên phải)
  await page.keyboard.press('r');
  await page.click('[data-act=edit]');
  await page.click('[data-m=crop]');
  const left = await page.locator('.sheet .ov.crop').evaluate(e => parseFloat(e.style.left));
  expect(left).toBeGreaterThan(60);                                    // tâm khung lệch sang phải
});
