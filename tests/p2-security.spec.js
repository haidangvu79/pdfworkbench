// Kiểm thử Giai đoạn 3 (P2): mở PDF có mật khẩu người dùng, cảnh báo quyền riêng tư Lịch sử khi che đen,
// gia cố che đường cong vector (outlined text / chữ ký vector) và tuỳ chọn ảnh hoá cưỡng bức.
import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { openApp, addFiles, download, openTool, pageCount, imagesOnPage, dragOnPaper } from './helpers.js';
import { PDFDocument, StandardFonts } from 'pdf-lib';

/** Tạo 1 PDF 1 trang chuẩn RC4-128 (V=2, R=3, ISO 32000-1 §7.6.3) với mật khẩu người dùng `userPw`. */
function makeEncryptedPdf(userPw, text = 'Secret Statement 2026') {
  const PAD = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex');
  const padPw = s => Buffer.concat([Buffer.from(s, 'latin1'), PAD]).subarray(0, 32);
  const md5 = (...bufs) => { const h = createHash('md5'); bufs.forEach(b => h.update(b)); return h.digest(); };
  const rc4 = (key, data) => {
    const S = Uint8Array.from({ length: 256 }, (_, i) => i);
    for (let i = 0, j = 0; i < 256; i++) { j = (j + S[i] + key[i % key.length]) & 255; [S[i], S[j]] = [S[j], S[i]]; }
    const out = Buffer.alloc(data.length);
    for (let i = 0, j = 0, k = 0; k < data.length; k++) {
      i = (i + 1) & 255; j = (j + S[i]) & 255; [S[i], S[j]] = [S[j], S[i]];
      out[k] = data[k] ^ S[(S[i] + S[j]) & 255];
    }
    return out;
  };
  const id = Buffer.from('0123456789abcdef0123456789abcdef', 'hex');
  const P = -4; // cho phép xem/in cơ bản
  const pBuf = Buffer.alloc(4); pBuf.writeInt32LE(P, 0);
  // 1) Owner key /O (Algorithm 3)
  let ok = md5(padPw(userPw));
  for (let i = 0; i < 50; i++) ok = md5(ok);
  let O = padPw(userPw);
  for (let i = 0; i < 20; i++) O = rc4(Buffer.from(ok.map(b => b ^ i)), O);
  // 2) File encryption key (Algorithm 2, 16 bytes)
  let fk = md5(padPw(userPw), O, pBuf, id);
  for (let i = 0; i < 50; i++) fk = md5(fk.subarray(0, 16));
  const fileKey = fk.subarray(0, 16);
  // 3) User key /U (Algorithm 5)
  let U = md5(PAD, id);
  for (let i = 0; i < 20; i++) U = rc4(Buffer.from(fileKey.map(b => b ^ i)), U);
  U = Buffer.concat([U, Buffer.alloc(16)]);
  const objKey = num => md5(fileKey, Buffer.from([num & 255, (num >> 8) & 255, (num >> 16) & 255, 0, 0])).subarray(0, 16);

  const content = Buffer.from(`BT /F1 18 Tf 50 750 Td (${text}) Tj ET`);
  const encStream = rc4(objKey(4), content);

  const objs = [
    Buffer.from('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'),
    Buffer.from('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'),
    Buffer.from('3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>\nendobj\n'),
    Buffer.concat([Buffer.from(`4 0 obj\n<< /Length ${encStream.length} >>\nstream\n`), encStream, Buffer.from('\nendstream\nendobj\n')]),
    Buffer.from('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n'),
    Buffer.from(`6 0 obj\n<< /Filter /Standard /V 2 /R 3 /Length 128 /P ${P} /O <${O.toString('hex')}> /U <${U.toString('hex')}> >>\nendobj\n`),
  ];
  const header = Buffer.from('%PDF-1.4\n%\xff\xff\xff\xff\n');
  const offs = [];
  let pos = header.length;
  for (const o of objs) { offs.push(pos); pos += o.length; }
  const xref = [`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`];
  for (const off of offs) xref.push(String(off).padStart(10, '0') + ' 00000 n \n');
  const trailer = `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Encrypt 6 0 R /ID [<${id.toString('hex')}> <${id.toString('hex')}>] >>\nstartxref\n${pos}\n%%EOF\n`;
  return Buffer.concat([header, ...objs, Buffer.from(xref.join('') + trailer)]);
}

test.beforeEach(async ({ page }) => { await openApp(page); });
const report = page => page.evaluate(() => window.__pdfwRedaction());

test('unlocks user-password-protected PDF (handles wrong password, views, and exports)', async ({ page }) => {
  const locked = makeEncryptedPdf('secret42', 'Confidential 2026');
  await page.locator('#fileIn').setInputFiles({ name: 'locked.pdf', mimeType: 'application/pdf', buffer: locked });

  // Hiện hộp thoại mật khẩu; thử sai trước
  await expect(page.locator('.pw-form [data-pw]')).toBeVisible();
  await page.fill('.pw-form [data-pw]', 'wrongpw');
  await page.click('.pw-form button[type=submit]');
  await expect(page.locator('.pw-form [data-wrong]')).toBeVisible();

  // Nhập đúng mật khẩu -> mở thành công
  await page.fill('.pw-form [data-pw]', 'secret42');
  await page.click('.pw-form button[type=submit]');
  await expect(page.locator('.pg')).toHaveCount(1);

  // Mở trong trình xem không bị lỗi mật khẩu và xuất được PDF 1 trang
  await page.click('.mode-sw [data-mode=view]');
  await expect(page.locator('.viewer .pdfViewer .page[data-page-number="1"]')).toBeVisible();
  const out = await download(page, () => page.click('.viewer [data-dl]'));
  expect(await pageCount(out.bytes)).toBe(1);
});

test('shows session-history privacy notice when redacting and switches to Private session in one click', async ({ page }) => {
  await addFiles(page, 'sensitive.pdf');
  await openTool(page, 'redact');
  await expect(page.locator('#redact [data-priv]')).toBeHidden();
  await page.click('#redact [data-action=scan]');
  await expect(page.locator('#redact [data-apply]')).toBeVisible();
  await page.click('#redact [data-action=apply]');

  // Xuất hiện cảnh báo bản gốc đang tự lưu trong Lịch sử
  await expect(page.locator('#redact [data-priv]')).toBeVisible();
  await page.click('#redact [data-makepriv]');
  await expect(page.locator('#redact [data-priv]')).toBeHidden();

  // Tải lại trang: không có "Phiên gần đây" lưu bản gốc chưa che
  await page.reload();
  await expect(page.locator('#recent .recent')).toHaveCount(0);
});

test('vector redaction falls back to raster for partially overlapping curved paths and supports force-raster option', async ({ page }) => {
  // 1) Tạo PDF có 1 nét cong nhỏ (Bezier `c`, < 40 đoạn) — giống nét chữ outlined hoặc chữ ký vector — cắt ngang ô che
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pg = doc.addPage([595, 842]);
  pg.drawText('Keep this safe text', { x: 50, y: 780, size: 14, font });
  // Chèn nét cong Bezier tại y ~ 400 (giữa trang), rộng 80pt, cao 40pt
  const curveStream = doc.context.flateStream('q 0 0 0 rg 100 400 m 120 440 160 440 180 400 c 160 390 120 390 100 400 c f Q');
  pg.node.addContentStream(doc.context.register(curveStream));
  const bytes = await doc.save();

  await page.locator('#fileIn').setInputFiles({ name: 'curved.pdf', mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
  await page.locator('.pg').first().click();
  await page.click('[data-act=edit]');
  await page.click('[data-m=redact]');
  // Kéo ô che chỉ phủ nửa trái nét cong (x: 0.14..0.24, y: 0.48..0.55)
  await dragOnPaper(page, .14, .48, .24, .55);
  await page.click('[data-ok]');
  const out = await download(page, () => page.click('[data-act=save]'));
  expect(await report(page)).toMatchObject({ vector: 0, raster: 1, reasons: ['vector'] });
  expect(await imagesOnPage(out.bytes, 0)).toBe(1);
});

test('force-raster option rasterises redacted pages even for plain text PDFs', async ({ page }) => {
  await addFiles(page, 'chrome-letter.pdf');
  await openTool(page, 'redact');
  await page.check('#redact [data-forceraster]');
  await page.locator('.pg').first().click();
  await page.click('[data-act=edit]');
  await page.click('[data-m=redact]');
  await dragOnPaper(page, .155, .066, .322, .086);
  await page.click('[data-ok]');
  const forced = await download(page, () => page.click('[data-act=save]'));
  expect(await report(page)).toMatchObject({ vector: 0, raster: 1, reasons: ['forced'] });
  expect(await imagesOnPage(forced.bytes, 0)).toBe(1);
});
