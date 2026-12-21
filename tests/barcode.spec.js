// Mã 2D-Doc (DataMatrix) / QR phải còn đọc được sau khi nén / đóng filigrane.
// Cần: python3 + zxing-cpp + pdftoppm (thiếu thì bỏ qua test). Fixture: tests/tools/make-2ddoc.py
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openApp, addFiles, download, openTool, waitIdle } from './helpers.js';

const READER = fileURLToPath(new URL('./tools/read-codes.py', import.meta.url));
let hasReader = true;
try { execFileSync('python3', ['-c', 'import zxingcpp']); execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' }); } catch { hasReader = false; }

const dir = mkdtempSync(join(tmpdir(), 'codes-'));
/** số mã đọc được trên từng trang (render 300 dpi, như máy scan / đầu đọc) */
function codes(bytes, tag) {
  const f = join(dir, tag + '.pdf'); writeFileSync(f, bytes);
  return JSON.parse(execFileSync('python3', [READER, f, '300']).toString()).map(p => p.map(c => c.split(':')[0]).join('+') || '—');
}
const ORIGINAL = ['DataMatrix', 'DataMatrix+QRCode', 'DataMatrix'];
// Lỗi đã biết (05/12/2026): các trường hợp này làm hỏng mã -> test.fail cho tới khi sửa
const KNOWN_BAD = new Set(); // v0.20: vùng có mã được giữ nét khi nén (core/codes.js)

test.skip(!hasReader, 'cần python3 + zxing-cpp + pdftoppm');
test.beforeEach(async ({ page }) => { await openApp(page); await addFiles(page, 'doc-2ddoc.pdf'); });

for (const level of ['light', 'medium', 'strong', 'max']) {
  test(`codes readable after compress: ${level}`, async ({ page }) => {
    test.fail(KNOWN_BAD.has(level), 'mức nén này làm hỏng mã');
    await openTool(page, 'compress');
    await page.selectOption('#compress [data-opt=level]', level);
    const out = await download(page, () => page.click('#compress [data-action=go]'));
    await waitIdle(page);
    console.log('SIZE', level, out.bytes.length);
    expect(codes(out.bytes, level)).toEqual(ORIGINAL);
  });
}

for (const mb of ['0.4', '0.2', '0.1']) {
  test(`codes readable after compress to ${mb} MB`, async ({ page }) => {
    test.fail(KNOWN_BAD.has(mb), 'giới hạn này làm hỏng mã');
    await openTool(page, 'compress');
    await page.fill('#compress [data-opt=maxmb]', mb);
    const out = await download(page, () => page.click('#compress [data-action=go]'));
    await waitIdle(page);
    console.log('SIZE', mb, out.bytes.length);
    expect(codes(out.bytes, 'mb' + mb)).toEqual(ORIGINAL);
  });
}

for (const pos of ['center', 'top', 'bottom']) {
  test(`codes readable after watermark: ${pos}`, async ({ page }) => {
    await openTool(page, 'pagenum');
    await page.fill('#pagenum [data-opt=wmtext]', 'Document destiné exclusivement à la location — 05/12/2026');
    await page.selectOption('#pagenum [data-opt=wmpos]', pos);
    await page.selectOption('#pagenum [data-opt=wmop]', '35');
    await page.click('#pagenum [data-action=watermark]');
    await waitIdle(page);
    const out = await download(page, () => page.click('[data-act=save]'));
    expect(codes(out.bytes, 'wm-' + pos)).toEqual(ORIGINAL);
  });
}
