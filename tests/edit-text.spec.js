// Sửa chữ có sẵn: che chữ cũ, gõ lại bằng đúng font của PDF (hoặc font cùng kích thước gần nhất).
import { test, expect } from '@playwright/test';
import { openApp, addFiles, clickOnPaper, download } from './helpers.js';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

async function openEditor(page, file) {
  await openApp(page); await addFiles(page, file);
  await page.locator('.pg').first().click();
  await page.click('[data-act=edit]');
  await page.keyboard.press('e');
  await expect(page.locator('.sheet .ed-pages')).toHaveAttribute('data-mode', 'edit');
  await page.waitForTimeout(400); // trang vẽ xong (để lấy màu)
}
const ov = page => page.locator('.sheet .paper.active .ov:not(.hl-preview)');
const ta = page => page.locator('.sheet .ed-inline');

test('embedded font that has all the letters: same font from the file', async ({ page }) => {
  await openEditor(page, 'article.pdf');
  await clickOnPaper(page, .22, .160);                       // "Introduction" (DejaVu Sans Bold, nhúng một phần)
  await expect(ta(page)).toHaveValue('1. Introduction');
  await expect(page.locator('[data-fontinfo]')).toHaveClass(/exact/);
  await expect(page.locator('[data-fontinfo]')).toContainText('DejaVu Sans');
  expect(await ta(page).evaluate(e => e.style.fontFamily)).toMatch(/pdfw-|g_d\d+_f\d+/);
  await ta(page).fill('1. Présentation');
  await page.keyboard.press('Enter');
  await expect(ta(page)).toHaveCount(0);
  await expect(ov(page)).toHaveCount(2);                     // ô che + chữ mới
  // chữ mới nằm đúng dòng cũ: cùng đường chân chữ, cùng lề trái
  const [cover, txt] = await Promise.all([ov(page).nth(0).boundingBox(), ov(page).nth(1).boundingBox()]);
  expect(Math.abs(txt.x - cover.x)).toBeLessThan(cover.height * .6);
  expect(txt.y).toBeGreaterThan(cover.y - cover.height * .5); expect(txt.y + txt.height).toBeLessThan(cover.y + cover.height * 1.5);
  // 1 bước hoàn tác cho cả ô che và chữ
  await page.keyboard.press('Control+z'); await expect(ov(page)).toHaveCount(0);
});

test('letter missing from the embedded subset: falls back to a same-width font and says why', async ({ page }) => {
  await openEditor(page, 'article.pdf');
  await clickOnPaper(page, .22, .160);
  await ta(page).fill('1. Quỹ');                             // "ỹ" không có trong font nhúng (subset)
  await expect(page.locator('[data-fontinfo]')).toHaveClass(/approx/);
  await expect(page.locator('[data-fontinfo]')).toContainText('ỹ');
  expect(await ta(page).evaluate(e => e.style.fontFamily)).toMatch(/^Arimo/); // DejaVu Sans -> font không chân cùng nhóm
  await ta(page).fill('1. Intro');                           // lại đủ ký tự -> về font của file
  await expect(page.locator('[data-fontinfo]')).toHaveClass(/exact/);
  await ta(page).fill('1. Quỹ');
  await page.keyboard.press('Enter');
  await expect(ov(page)).toHaveCount(2);
  await expect(page.locator('[data-fontinfo]')).toHaveClass(/approx/);
  await clickOnPaper(page, .5, .190);                        // dòng khác; Esc = huỷ, gỡ ô che
  await expect(ta(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(ov(page)).toHaveCount(2);
});

test('font not embedded (Helvetica): metric-compatible Arimo, keeps colour, Esc cancels, unchanged = nothing', async ({ page }) => {
  await openEditor(page, 'bail.pdf');
  await clickOnPaper(page, .19, .079);                       // "CONTRAT DE LOCATION" (Helvetica-Bold, không nhúng)
  await expect(ta(page)).toHaveValue('CONTRAT DE LOCATION');
  await expect(page.locator('[data-fontinfo]')).toHaveClass(/approx/);
  await expect(page.locator('[data-fontinfo]')).toContainText('Arimo');
  const st = await ta(page).evaluate(e => ({ f: e.style.fontFamily, w: e.style.fontWeight }));
  expect(st.f).toMatch(/^Arimo/); expect(st.w).toBe('700');
  await page.keyboard.press('Escape');                       // huỷ
  await expect(ov(page)).toHaveCount(0);
  await clickOnPaper(page, .19, .079); await page.keyboard.press('Enter'); // không đổi gì
  await expect(ov(page)).toHaveCount(0);
  await clickOnPaper(page, .19, .079);
  await ta(page).fill('CONTRAT DE BAIL');
  await page.keyboard.press('Enter');
  await expect(ov(page)).toHaveCount(2);
  await expect(ov(page).nth(1)).toHaveClass(/normal/);       // chữ sửa: không hoà màu với nền
  await page.click('[data-ok]');
  await expect(page.locator('.pg .badge.edited')).toHaveCount(1);
  // PDF xuất ra: vùng tiêu đề là chữ mới, đúng chỗ (so ảnh render trước / sau)
  const out = await download(page, () => page.click('[data-act=save]'));
  let ok = true; try { execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' }); } catch { ok = false; }
  if (!ok) return;
  const d = mkdtempSync(join(tmpdir(), 'edit-')); writeFileSync(join(d, 'o.pdf'), out.bytes);
  const box = f => execFileSync('python3', ['-c', `
import subprocess, glob; from PIL import Image
subprocess.run(['pdftoppm', '-r', '100', '-f', '1', '-l', '1', '-x', '0', '-y', '60', '-W', '827', '-H', '60', '-gray', '${f}', '${d}/r'], check=True)
im = Image.open(sorted(glob.glob('${d}/r*.pgm'))[-1]); w, h = im.size; px = im.load()
cols = [x for x in range(w) if any(px[x, y] < 128 for y in range(h))]; rows = [y for y in range(h) if any(px[x, y] < 128 for x in range(w))]
print(min(cols), max(cols), min(rows), max(rows))`]).toString().trim().split(' ').map(Number);
  const before = box(new URL('./fixtures/bail.pdf', import.meta.url).pathname), after = box(join(d, 'o.pdf'));
  // "CONTRAT DE BAIL" ngắn hơn "CONTRAT DE LOCATION": mép phải lùi vào; lề trái, đỉnh và chân chữ giữ nguyên (±2 px ở 100 dpi)
  expect(Math.abs(after[0] - before[0])).toBeLessThanOrEqual(2);
  expect(after[1]).toBeLessThan(before[1] - 50);
  expect(Math.abs(after[2] - before[2])).toBeLessThanOrEqual(2);
  expect(Math.abs(after[3] - before[3])).toBeLessThanOrEqual(2);
  // mặc định "xoá hẳn chữ cũ": chữ cũ không còn trong file
  const txt = execFileSync('pdftotext', ['-f', '1', '-l', '1', join(d, 'o.pdf'), '-']).toString();
  expect(txt).not.toContain('LOCATION');
  // chỉ chữ được thay bị xoá: phần còn lại của trang và chữ mới đều là chữ thật (trang không thành ảnh)
  expect(txt).toContain('Article 7');
  expect(txt).toContain('CONTRAT DE BAIL');
  expect(await page.evaluate(() => window.__pdfwRedaction())).toMatchObject({ raster: 0, inplace: 1 }); // sửa tại chỗ, đúng font gốc
});

test('without "remove for good", the old text stays in the file (only covered)', async ({ page }) => {
  let ok = true; try { execFileSync('pdftotext', ['-v'], { stdio: 'ignore' }); } catch { ok = false; }
  test.skip(!ok, 'cần pdftotext');
  await openEditor(page, 'bail.pdf');
  await page.locator('[data-erase]').uncheck();
  await clickOnPaper(page, .19, .079);
  await ta(page).fill('CONTRAT DE BAIL'); await page.keyboard.press('Enter');
  await page.click('[data-ok]');
  const out = await download(page, () => page.click('[data-act=save]'));
  const d = mkdtempSync(join(tmpdir(), 'edit2-')); writeFileSync(join(d, 'o.pdf'), out.bytes);
  const txt = execFileSync('pdftotext', ['-f', '1', '-l', '1', join(d, 'o.pdf'), '-']).toString();
  expect(txt).toContain('LOCATION');                                  // chữ cũ vẫn trích được
  expect(txt).toContain('Article');                                   // trang vẫn là chữ thật (không thành ảnh)
});
