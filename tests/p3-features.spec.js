// Kiểm thử các tính năng P3: giữ mục lục & siêu dữ liệu, nén ảnh ICCBased/Indexed,
// ghi chú trong trình sửa trang, và chú thích trình xem trên trang ảnh / trang đã cắt lề.
import { test, expect } from '@playwright/test';
import { openApp, addFiles, download, openTool, pageText, dragOnPaper } from './helpers.js';
import { PDFDocument, PDFName, PDFNumber, PDFHexString, StandardFonts } from 'pdf-lib';

async function getOutlineTitlesAndPages(bytes) {
  const m = await import('pdfjs-dist/legacy/build/pdf.mjs'), pdfjs = m.getDocument ? m : m.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, verbosity: 0 }).promise;
  try {
    const out = await doc.getOutline();
    if (!out) return [];
    const res = [];
    for (const it of out) {
      const dest = typeof it.dest === 'string' ? await doc.getDestination(it.dest) : it.dest;
      const idx = dest?.[0] ? await doc.getPageIndex(dest[0]) : -1;
      res.push({ title: it.title, page: idx });
    }
    return res;
  } finally { await doc.destroy(); }
}

async function pageNoteTexts(bytes, pageIndex = 0) {
  const m = await import('pdfjs-dist/legacy/build/pdf.mjs'), pdfjs = m.getDocument ? m : m.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, verbosity: 0 }).promise;
  try {
    const pg = await doc.getPage(pageIndex + 1);
    return (await pg.getAnnotations()).filter(a => a.subtype === 'Text').map(a => a.contentsObj?.str || a.contents || '');
  } finally { await doc.destroy(); }
}

test.beforeEach(async ({ page }) => { await openApp(page); });

test('preserves bookmarks and metadata on edit, strips them on redaction', async ({ page }) => {
  await addFiles(page, 'stack-bookmarks.pdf');
  // Xoay trang 1 rồi lưu: vẫn giữ mục lục
  await page.locator('.pg').first().click();
  await page.click('[data-act=rotr]');
  const saved = await download(page, () => page.click('[data-act=save]'));
  expect(await getOutlineTitlesAndPages(saved.bytes)).toEqual([
    { title: 'Facture 001', page: 0 },
    { title: 'Facture 002', page: 3 },
    { title: 'Relance', page: 5 },
  ]);

  // Đặt ô che đen: không giữ mục lục (tránh rò tiêu đề nhạy cảm)
  await page.click('[data-act=edit]');
  await page.click('[data-m=redact]');
  await dragOnPaper(page, .1, .1, .4, .15);
  await page.click('[data-ok]');
  const redacted = await download(page, () => page.click('[data-act=save]'));
  expect(await getOutlineTitlesAndPages(redacted.bytes)).toEqual([]);
});

test('compresses ICCBased and Indexed Flate images while keeping text selectable', async ({ page }) => {
  // Tạo PDF chứa chữ thật + 1 ảnh Flate ICCBased (N=3) 600x600 + 1 ảnh Flate Indexed 600x600
  const doc = await PDFDocument.create();
  doc.setTitle('ICC & Indexed Test');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pg = doc.addPage([595, 842]);
  pg.drawText('Keep this text selectable', { x: 40, y: 780, size: 14, font });

  const W = 500, H = 500;
  // Ảnh 1: ICCBased N=3 RGB với gradient nhiễu nhẹ để Flate lớn hơn JPEG đáng kể
  const rgb = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3;
    rgb[i] = (x * 13 + y * 7) & 255;
    rgb[i + 1] = (x * 5 + y * 17) & 255;
    rgb[i + 2] = (x * 11 + y * 3) & 255;
  }
  const iccRef = doc.context.register(doc.context.flateStream(new Uint8Array(16), { N: PDFNumber.of(3) }));
  const img1Ref = doc.context.register(doc.context.flateStream(rgb, {
    Type: PDFName.of('XObject'), Subtype: PDFName.of('Image'),
    Width: PDFNumber.of(W), Height: PDFNumber.of(H), BitsPerComponent: PDFNumber.of(8),
    ColorSpace: doc.context.obj([PDFName.of('ICCBased'), iccRef]),
  }));
  // Ảnh 2: Indexed 256 màu trên DeviceRGB
  const lut = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) { lut[i * 3] = i; lut[i * 3 + 1] = (i * 3) & 255; lut[i * 3 + 2] = 255 - i; }
  const idxPx = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) idxPx[y * W + x] = (x * 7 + y * 11) & 255;
  const img2Ref = doc.context.register(doc.context.flateStream(idxPx, {
    Type: PDFName.of('XObject'), Subtype: PDFName.of('Image'),
    Width: PDFNumber.of(W), Height: PDFNumber.of(H), BitsPerComponent: PDFNumber.of(8),
    ColorSpace: doc.context.obj([PDFName.of('Indexed'), PDFName.of('DeviceRGB'), PDFNumber.of(255), PDFHexString.of(Buffer.from(lut).toString('hex'))]),
  }));
  const xobjs = doc.context.obj({ Im1: img1Ref, Im2: img2Ref });
  pg.node.Resources().set(PDFName.of('XObject'), xobjs);
  const origBytes = await doc.save();

  await page.locator('#fileIn').setInputFiles({ name: 'icc-indexed.pdf', mimeType: 'application/pdf', buffer: Buffer.from(origBytes) });
  await expect(page.locator('.pg')).toHaveCount(1);
  await openTool(page, 'compress');
  await page.selectOption('#compress [data-opt=level]', 'medium');
  const out = await download(page, () => page.click('#compress [data-action=go]'));
  expect(out.bytes.length).toBeLessThan(origBytes.length * .6);
  expect(await pageText(out.bytes, 0)).toContain('Keep this text selectable');
});

test('notes can be added and edited in page editor and exported as real PDF notes', async ({ page }) => {
  await addFiles(page, 'bail.pdf');
  await page.locator('.pg').first().click();
  await page.click('[data-act=edit]');
  await page.keyboard.press('n');
  const paper = page.locator('.sheet .paper').first();
  const b = await paper.boundingBox();
  await page.mouse.click(b.x + b.width * .3, b.y + b.height * .25);
  await expect(paper.locator('.ov.note')).toHaveCount(1);
  const ta = page.locator('.sheet [data-notetext]');
  await expect(ta).toBeVisible();
  await ta.fill('Kiểm tra chữ ký trang 1');
  await page.click('[data-ok]');

  // Mở lại trình sửa: ghi chú vẫn hiện và giữ đúng nội dung
  await page.click('[data-act=edit]');
  await expect(page.locator('.sheet .paper').first().locator('.ov.note')).toHaveCount(1);
  await page.locator('.sheet .paper').first().locator('.ov.note').click();
  await expect(page.locator('.sheet [data-notetext]')).toHaveValue('Kiểm tra chữ ký trang 1');
  await page.click('[data-ok]');

  const out = await download(page, () => page.click('[data-act=save]'));
  expect(await pageNoteTexts(out.bytes, 0)).toContain('Kiểm tra chữ ký trang 1');
});

test('viewer supports text and notes on image pages and cropped PDF pages', async ({ page }) => {
  // 1) Trang ảnh (scan.jpg)
  await addFiles(page, 'scan.jpg');
  await page.click('.mode-sw [data-mode=view]');
  const vp1 = page.locator('.viewer .pdfViewer .page[data-page-number="1"]');
  await expect(vp1).toBeVisible();
  await page.click('.viewer [data-tool=text]');
  const b1 = await vp1.boundingBox();
  await page.mouse.click(b1.x + b1.width * .35, b1.y + b1.height * .35);
  await expect(page.locator('.vw-tedit textarea')).toBeVisible();
  await page.locator('.vw-tedit textarea').fill('Chú thích trên ảnh');
  await page.keyboard.press('Control+Enter');
  await expect(vp1.locator('.vw-txt')).toHaveCount(1);

  await page.click('.viewer [data-tool=note]');
  await page.mouse.click(b1.x + b1.width * .5, b1.y + b1.height * .5);
  await expect(page.locator('.vw-pop textarea')).toBeVisible();
  await page.locator('.vw-pop textarea').fill('Ghi chú trên ảnh');
  await page.click('.vw-pop [data-ok]');
  await expect(vp1.locator('.vw-note')).toHaveCount(1);

  const out = await download(page, () => page.click('.viewer [data-dl]'));
  expect(await pageText(out.bytes, 0)).toContain('Chú thích trên ảnh');
  expect(await pageNoteTexts(out.bytes, 0)).toContain('Ghi chú trên ảnh');
});

test('viewer supports notes on cropped PDF pages', async ({ page }) => {
  await addFiles(page, 'bail.pdf');
  await page.locator('.pg').first().click();
  await page.click('[data-act=edit]');
  await page.keyboard.press('k'); // crop
  await dragOnPaper(page, .1, .1, .85, .85);
  await page.click('[data-ok]');
  await page.click('.mode-sw [data-mode=view]');
  const vp2 = page.locator('.viewer .pdfViewer .page[data-page-number="1"]');
  await expect(vp2).toBeVisible();
  await page.click('.viewer [data-tool=note]');
  const b2 = await vp2.boundingBox();
  await page.mouse.click(b2.x + b2.width * .4, b2.y + b2.height * .4);
  await expect(page.locator('.vw-pop textarea')).toBeVisible();
  await page.locator('.vw-pop textarea').fill('Ghi chú trang cắt lề');
  await page.click('.vw-pop [data-ok]');
  await expect(vp2.locator('.vw-note')).toHaveCount(1);

  const out2 = await download(page, () => page.click('.viewer [data-dl]'));
  expect(await pageNoteTexts(out2.bytes, 0)).toContain('Ghi chú trang cắt lề');
});
