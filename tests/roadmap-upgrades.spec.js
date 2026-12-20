// Kiểm thử các nâng cấp mới: sửa chữ theo đoạn nhiều dòng, tách theo mã QR,
// đặt mật khẩu PDF (AES-128) và bản 1 file HTML tích hợp sẵn OCR chạy trên file://.
import { test, expect } from '@playwright/test';
import { openApp, addFiles, clickOnPaper, download, pageText, waitIdle } from './helpers.js';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function unzipBytes(bytes) {
  const dir = mkdtempSync(join(tmpdir(), 'uz-')), zip = join(dir, 'out.zip');
  writeFileSync(zip, bytes);
  const names = execFileSync('unzip', ['-Z1', zip]).toString().trim().split('\n');
  execFileSync('unzip', ['-q', zip, '-d', dir]);
  return Object.fromEntries(names.map(n => [n, readFileSync(join(dir, n))]));
}

// Bộ tạo mã QR Version 1-L (21×21, tối đa 17 byte ASCII) thuần JS để tạo fixture test không cần thư viện ngoài.
function makeQrV1(text) {
  const bytes = [...new TextEncoder().encode(text)];
  if (bytes.length > 17) throw new Error('v1-L max 17 bytes');
  // 19 byte dữ liệu + 7 byte sửa lỗi Reed-Solomon (mức L)
  const bits = [];
  const push = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
  push(0b0100, 4); // chế độ byte
  push(bytes.length, 8);
  for (const b of bytes) push(b, 8);
  push(0, Math.min(4, 152 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0; for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j]; data.push(v);
  }
  for (let pad = 0; data.length < 19; pad++) data.push(pad % 2 ? 0x11 : 0xec);
  // GF(256) với đa thức 0x11d; đa thức sinh bậc 7: [1, 127, 122, 154, 164, 11, 68, 117]
  const exp = new Uint8Array(512), log = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) { exp[i] = x; log[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) exp[i] = exp[i - 255];
  const mul = (a, b) => (a && b) ? exp[log[a] + log[b]] : 0;
  const gen = [1, 127, 122, 154, 164, 11, 68, 117];
  const ec = new Uint8Array(7);
  for (const b of data) {
    const f = b ^ ec[0];
    for (let i = 0; i < 6; i++) ec[i] = ec[i + 1] ^ mul(gen[i + 1], f);
    ec[6] = mul(gen[7], f);
  }
  const cw = [...data, ...ec];
  const N = 21, m = Array.from({ length: N }, () => Array(N).fill(null));
  const finder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      const rr = r0 + r, cc = c0 + c; if (rr < 0 || cc < 0 || rr >= N || cc >= N) continue;
      const on = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
      m[rr][cc] = on ? 1 : 0;
    }
  };
  finder(0, 0); finder(0, 14); finder(14, 0);
  for (let i = 8; i < 13; i++) m[6][i] = m[i][6] = (i % 2 === 0) ? 1 : 0;
  m[13][8] = 1;
  // format info: EC level L (01), mask 0 (000) -> 15 bit đã XOR với 101010000010010 = 0x77c4
  const fmt = 0x77c4;
  const setFmt = (i, r, c) => { m[r][c] = (fmt >>> (14 - i)) & 1; };
  const f1 = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  const f2 = [[20, 8], [19, 8], [18, 8], [17, 8], [16, 8], [15, 8], [14, 8], [8, 13], [8, 14], [8, 15], [8, 16], [8, 17], [8, 18], [8, 19], [8, 20]];
  f1.forEach(([r, c], i) => setFmt(i, r, c));
  f2.forEach(([r, c], i) => setFmt(i, r, c));
  // đặt bit dữ liệu theo zíc-zắc + áp mặt nạ 0: (r + c) % 2 === 0
  let bi = 0;
  for (let col = N - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    const up = (((N - 1 - col) / 2) | 0) % 2 === 0;
    for (let step = 0; step < N; step++) {
      const r = up ? N - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (m[r][c] !== null) continue;
        const bit = bi < cw.length * 8 ? (cw[bi >> 3] >>> (7 - (bi & 7))) & 1 : 0;
        bi++;
        m[r][c] = ((r + c) % 2 === 0) ? (bit ^ 1) : bit;
      }
    }
  }
  return m;
}

async function drawQrPage(doc, qrText, bodyText, font) {
  const pg = doc.addPage([595, 842]);
  pg.drawText(bodyText, { x: 60, y: 760, size: 16, font, color: rgb(0, 0, 0) });
  if (qrText) {
    const mat = makeQrV1(qrText), cell = 6, ox = 420, oy = 640;
    pg.drawRectangle({ x: ox - 18, y: oy - 18, width: mat.length * cell + 36, height: mat.length * cell + 36, color: rgb(1, 1, 1) });
    for (let r = 0; r < mat.length; r++) for (let c = 0; c < mat.length; c++) {
      if (mat[r][c]) pg.drawRectangle({ x: ox + c * cell, y: oy + (mat.length - 1 - r) * cell, width: cell, height: cell, color: rgb(0, 0, 0) });
    }
  }
}

test('multi-line paragraph editing selects, wraps, and saves real PDF text', async ({ page }) => {
  // 1) Kiểm tra gộp đoạn 3 dòng trên article.pdf (font nhúng) và xoá hẳn chữ cũ
  await openApp(page);
  await addFiles(page, 'article.pdf');
  await page.locator('.pg').first().click();
  await page.click('[data-act=edit]');
  await page.keyboard.press('e');
  await expect(page.locator('.sheet .ed-pages')).toHaveAttribute('data-mode', 'edit');
  await page.waitForTimeout(400);

  await page.locator('[data-editpara]').check();
  await clickOnPaper(page, .25, .185);
  const ta = page.locator('.sheet .ed-inline.para');
  await expect(ta).toHaveCount(1);
  const initial = await ta.inputValue();
  expect(initial).toContain('présent document');
  expect(initial).toContain('Chaque pièce justificative');

  await ta.fill('Nouveau paragraphe modifié pour tester la suppression complète de l’ancien bloc.');
  await page.keyboard.press('Control+Enter');
  await expect(ta).toHaveCount(0);
  await expect(page.locator('.sheet .paper.active .ov:not(.hl-preview)')).toHaveCount(2);
  await page.click('[data-ok]');
  const out1 = await download(page, () => page.click('[data-act=save]'));
  const txt1 = await pageText(out1.bytes, 0);
  expect(txt1).not.toContain('Chaque pièce justificative');

  // 2) Kiểm tra tự xuống dòng + lưu thành CHỮ THẬT (vector) với đoạn nhiều dòng Helvetica
  const pdoc = await PDFDocument.create();
  const hfont = await pdoc.embedFont(StandardFonts.Helvetica);
  const pg = pdoc.addPage([595, 842]);
  pg.drawText('First line of a multi-line paragraph that spans across the page width.', { x: 60, y: 740, size: 12, font: hfont });
  pg.drawText('Second line of the exact same paragraph with identical font and spacing.', { x: 60, y: 722, size: 12, font: hfont });
  pg.drawText('Third closing line of the block.', { x: 60, y: 704, size: 12, font: hfont });
  const pdir = mkdtempSync(join(tmpdir(), 'para-'));
  const ppath = join(pdir, 'para.pdf');
  writeFileSync(ppath, await pdoc.save());

  await openApp(page);
  await page.locator('#fileIn').setInputFiles(ppath);
  await expect(page.locator('.pg')).toHaveCount(1);
  await page.locator('.pg').first().click();
  await page.click('[data-act=edit]');
  await page.keyboard.press('e');
  await expect(page.locator('.sheet .ed-pages')).toHaveAttribute('data-mode', 'edit');
  await page.waitForTimeout(300);

  await page.locator('[data-editpara]').check();
  await clickOnPaper(page, .25, .125);
  await expect(ta).toHaveCount(1);
  const pInit = await ta.inputValue();
  expect(pInit).toContain('First line');
  expect(pInit).toContain('Second line');
  expect(pInit).toContain('Third closing line');

  await ta.fill('Updated paragraph text that automatically wraps across multiple lines inside the PDF column.');
  await page.keyboard.press('Control+Enter');
  await expect(ta).toHaveCount(0);
  await page.click('[data-ok]');
  const out2 = await download(page, () => page.click('[data-act=save]'));
  const txt2 = await pageText(out2.bytes, 0);
  expect(txt2).toContain('Updated paragraph text');
  expect(txt2).toContain('automatically wraps');
  expect(txt2).not.toContain('Second line');
});

test('split by QR code separates documents (keep and drop modes) with prefix filter', async ({ page }) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  await drawQrPage(doc, 'SEP:Facture_001', 'Invoice 1 cover', font);
  await drawQrPage(doc, null, 'Invoice 1 page 2', font);
  await drawQrPage(doc, 'PAY:ignored', 'Page with non-matching QR', font);
  await drawQrPage(doc, 'SEP:Facture_002', 'Invoice 2 cover', font);
  await drawQrPage(doc, null, 'Invoice 2 page 2', font);
  const dir = mkdtempSync(join(tmpdir(), 'qr-split-'));
  const pdfPath = join(dir, 'qr-stack.pdf');
  writeFileSync(pdfPath, await doc.save());

  await openApp(page);
  await page.locator('#fileIn').setInputFiles(pdfPath);
  await expect(page.locator('.pg')).toHaveCount(5);

  await page.click('[data-tile=split]');
  const split = page.locator('details[data-tool=split]');
  await split.locator('[data-opt=mode]').selectOption('qr');
  await split.locator('[data-opt=qrPrefix]').fill('SEP:');
  await split.locator('[data-opt=qrDrop]').selectOption('keep');

  const keepZip = await download(page, () => split.locator('[data-action=go]').click());
  const keepFiles = unzipBytes(keepZip.bytes);
  expect(Object.keys(keepFiles).sort()).toEqual(['Facture_001.pdf', 'Facture_002.pdf']);
  const f1 = await PDFDocument.load(keepFiles['Facture_001.pdf']);
  const f2 = await PDFDocument.load(keepFiles['Facture_002.pdf']);
  expect(f1.getPageCount()).toBe(3); // trang 1 + trang 2 + trang 3 (mã PAY: bị bỏ qua vì không khớp SEP:)
  expect(f2.getPageCount()).toBe(2); // trang 4 + trang 5

  // Chế độ bỏ tờ ngăn cách có mã QR
  await split.locator('[data-opt=qrDrop]').selectOption('drop');
  const dropZip = await download(page, () => split.locator('[data-action=go]').click());
  const dropFiles = unzipBytes(dropZip.bytes);
  expect(Object.keys(dropFiles).sort()).toEqual(['Facture_001.pdf', 'Facture_002.pdf']);
  expect((await PDFDocument.load(dropFiles['Facture_001.pdf'])).getPageCount()).toBe(2);
  expect((await PDFDocument.load(dropFiles['Facture_002.pdf'])).getPageCount()).toBe(1);
});

test('protect PDF encrypts with AES-128, enforces permissions, and unlocks on re-import', async ({ page }) => {
  await openApp(page);
  await addFiles(page, 'bail.pdf');
  await page.click('[data-tile=protect]');
  const panel = page.locator('details[data-tool=protect]');

  // Kiểm tra báo lỗi khi 2 mật khẩu không khớp
  await panel.locator('[data-pw]').fill('Secret2026!');
  await panel.locator('[data-pw2]').fill('Different');
  await panel.locator('[data-action=go]').click();
  await expect(page.locator('#toast')).toContainText(/match|correspondent|khớp/i);

  // Xuất file có mật khẩu (cho in, không cho sao chép)
  await panel.locator('[data-pw2]').fill('Secret2026!');
  await panel.locator('[data-copy]').uncheck();
  const out = await download(page, () => panel.locator('[data-action=go]').click());
  expect(out.name).toMatch(/protected\.pdf$/);

  // Mật khẩu bị xoá khỏi ô nhập và không lưu vào localStorage
  await expect(panel.locator('[data-pw]')).toHaveValue('');
  const stored = await page.evaluate(() => JSON.stringify(localStorage));
  expect(stored).not.toContain('Secret2026!');

  // Kiểm tra bằng pdf.js bản Node: từ chối khi thiếu/sai mật khẩu, mở đúng khi đúng mật khẩu
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  await expect(pdfjs.getDocument({ data: new Uint8Array(out.bytes), verbosity: 0 }).promise).rejects.toThrow(/No password/i);
  await expect(pdfjs.getDocument({ data: new Uint8Array(out.bytes), password: 'wrong', verbosity: 0 }).promise).rejects.toThrow(/Incorrect/i);
  const unlocked = await pdfjs.getDocument({ data: new Uint8Array(out.bytes), password: 'Secret2026!', verbosity: 0 }).promise;
  expect(unlocked.numPages).toBe(2);
  const perms = await unlocked.getPermissions();
  expect(perms).toContain(4);        // Print allowed
  expect(perms).not.toContain(16);   // Copy disallowed
  const txt = (await (await unlocked.getPage(1)).getTextContent()).items.map(i => i.str).join(' ');
  expect(txt).toContain('CONTRAT DE LOCATION');

  // Nạp ngược lại file vừa mã hoá vào chính app -> hiện hộp thoại mở khoá -> mở thành công
  const dir = mkdtempSync(join(tmpdir(), 'prot-'));
  const encPath = join(dir, 'locked-export.pdf');
  writeFileSync(encPath, out.bytes);
  await page.locator('#fileIn').setInputFiles(encPath);
  const modal = page.locator('.sheet');
  await expect(modal.locator('[data-pw]')).toBeVisible();
  await modal.locator('[data-pw]').fill('Secret2026!');
  await modal.locator('button[type=submit]').click();
  await expect(page.locator('.pg')).toHaveCount(4); // 2 trang ban đầu + 2 trang mới mở khoá
});

test('single-file HTML with embedded OCR works offline on file:// protocol', async ({ page }) => {
  test.setTimeout(60_000);
  const ocrHtml = resolve('dist-ocr/index.html');
  test.skip(!existsSync(ocrHtml), 'Run npm run build:ocr first');

  const netReqs = [];
  page.on('request', req => {
    const u = req.url();
    if (/^https?:\/\//i.test(u)) netReqs.push(u);
  });

  await page.addInitScript(() => {
    localStorage.setItem('pdf-blv.settings', JSON.stringify({ openIn: 'desk', 'guide.auto': false, lang: 'en' }));
  });
  await page.goto(pathToFileURL(ocrHtml).href);
  await expect(page.locator('.hint.version')).toContainText('OCR');

  // Tạo 1 trang ảnh rõ chữ "FACTURE 2026" rồi chạy OCR hoàn toàn offline trên file://
  const pngBytes = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 900; c.height = 300;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#000'; g.font = 'bold 96px Arial, Helvetica, sans-serif';
    g.fillText('FACTURE 2026', 80, 180);
    const b64 = c.toDataURL('image/png').split(',')[1];
    return Array.from(atob(b64), ch => ch.charCodeAt(0));
  });
  const dir = mkdtempSync(join(tmpdir(), 'ocr-file-'));
  const imgPath = join(dir, 'scan-ocr.png');
  writeFileSync(imgPath, Buffer.from(pngBytes));

  await page.locator('#fileIn').setInputFiles(imgPath);
  await expect(page.locator('.pg')).toHaveCount(1);

  await page.click('[data-tile=find]');
  const find = page.locator('details[data-tool=find]');
  await find.locator('[data-langs] input[value=eng]').check();
  await find.locator('[data-langs] input[value=vie]').uncheck();
  await find.locator('[data-langs] input[value=fra]').uncheck();
  await find.locator('[data-ocr]').click();
  await waitIdle(page);

  // Chờ OCR xong và kiểm tra tìm kiếm được chữ vừa nhận dạng
  await find.locator('[data-q]').fill('FACTURE');
  await expect(find.locator('[data-res]')).toContainText('FACTURE', { timeout: 30_000 });

  // Xuất PDF -> có lớp chữ ẩn tìm kiếm được nhờ fontkit + NotoSans nhúng sẵn
  const out = await download(page, () => page.click('[data-act=save]'));
  const txt = await pageText(out.bytes, 0);
  expect(txt.toUpperCase()).toContain('FACTURE');
  expect(netReqs).toEqual([]); // 0 request ra mạng!
});
