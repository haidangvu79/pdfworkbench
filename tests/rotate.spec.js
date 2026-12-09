// Xoay trang sau khi đã che / sửa / ký: lớp phủ phải xoay theo trang (trước đây chữ đã che đen bị lộ ra).
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openApp, addFiles, dragOnPaper, clickOnPaper, download } from './helpers.js';

let tools = true;
try { execFileSync('pdftotext', ['-v'], { stdio: 'ignore' }); execFileSync('python3', ['-c', 'import PIL']); } catch { tools = false; }
test.skip(!tools, 'cần pdftoppm + Pillow');
const d = mkdtempSync(join(tmpdir(), 'rot-'));

/** độ đậm trung bình (0 trắng .. 255 đen) của vùng (phần trang) trên trang 1 */
function ink(bytes, tag, [x0, y0, x1, y1]) {
  const f = join(d, tag + '.pdf'); writeFileSync(f, bytes);
  return +execFileSync('python3', ['-c', `
import subprocess, glob; from PIL import Image
subprocess.run(['pdftoppm', '-r', '50', '-f', '1', '-l', '1', '-gray', '${f}', '${d}/${tag}'], check=True)
im = Image.open(sorted(glob.glob('${d}/${tag}*.pgm'))[-1]); W, H = im.size
c = im.crop((int(${x0}*W), int(${y0}*H), int(${x1}*W), int(${y1}*H)))
print(255 - sum(c.getdata()) / (c.size[0] * c.size[1]))`]).toString();
}
// tiêu đề "CONTRAT DE LOCATION" của bail.pdf, khi trang chưa xoay: x .08–.5, y .06–.1
const TITLE = [.08, .06, .5, .1];
const rotBox = ([x0, y0, x1, y1], k) => { let b = [x0, y0, x1, y1]; for (let i = 0; i < k; i++) b = [1 - b[3], b[0], 1 - b[1], b[2]]; return b; };

async function rotateFirst(page, times) {
  for (let i = 0; i < times; i++) { await page.locator('.pg').first().hover(); await page.locator('.pg').first().locator('[data-pa=rot]').click(); }
  await expect(page.locator('.pg .th').first()).toHaveAttribute('data-rot', String(times * 90 % 360));
}
async function editor(page) {
  await page.locator('.pg').first().click(); await page.click('[data-act=edit]');
}

for (const k of [1, 2, 3]) test(`redaction stays on the redacted text after rotating ${k * 90}°`, async ({ page }) => {
  await openApp(page); await addFiles(page, 'bail.pdf');
  await editor(page); await page.keyboard.press('r');
  await dragOnPaper(page, .06, .055, .55, .105);
  await page.click('[data-ok]'); await expect(page.locator('.sheet')).toHaveCount(0);
  await rotateFirst(page, k);
  const out = await download(page, () => page.click('[data-act=save]'));
  const box = rotBox(TITLE, k);
  expect(ink(out.bytes, 'r' + k, box)).toBeGreaterThan(200);  // vùng tiêu đề (đã xoay) vẫn đen kín
  expect(execFileSync('pdftotext', ['-f', '1', '-l', '1', join(d, 'r' + k + '.pdf'), '-']).toString()).not.toContain('CONTRAT');
});

test('edited text and signature-like image follow a 90° rotation', async ({ page }) => {
  await openApp(page); await addFiles(page, 'bail.pdf');
  await editor(page); await page.keyboard.press('e'); await page.waitForTimeout(400);
  await clickOnPaper(page, .19, .079); await page.locator('.sheet .ed-inline').fill('CONTRAT DE BAIL'); await page.keyboard.press('Enter');
  await page.click('[data-ok]'); await expect(page.locator('.sheet')).toHaveCount(0);
  const before = await download(page, () => page.click('[data-act=save]'));
  await rotateFirst(page, 1);
  const after = await download(page, () => page.click('[data-act=save]'));
  // vùng "LOCATION" (bên phải tiêu đề cũ) phải trắng ở cả hai: ô che xoay theo
  const loc = [.46, .06, .56, .1]; // cuối chữ LOCATION cũ, sau chữ BAIL mới
  expect(ink(before.bytes, 'e0', loc)).toBeLessThan(8);
  expect(ink(after.bytes, 'e1', rotBox(loc, 1))).toBeLessThan(8);
  // chữ mới vẫn ở vùng tiêu đề đã xoay
  expect(ink(after.bytes, 'e2', rotBox([.08, .06, .3, .1], 1))).toBeGreaterThan(25);
});
