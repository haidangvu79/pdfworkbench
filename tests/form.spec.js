import { test, expect } from '@playwright/test';
import { openApp, addFiles, download, pageText } from './helpers.js';
import { PDFDocument } from 'pdf-lib';

test.beforeEach(async ({ page }) => { await openApp(page); });

test('fill a regular PDF form, save it fillable, export it flattened', async ({ page }) => {
  await addFiles(page, 'form.pdf');
  await expect(page.locator('#toast')).toContainText('form');
  const sheet = page.locator('.sheet');
  await expect(sheet.locator('.form-page')).toHaveCount(1);                       // mở thẳng chế độ điền
  const nom = sheet.locator('.annotationLayer input[type=text]').first();
  await expect(sheet.locator('.annotationLayer input[type=text]').nth(1)).toHaveValue('Jean');
  await nom.fill('Éloïse Dupont');
  await sheet.locator('.annotationLayer select').selectOption('Suisse');
  await sheet.locator('.annotationLayer input[type=checkbox]').check();
  await sheet.locator('.annotationLayer textarea').fill('Ligne 1\nLigne 2');
  const thumb0 = await page.locator('.pg .th img').getAttribute('src');

  // Lưu form: vẫn là form, giá trị đã nằm trong file
  const saved = await download(page, () => sheet.locator('[data-saveform]').click());
  const f = (await PDFDocument.load(saved.bytes)).getForm();
  expect(f.getTextField('nom').getText()).toBe('Éloïse Dupont');
  expect(f.getDropdown('pays').getSelected()).toEqual(['Suisse']);
  expect(f.getCheckBox('accepte').isChecked()).toBe(true);
  expect(f.getTextField('remarques').getText()).toContain('Ligne 2');

  await sheet.locator('[data-done]').click();
  await expect(sheet).toHaveCount(0);
  await expect.poll(() => page.locator('.pg .th img').getAttribute('src')).not.toBe(thumb0); // thumbnail vẽ lại có giá trị mới

  // Lưu PDF từ bàn làm việc: form được làm phẳng, giá trị thành chữ thường
  const out = await download(page, () => page.click('[data-act=save]'));
  const d = await PDFDocument.load(out.bytes);
  expect(d.getForm().getFields().length).toBe(0);
  const txt = await pageText(out.bytes, 0);
  expect(txt).toContain('Éloïse Dupont');
  expect(txt).toContain('Suisse');

  // mở lại: giá trị vẫn còn
  await page.locator('.pg').first().click();
  await page.click('[data-act=form]');
  await expect(page.locator('.sheet .annotationLayer input[type=text]').first()).toHaveValue('Éloïse Dupont');
});

test('closing the form applies the values (thumbnail updates)', async ({ page }) => {
  await addFiles(page, 'form.pdf');
  const sheet = page.locator('.sheet');
  await expect(page.locator('.pg .th img')).toHaveCount(1);
  const thumb0 = await page.locator('.pg .th img').getAttribute('src');
  await sheet.locator('.annotationLayer input[type=text]').first().fill('Martin');
  await sheet.locator('[data-done]').click();
  await expect.poll(() => page.locator('.pg .th img').getAttribute('src')).not.toBe(thumb0);
  const out = await download(page, () => page.click('[data-act=save]'));
  expect(await pageText(out.bytes, 0)).toContain('Martin');
});
