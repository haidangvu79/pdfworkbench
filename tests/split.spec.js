import { test, expect } from '@playwright/test';
import { openApp, addFiles, download, openTool } from './helpers.js';
import { readFile, mkdtemp } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';

test.beforeEach(async ({ page }) => { await openApp(page); });

/** Giải nén .zip (lưu kiểu store) -> [{ name, pages }] */
async function unzipPdfs(bytes) {
  const dir = await mkdtemp(join(tmpdir(), 'split-')), zip = join(dir, 'out.zip');
  await (await import('node:fs/promises')).writeFile(zip, bytes);
  const names = execFileSync('unzip', ['-Z1', zip]).toString().trim().split('\n');
  execFileSync('unzip', ['-q', zip, '-d', dir]);
  return Promise.all(names.map(async n => ({ name: n, pages: (await PDFDocument.load(await readFile(join(dir, n)))).getPageCount() })));
}

async function split(page, mode, extra = async () => {}) {
  await openTool(page, 'split');
  await page.selectOption('#split [data-opt=mode]', mode);
  await extra();
  return unzipPdfs((await download(page, () => page.click('#split [data-action=go]'))).bytes);
}

test('split at blank separator pages', async ({ page }) => {
  await addFiles(page, 'stack.pdf');
  const files = await split(page, 'blank');
  expect(files.map(f => f.pages)).toEqual([2, 1, 1]);              // 2 trang trắng bị bỏ
});

test('split when a page contains words, named from content', async ({ page }) => {
  await addFiles(page, 'stack.pdf');
  const files = await split(page, 'text', async () => {
    await page.fill('#split [data-opt=pattern]', 'facture n°|relance');
    await page.selectOption('#split [data-opt=autoname]', 'yes');
  });
  expect(files.map(f => f.name)).toEqual(['Facture n° 2026-001.pdf', 'Facture n° 2026-002.pdf', 'Lettre de relance.pdf']);
  expect(files.map(f => f.pages)).toEqual([3, 2, 1]);              // trang trắng đi kèm tài liệu đứng trước
});

test('split by bookmarks', async ({ page }) => {
  await addFiles(page, 'stack-bookmarks.pdf');
  const files = await split(page, 'bookmarks');
  expect(files.map(f => f.name)).toEqual(['Facture 001.pdf', 'Facture 002.pdf', 'Relance.pdf']);
  expect(files.map(f => f.pages)).toEqual([3, 2, 1]);
});

test('split by text preserves regex escapes and reports invalid syntax cleanly', async ({ page }) => {
  await addFiles(page, 'stack.pdf');
  await openTool(page, 'split');
  await page.selectOption('#split [data-opt=mode]', 'text');
  await page.fill('#split [data-opt=pattern]', 'Facture (2026');
  await page.click('#split [data-action=go]');
  await expect(page.locator('#toast')).toContainText(/Invalid search pattern/i);

  const files = await split(page, 'text', async () => {
    await page.fill('#split [data-opt=pattern]', 'facture\\s+n\\D+2026|relance');
    await page.selectOption('#split [data-opt=autoname]', 'yes');
  });
  expect(files.map(f => f.pages)).toEqual([3, 2, 1]);
});
