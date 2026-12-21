// PDF -> Word. Kiểm tra bằng python-docx (+ LibreOffice nếu có) — thiếu thì bỏ qua test.
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openApp, addFiles, download, openTool, waitIdle } from './helpers.js';

const CHECK = fileURLToPath(new URL('./tools/check-docx.py', import.meta.url));
let ok = true;
try { execFileSync('python3', ['-c', 'import docx']); } catch { ok = false; }
const dir = mkdtempSync(join(tmpdir(), 'docx-'));
const inspect = (bytes, name) => { const f = join(dir, name); writeFileSync(f, bytes); return JSON.parse(execFileSync('python3', [CHECK, f], { timeout: 180_000 }).toString()); };

test.skip(!ok, 'cần python3 + python-docx');
test.beforeEach(async ({ page }) => {
  await openApp(page);
  if (process.env.DUMP) { await page.evaluate(() => { globalThis.__P2W_DEBUG = 1; }); page.on('console', m => m.text().startsWith('P2W') && console.log(m.text())); }
});

async function convert(page, mode = 'text') {
  await openTool(page, 'pdf2word');
  await page.selectOption('#pdf2word [data-opt=mode]', mode);
  const out = await download(page, () => page.click('#pdf2word [data-action=go]'));
  await waitIdle(page);
  return out;
}

test('pdf → word: paragraphs, headings, columns, picture, page sizes', async ({ page }) => {
  test.setTimeout(240_000);
  await addFiles(page, 'article.pdf');
  const out = await convert(page);
  expect(out.name).toMatch(/\.docx$/);
  const r = inspect(out.bytes, 'article.docx');
  const texts = r.paras.map(p => p.text);
  if (process.env.DUMP) console.log(JSON.stringify(r.paras, null, 1));
  // tiêu đề: 1 đoạn, căn giữa, đậm, cỡ lớn (dù xuống 2 dòng trong PDF)
  const title = r.paras.find(p => p.text.includes('Guide des démarches'));
  expect(title.text).toContain('Hướng dẫn thủ tục');
  expect(title.align).toContain('CENTER');
  expect(title.bold).toBe(true);
  expect(title.size).toBeGreaterThan(16);
  // đoạn văn nhiều dòng được nối lại thành 1 đoạn
  const fr = texts.find(t => t.startsWith('Le présent document'));
  expect(fr).toContain('retarde l’instruction de plusieurs semaines. Le présent document');
  expect(texts.some(t => t.startsWith('Tài liệu này') && t.includes('làm chậm việc xử lý nhiều tuần. Tài liệu'))).toBe(true);
  // danh sách: mỗi mục 1 đoạn
  expect(texts.filter(t => /^•\s*(Pièce|Justificatif|Trois)/.test(t))).toHaveLength(3);
  // 2 cột: hết cột trái rồi mới tới cột phải
  const iL = texts.findIndex(t => t.startsWith('Colonne gauche')), iL2 = texts.findIndex(t => t.startsWith('Suite gauche'));
  const iR = texts.findIndex(t => t.startsWith('Colonne droite'));
  expect(iL).toBeGreaterThan(-1); expect(iL2).toBeGreaterThan(iL); expect(iR).toBeGreaterThan(iL2);
  expect(texts[iL]).toContain('retarde l’instruction'); // không bị trộn với cột phải
  expect(texts[iL]).not.toContain('Tài liệu');
  // ảnh + khổ giấy từng trang (trang 3 khổ ngang)
  expect(r.images).toBe(1);
  expect(r.sections).toEqual([[595, 842], [595, 842], [842, 595]]);
  expect(texts.some(t => t.includes('Tableau récapitulatif'))).toBe(true);
  expect(texts.some(t => /Identité\s+PDF\s+2 Mo/.test(t.replace(/\t/g, ' ')))).toBe(true);
  // mở được bằng LibreOffice, ra đúng số trang
  if (r.lo_pages != null) { expect(r.lo_pages).toBe(3); expect(r.lo_text).toContain('Pièces à fournir'); }
});

test('pdf → word: exact-look mode and scanned page become pictures', async ({ page }) => {
  test.setTimeout(240_000);
  await addFiles(page, 'scan-small.pdf');
  const out = await convert(page);
  await expect(page.locator('#toast')).toContainText('picture');
  const r = inspect(out.bytes, 'scan.docx');
  expect(r.images).toBeGreaterThanOrEqual(1);
  const out2 = await convert(page, 'image');
  const r2 = inspect(out2.bytes, 'img.docx');
  expect(r2.paras).toHaveLength(0);
  expect(r2.images).toBe(r2.sections.length);
  if (r2.lo_pages != null) expect(r2.lo_pages).toBe(r2.sections.length); // ảnh vừa khít trang, không tràn sang trang trống
});

test('pdf → word: filled form values are included', async ({ page }) => {
  await addFiles(page, 'form.pdf');
  const sheet = page.locator('.sheet');
  await sheet.locator('.annotationLayer input[type=text]').first().fill('Éloïse Martin');
  await sheet.locator('[data-done]').click();
  await expect(sheet).toHaveCount(0);
  const out = await convert(page);
  const r = inspect(out.bytes, 'form.docx');
  expect(r.paras.map(p => p.text).join('\n')).toContain('Éloïse Martin');
});
