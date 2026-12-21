import { test, expect } from '@playwright/test';
import { openApp, addFiles, download, openTool, waitIdle, imagesOnPage, pageCount, pageSize, fx, setLang } from './helpers.js';

test.beforeEach(async ({ page }) => { await openApp(page); });

test('merge and split', async ({ page }) => {
  await addFiles(page, 'a.pdf', 'b.pdf');
  await expect(page.locator('.pg')).toHaveCount(5);
  const merged = await download(page, () => page.click('[data-act=save]'));
  expect(merged.name).toBe('a-merged.pdf');
  expect(await pageCount(merged.bytes)).toBe(5);

  await openTool(page, 'split');
  await page.fill('#split [data-opt=ranges]', '1-2, 3-');
  const zip = await download(page, () => page.click('#split [data-action=go]'));
  expect(zip.name).toBe('a-split.zip');

  await page.fill('#split [data-opt=ranges]', '0');
  await page.click('#split [data-action=go]');
  await expect(page.locator('#toast')).toContainText('outside');
});

test('page operations with undo / redo', async ({ page }) => {
  await addFiles(page, 'a.pdf');
  await page.locator('.pg').first().click();
  await page.keyboard.press('r');
  await expect(page.locator('.pg .th').first()).toHaveAttribute('data-rot', '90');
  await page.keyboard.press('Delete');
  await expect(page.locator('.pg')).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.pg')).toHaveCount(3);
  const out = await download(page, () => page.keyboard.press('Control+s'));
  const doc = await (await import('pdf-lib')).PDFDocument.load(out.bytes);
  expect(doc.getPage(0).getRotation().angle).toBe(90);
});

test('sign a page from a signature photo', async ({ page }) => {
  await addFiles(page, 'a.pdf');
  await openTool(page, 'sign');
  await page.setInputFiles('#sign [data-sigfile]', fx('sig.jpg'));
  await expect(page.locator('#sign .sigitem')).toHaveCount(1);
  await page.locator('.pg').first().click();
  await page.click('#sign [data-action=place]');
  await expect(page.locator('.paper .ov')).toHaveCount(1);
  await page.click('[data-ok]');
  await expect(page.locator('.pg').first().locator('.badge')).toBeVisible();
  const out = await download(page, () => page.click('[data-act=save]'));
  expect(await imagesOnPage(out.bytes, 0)).toBeGreaterThan(0);
  expect(await imagesOnPage(out.bytes, 1)).toBe(0);
});

test('auto-sign a French form', async ({ page }) => {
  await addFiles(page, 'bail.pdf');
  await openTool(page, 'sign');
  await page.click('#sign [data-action=auto]');
  await expect(page.locator('.auto [data-need]')).toBeVisible();      // chưa có chữ ký -> tạo ngay
  await page.setInputFiles('.auto [data-mkfile]', fx('sig.jpg'));
  await expect(page.locator('.auto [data-sigprev] img')).toBeVisible();
  await expect(page.locator('.spots .chk')).toHaveCount(3);           // Fait à… + 2 ô Signature
  await expect(page.locator('.auto [data-mention]')).toHaveValue('Lu et approuvé'); // văn bản tiếng Pháp
  await page.locator('.spots .chk').nth(1).locator('input').uncheck(); // bỏ ô "bailleur"
  await page.fill('.auto [data-city]', 'Antony');
  await page.click('.auto [data-apply]');
  await expect(page.locator('.paper .ov')).toHaveCount(4);            // nơi, ngày, lời ghi, chữ ký
  await page.click('[data-ok]');
  await expect(page.locator('.pg').nth(1).locator('.badge')).toBeVisible();
});

test('scanner straightens a document photo', async ({ page }) => {
  await page.click('#empty [data-task=scan]');
  await page.setInputFiles('[data-pickfile]', fx('scan.jpg'));
  await expect(page.locator('[data-view=edit]')).toBeVisible();
  await page.click('[data-use]');
  await expect(page.locator('.scan-pg')).toHaveCount(1);
  await page.click('[data-finish]');
  await expect(page.locator('.pg')).toHaveCount(1);
  const out = await download(page, () => page.click('[data-act=save]'));
  const size = await pageSize(out.bytes);
  expect(Math.round(size.width)).toBe(595);
  expect(Math.round(size.height)).toBe(842);
});

test('language choice is remembered', async ({ page }) => {
  await setLang(page, 'fr');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page.locator('#empty h2')).toHaveText('Que voulez-vous faire ?');
});

test('history restores the last session', async ({ page }) => {
  await addFiles(page, 'a.pdf');
  await page.locator('.pg').first().click();
  await page.keyboard.press('r');
  // đợi tự lưu (kể cả góc xoay 90°) vào IndexedDB hoàn tất trước khi reload
  await expect.poll(() => page.evaluate(() => new Promise(ok => {
    if (!document.querySelector('#recent')) return ok(false);
    const r = indexedDB.open('pdf-workbench', 1);
    r.onerror = () => ok(false);
    r.onsuccess = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('sessions')) { d.close(); return ok(false); }
      const q = d.transaction('sessions', 'readonly').objectStore('sessions').getAll();
      q.onsuccess = () => { d.close(); ok(q.result.some(s => s.pages?.[0]?.rot === 90)); };
      q.onerror = () => { d.close(); ok(false); };
    };
  })), { timeout: 15_000 }).toBe(true);
  await page.reload();
  await expect(page.locator('#recent .recent')).toHaveCount(1);
  await page.click('#recent .recent');
  await expect(page.locator('.pg')).toHaveCount(3);
  await expect(page.locator('.pg .th').first()).toHaveAttribute('data-rot', '90');
});

test('OCR then accent-insensitive search', async ({ page }) => {
  test.setTimeout(180_000);
  await addFiles(page, 'vi_doc.png');
  await openTool(page, 'find');
  await page.check('#find input[value=vie]');
  await page.click('#find [data-ocr]');
  await waitIdle(page);
  await page.fill('#find [data-q]', 'hop dong');
  await expect(page.locator('#find [data-sum]')).toContainText('1 match');
  await expect(page.locator('#find .hit-row')).toContainText('HỢP ĐỒNG');
});

test('New session: saves the current one to History and clears the desk', async ({ page }) => {
  await addFiles(page, 'a.pdf');
  const btn = page.locator('[data-act=clear]');
  await expect(btn).toContainText('New session');
  await btn.click();
  await expect(page.locator('.pg')).toHaveCount(0);
  await expect(page.locator('#toast')).toContainText('History');
  await expect(page.locator('[data-act=undo]')).toBeDisabled();       // không lẫn với phiên cũ
  await expect(page.locator('#empty .recent')).toHaveCount(1);        // phiên cũ hiện ở "Phiên gần đây"
  await addFiles(page, 'b.pdf');
  await page.locator('[data-act=clear]').click();
  await expect(page.locator('#empty .recent')).toHaveCount(2);        // 2 phiên riêng biệt
});
