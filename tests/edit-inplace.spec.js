// Sửa chữ tại chỗ: đổi vài ký tự trong dòng -> thay thẳng trong file, đúng font / cỡ gốc, vẫn là chữ thật.
import { test, expect } from '@playwright/test';
import { openApp, addFiles, clickOnPaper, download } from './helpers.js';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fx } from './helpers.js';

let ok = true; try { execFileSync('pdftotext', ['-v'], { stdio: 'ignore' }); } catch { ok = false; }
test.skip(!ok, 'cần poppler-utils');
const d = mkdtempSync(join(tmpdir(), 'inpl-'));
const txt = f => execFileSync('pdftotext', ['-f', '1', '-l', '1', f, '-']).toString().replace(/\s+/g, ' ');
const fonts = f => execFileSync('pdffonts', ['-f', '1', '-l', '1', f]).toString().split('\n').slice(2).filter(Boolean).map(l => l.split(/\s+/)[0]);

async function editLine(page, file, x, y, from, to) {
  await openApp(page); await addFiles(page, file);
  await page.locator('.pg').first().click();
  await page.click('[data-act=edit]');
  await page.keyboard.press('e');
  await page.waitForTimeout(400);
  await clickOnPaper(page, x, y);
  const ta = page.locator('.sheet .ed-inline');
  const v = await ta.inputValue();
  expect(v).toContain(from);
  await ta.fill(v.replace(from, to)); await page.keyboard.press('Enter');
  await page.click('[data-ok]');
  const out = await download(page, () => page.click('[data-act=save]'));
  const f = join(d, Math.random().toString(36).slice(2) + '.pdf'); writeFileSync(f, out.bytes);
  return { f, bytes: out.bytes, report: await page.evaluate(() => window.__pdfwRedaction()) };
}

test('Chrome PDF: 12/04/1985 -> 15/07/1985 is changed in place, same embedded font, still text', async ({ page }) => {
  const { f, report } = await editLine(page, 'chrome-letter.pdf', .5, .075, '12/04/1985', '15/07/1985');
  expect(report.inplace).toBe(1);
  const t = txt(f);
  expect(t).toContain('Je soussigné Jean-Pierre Nguyễn, né le 15/07/1985, demeurant 8 rue des Lilas');
  expect(t).not.toContain('12/04');
  expect(fonts(f).sort()).toEqual(fonts(fx('chrome-letter.pdf')).sort());   // không thêm font nào
  const imgs = file => execFileSync('pdfimages', ['-list', '-f', '1', '-l', '1', file]).toString().trim().split('\n').length;
  expect(imgs(f)).toBe(imgs(fx('chrome-letter.pdf')));                     // không thêm ảnh nào
  // vị trí các chữ khác trên dòng không đổi
  const pos = (file, w) => execFileSync('pdftotext', ['-bbox', '-f', '1', '-l', '1', file, '-']).toString().match(new RegExp(`xMin="([\\d.]+)" yMin="([\\d.]+)"[^>]*>${w}<`)).slice(1).map(Number);
  for (const w of ['soussigné', 'demeurant', 'Antony,']) {
    const [a, b] = [pos(fx('chrome-letter.pdf'), w), pos(f, w)];
    expect(Math.abs(a[0] - b[0])).toBeLessThan(.05); expect(Math.abs(a[1] - b[1])).toBeLessThan(.05);
  }
});

test('a character the embedded font does not have: falls back to cover + new text, old text removed', async ({ page }) => {
  const { f, report } = await editLine(page, 'chrome-letter.pdf', .5, .075, '12/04/1985', '12/04/198Q');
  expect(report.inplace).toBe(0);
  const t = txt(f);
  expect(t).not.toContain('12/04/1985');
  expect(t).toContain('Trần Thị Mai');
});

test('standard (non-embedded) font: any letter of its encoding can be used', async ({ page }) => {
  const { f, report } = await editLine(page, 'bail.pdf', .19, .079, 'LOCATION', 'BAIL MEUBLÉ');
  expect(report.inplace).toBe(1);
  expect(txt(f)).toContain('CONTRAT DE BAIL MEUBLÉ');
  expect(fonts(f).filter(x => /Arimo|Helvetica-Bold/.test(x)).length).toBe(fonts(fx('bail.pdf')).filter(x => /Arimo|Helvetica-Bold/.test(x)).length);
});
