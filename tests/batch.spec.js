import { test, expect } from '@playwright/test';
import { openApp, fx, imagesOnPage, pageText } from './helpers.js';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';

test.beforeEach(async ({ page }) => { await openApp(page); });

test('batch recipe: remove blanks, number, watermark several files', async ({ page }) => {
  await page.locator('[data-tile=batch]').click();
  await page.check('#batch [data-step=removeBlank]');
  await page.check('#batch [data-step=numbers]');
  await page.check('#batch [data-step=watermark]');
  await page.fill('#batch [data-p=wmtext]', 'COPIE');
  await page.fill('#batch [data-p=name]', '{name}_ok');
  // lưu công thức rồi tải lại trang: công thức vẫn còn
  await page.fill('#batch [data-recname]', 'Archive');
  await page.click('#batch [data-save]');
  await page.reload();
  if (!(await page.locator('#batch').evaluate(d => d.open))) await page.locator('[data-tile=batch]').click();
  await expect(page.locator('#batch [data-saved] option').nth(1)).toHaveText('Archive');
  await expect(page.locator('#batch [data-step=watermark]')).toBeChecked();

  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#batch [data-run]')]);
  const done = page.waitForEvent('download');
  await chooser.setFiles([fx('stack.pdf'), fx('a.pdf')]);
  const d = await done;
  expect(d.suggestedFilename()).toMatch(/\.zip$/);
  const dir = await mkdtemp(join(tmpdir(), 'batch-')), zip = join(dir, 'o.zip');
  await writeFile(zip, await readFile(await d.path()));
  execFileSync('unzip', ['-q', zip, '-d', dir]);
  const stack = await readFile(join(dir, 'stack_ok.pdf')), a = await readFile(join(dir, 'a_ok.pdf'));
  expect((await PDFDocument.load(stack)).getPageCount()).toBe(4);   // 6 trang - 2 trang trắng
  expect((await PDFDocument.load(a)).getPageCount()).toBe(3);
  expect(await imagesOnPage(stack, 0)).toBe(0);                      // số trang + watermark: chữ thật, không phải ảnh
  expect(await pageText(stack, 0)).toContain('COPIE');
  await expect(page.locator('.pg')).toHaveCount(0);                  // bàn không bị đụng tới
});

test('batch recipe deduplicates colliding output names in zip', async ({ page }) => {
  await page.locator('[data-tile=batch]').click();
  await page.check('#batch [data-step=rotate]');
  await page.fill('#batch [data-p=name]', 'fixed_doc');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#batch [data-run]')]);
  const done = page.waitForEvent('download');
  await chooser.setFiles([fx('stack.pdf'), fx('a.pdf')]);
  const d = await done;
  const dir = await mkdtemp(join(tmpdir(), 'batch-dedupe-')), zip = join(dir, 'o.zip');
  await writeFile(zip, await readFile(await d.path()));
  const names = execFileSync('unzip', ['-Z1', zip]).toString().trim().split('\n');
  expect(names).toEqual(['fixed_doc.pdf', 'fixed_doc_2.pdf']);
});
