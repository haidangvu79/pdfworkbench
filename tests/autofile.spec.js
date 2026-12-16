// Tự lưu ra file (File System Access API; giả lập hộp chọn file của trình duyệt).
import { test, expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { openApp, addFiles } from './helpers.js';

const FAKE = () => {
  window.__afWrites = [];
  window.showSaveFilePicker = async opts => {
    window.__afSuggested = opts?.suggestedName;
    return {
      name: 'mon-dossier.pdf', kind: 'file',
      queryPermission: async () => 'granted', requestPermission: async () => 'granted',
      createWritable: async () => { const parts = []; return { write: async b => parts.push(b), close: async () => { const b = parts[0]; window.__afWrites.push(Array.from(new Uint8Array(b.buffer ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : b))); } }; },
    };
  };
};
const writes = page => page.evaluate(() => window.__afWrites.length);
const lastPdf = async page => PDFDocument.load(Uint8Array.from(await page.evaluate(() => window.__afWrites.at(-1))));

test('auto-save writes the PDF right away, then again after each change', async ({ page }) => {
  await page.addInitScript(FAKE);
  await openApp(page);
  await addFiles(page, 'a.pdf');
  await page.click('#bMore'); await page.click('#moreMenu [data-act=autofile]');
  await expect.poll(() => writes(page)).toBe(1);
  expect(await page.evaluate(() => window.__afSuggested)).toBe('a-copy.pdf');
  await expect(page.locator('#autofile')).toBeVisible();
  await expect(page.locator('#autofile')).toContainText('mon-dossier.pdf');
  await expect(page.locator('#autofile')).toHaveClass(/ok/);
  expect((await lastPdf(page)).getPageCount()).toBe(3);
  // sửa: xoá 1 trang -> vài giây sau file được ghi lại
  await page.locator('.pg').nth(1).click(); await page.keyboard.press('Delete');
  await expect(page.locator('.pg')).toHaveCount(2);
  await expect.poll(() => writes(page), { timeout: 10000 }).toBe(2);
  expect((await lastPdf(page)).getPageCount()).toBe(2);
  // tắt
  await page.click('#bMore'); await page.click('#moreMenu [data-act=autofile]');
  await expect(page.locator('#autofile')).toBeHidden();
  await page.locator('.pg').first().click(); await page.keyboard.press('r');
  await page.waitForTimeout(3500);
  expect(await writes(page)).toBe(2);
});

test('browsers without file access: clear message, history still saves', async ({ page }) => {
  await page.addInitScript(() => { delete window.showSaveFilePicker; });
  await openApp(page);
  await addFiles(page, 'a.pdf');
  await page.click('#bMore'); await page.click('#moreMenu [data-act=autofile]');
  await expect(page.locator('#toast')).toContainText('History');
});
