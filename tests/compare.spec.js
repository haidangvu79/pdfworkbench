import { test, expect } from '@playwright/test';
import { openApp, addFiles, openTool } from './helpers.js';

test.beforeEach(async ({ page }) => { await openApp(page); });

test('compare two versions by text', async ({ page }) => {
  await addFiles(page, 'contract-v1.pdf', 'contract-v2.pdf');
  await openTool(page, 'compare');
  await page.click('#compare [data-action=go]');
  await expect(page.locator('.cmp-sum')).toHaveText('3 changes: 1 added, 0 removed, 2 modified');
  const items = await page.locator('.cmp-item span').allTextContents();
  expect(items).toEqual(['15 mars → 30 avril', '30 → 45', 'Penalites de retard 1% par semaine.']);
  await expect(page.locator('.cmp-page canvas')).toHaveCount(2);
});

test('compare two versions by appearance', async ({ page }) => {
  await addFiles(page, 'contract-v1.pdf', 'contract-v2.pdf');
  await openTool(page, 'compare');
  await page.selectOption('#compare [data-opt=how]', 'visual');
  await page.click('#compare [data-action=go]');
  await expect(page.locator('.cmp-sum')).toHaveText('1 of 1 page(s) differ');
});
