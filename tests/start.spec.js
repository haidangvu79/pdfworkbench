// Màn hình bắt đầu: chọn việc -> chọn file -> vào thẳng đúng chỗ.
import { test, expect } from '@playwright/test';
import { openApp, fx } from './helpers.js';

async function task(page, name, ...files) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(`#empty [data-task=${name}]`)]);
  await chooser.setFiles(files.map(fx));
}

test('the six tasks are shown on an empty desk', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#empty [data-task]')).toHaveCount(7); // 6 việc + "tất cả công cụ"
  await expect(page.locator('#empty h2')).toHaveText('What do you want to do?');
});

test('Read → viewer (even when files normally open on the desk)', async ({ page }) => {
  await openApp(page);
  await task(page, 'view', 'stack.pdf');
  await expect(page.locator('.viewer .page canvas').first()).toBeVisible();
});

test('Fill in & sign → page editor in signature mode; a form file → form filling', async ({ page }) => {
  await openApp(page);
  await task(page, 'sign', 'bail.pdf');
  await expect(page.locator('.sheet .ed-pages')).toHaveAttribute('data-mode', 'sig');
  for (let i = 0; i < 3 && await page.locator('.sheet').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(200); } // (chưa có chữ ký: có thể mở thêm hộp tạo chữ ký)
  await expect(page.locator('.sheet')).toHaveCount(0);
  await page.click('[data-act=clear]'); await expect(page.locator('#empty')).toBeVisible();
  await task(page, 'sign', 'form.pdf');
  await expect(page.locator('.sheet .annotationLayer input').first()).toBeVisible();
});

test('Build a file → several files, merge tool open; Make it smaller → compress tool; Hide → redaction', async ({ page }) => {
  await openApp(page);
  await task(page, 'merge', 'a.pdf', 'b.pdf');
  await expect(page.locator('.pg')).toHaveCount(5);
  await expect(page.locator('#merge')).toHaveAttribute('open', '');
  await page.click('[data-act=clear]');
  await task(page, 'compress', 'photo-report.pdf');
  await expect(page.locator('#compress')).toHaveAttribute('open', '');
  await expect(page.locator('.viewer')).toHaveCount(0);
  await page.click('[data-act=clear]');
  await task(page, 'redact', 'bail.pdf');
  await expect(page.locator('.sheet .ed-pages')).toHaveAttribute('data-mode', 'redact');
});

test('a cancelled task does not affect the next plain "Choose files"', async ({ page }) => {
  await openApp(page, { viewer: true });
  const [ch] = await Promise.all([page.waitForEvent('filechooser'), page.click('#empty [data-task=redact]')]);
  await ch.setFiles([]);                                              // huỷ hộp chọn file
  const [ch2] = await Promise.all([page.waitForEvent('filechooser'), page.click('#bAdd2')]);
  await ch2.setFiles(fx('stack.pdf'));
  await expect(page.locator('.viewer')).toBeVisible();                // mặc định: 1 file -> trình xem, không phải che thông tin
  await expect(page.locator('.sheet')).toHaveCount(0);
});
