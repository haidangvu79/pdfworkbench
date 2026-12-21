// Tô sáng + ghi chú ngay trong trình xem.
import { test, expect } from '@playwright/test';
import { PDFDocument, PDFName, PDFArray, PDFDict } from 'pdf-lib';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openApp, addFiles, download, pageText } from './helpers.js';

const d = mkdtempSync(join(tmpdir(), 'vwa-'));
let hasPoppler = true;
try { execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' }); execFileSync('python3', ['-c', 'from PIL import Image']); } catch { hasPoppler = false; }
const ovs = page => page.evaluate(() => window.__pdfwStore().pages.map(p => p.ov || []));
async function span(page, text) {
  const s = page.locator('.viewer .textLayer span', { hasText: text }).first();
  await expect(s).toBeVisible();
  return s.boundingBox();
}
async function dragSelect(page, b) {
  await page.mouse.move(b.x + 1, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 });
  await page.mouse.move(b.x + b.width - 1, b.y + b.height / 2, { steps: 4 });
  await page.mouse.up();
}
/** màu trung bình (r,g,b) của PDF đã lưu tại toạ độ (phần của trang) */
/** tỉ lệ điểm ảnh màu vàng trong khung (phần của trang) của PDF đã lưu */
function yellowShare(file, x0, y0, x1, y1) {
  execFileSync('pdftoppm', ['-r', '60', '-png', '-f', '1', '-l', '1', '-singlefile', file, join(d, 'px')]);
  return +execFileSync('python3', ['-c', `
from PIL import Image; im=Image.open('${join(d, 'px.png')}').convert('RGB'); w,h=im.size
px=[im.getpixel((x,y)) for x in range(int(${x0}*w),int(${x1}*w)) for y in range(int(${y0}*h),int(${y1}*h))]
print(sum(1 for r,g,b in px if r>150 and b<r-60)/max(1,len(px)))`]).toString();
}

test.beforeEach(async ({ page }) => {
  await openApp(page, { viewer: true });
});

test('select text -> quick button highlights it (no rebuild); click it to recolour / delete; Ctrl+Z', async ({ page }) => {
  await addFiles(page, 'bail.pdf');
  await expect(page.locator('.viewer')).toBeVisible();
  const b = await span(page, 'Article 7');
  await dragSelect(page, b);
  await expect(page.locator('.vw-chip')).toBeVisible();
  await page.click('.vw-chip [data-c=hl]');
  await expect(page.locator('.viewer .vw-hl')).toHaveCount(1);
  await expect(page.locator('#busy.on')).toHaveCount(0);           // không dựng lại PDF
  const hl = await page.locator('.viewer .vw-hl').first().boundingBox();
  expect(Math.abs(hl.y + hl.height / 2 - (b.y + b.height / 2))).toBeLessThan(4);   // đúng dòng chữ
  // bấm vào chỗ đã tô -> đổi màu
  await page.mouse.click(hl.x + hl.width / 2, hl.y + hl.height / 2);
  await expect(page.locator('.vw-chip .sw')).toHaveCount(4);
  await page.click('.vw-chip [data-c="#7be07b"]');
  await expect(page.locator('.viewer .vw-hl').first()).toHaveCSS('background-color', 'rgb(123, 224, 123)');
  // xoá rồi hoàn tác
  await page.mouse.click(hl.x + hl.width / 2, hl.y + hl.height / 2);
  await page.click('.vw-chip [data-c=del]');
  await expect(page.locator('.viewer .vw-hl')).toHaveCount(0);
  await page.locator('.viewer .vw-container').focus();
  await page.keyboard.press('Control+z');
  await expect(page.locator('.viewer .vw-hl')).toHaveCount(1);
});

test('highlighter tool + note; saved PDF has the highlight printed and a real PDF note', async ({ page }) => {
  await addFiles(page, 'bail.pdf');
  await expect(page.locator('.viewer')).toBeVisible();
  await page.locator('.viewer .vw-container').focus();
  await page.keyboard.press('h');
  await expect(page.locator('.viewer [data-tool=highlight]')).toHaveAttribute('aria-pressed', 'true');
  const b = await span(page, 'Article 3');
  await dragSelect(page, b);                                        // bút tô: bôi là tô luôn
  await expect(page.locator('.viewer .vw-hl')).toHaveCount(1);
  // ghi chú
  await page.keyboard.press('n');
  const pb = await page.locator('.viewer .page').first().boundingBox();
  await page.mouse.click(pb.x + pb.width * .8, pb.y + pb.height * .3);
  await page.locator('.vw-pop textarea').fill('Vérifier la date — kiểm tra lại');
  await page.click('.vw-pop [data-ok]');
  await expect(page.locator('.viewer .vw-note')).toHaveCount(1);
  if (process.env.SHOT) { await page.locator('.viewer .vw-note').click(); await page.screenshot({ path: process.env.SHOT }); await page.click('.vw-pop [data-ok]'); }
  // kéo ghi chú sang chỗ khác
  const nb = await page.locator('.viewer .vw-note').boundingBox();
  await page.mouse.move(nb.x + 10, nb.y + 10); await page.mouse.down();
  await page.mouse.move(nb.x + 60, nb.y + 80, { steps: 6 }); await page.mouse.up();
  const ov = (await ovs(page))[0];
  const note = ov.find(o => o.type === 'note');
  expect(note.text).toBe('Vérifier la date — kiểm tra lại');
  expect(note.cx).toBeGreaterThan(.8); expect(note.cy).toBeGreaterThan(.3);
  // lưu (Ctrl+S trong trình xem)
  const out = await download(page, () => page.keyboard.press('Control+s'));
  const f = join(d, 'o.pdf'); writeFileSync(f, out.bytes);
  const doc = await PDFDocument.load(out.bytes);
  const annots = doc.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray);
  const texts = annots.asArray().map(r => doc.context.lookup(r, PDFDict)).filter(a => a.lookup(PDFName.of('Subtype')).decodeText() === 'Text');
  expect(texts).toHaveLength(1);
  expect(texts[0].lookup(PDFName.of('Contents')).decodeText()).toBe('Vérifier la date — kiểm tra lại');
  // chỗ tô được in vào trang (màu vàng ở dòng Article 3), chữ vẫn là chữ
  if (hasPoppler || process.env.CI) {
    const ph = page.locator('.viewer .page').first(), pp = await ph.boundingBox();
    const share = yellowShare(f, (b.x - pp.x) / pp.width, (b.y - pp.y) / pp.height, (b.x + b.width - pp.x) / pp.width, (b.y + b.height - pp.y) / pp.height);
    expect(share).toBeGreaterThan(.3);                              // phần lớn khung dòng chữ có màu vàng
  }
  expect(await pageText(out.bytes, 0)).toContain('Article 3');
});

test('notes survive the page editor', async ({ page }) => {
  await addFiles(page, 'bail.pdf');
  await page.locator('.viewer .vw-container').focus();
  await page.keyboard.press('n');
  const pb = await page.locator('.viewer .page').first().boundingBox();
  await page.mouse.click(pb.x + pb.width * .5, pb.y + pb.height * .5);
  await page.locator('.vw-pop textarea').fill('note A');
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('.viewer .vw-note')).toHaveCount(1);
  await page.click('.viewer [data-mode=edit]');
  await expect(page.locator('.viewer')).toHaveCount(0);
  await expect(page.locator('.pg').first()).toHaveClass(/sel/);       // về bàn trang: trang đang xem được chọn sẵn
  await page.click('[data-act=edit]');
  await page.click('[data-ok]');
  expect((await ovs(page))[0].filter(o => o.type === 'note')).toHaveLength(1);
});

test('text tool: type on the page (Vietnamese too), edit, move; saved as real text', async ({ page }) => {
  await addFiles(page, 'bail.pdf');
  await page.locator('.viewer .vw-container').focus();
  await page.keyboard.press('t');
  await expect(page.locator('.viewer [data-tool=text]')).toHaveAttribute('aria-pressed', 'true');
  const pb = await page.locator('.viewer .page').first().boundingBox();
  await page.mouse.click(pb.x + pb.width * .55, pb.y + pb.height * .08);
  await page.locator('.vw-tedit textarea').fill('Lu et approuvé — Nguyễn Văn Ánh');
  await page.click('.vw-tbar [data-color="#1c3f94"]');
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('.viewer .vw-txt')).toHaveCount(1);
  const tb = await page.locator('.viewer .vw-txt').boundingBox();
  expect(Math.abs(tb.x - (pb.x + pb.width * .55))).toBeLessThan(pb.width * .03);   // bắt đầu đúng chỗ bấm
  // bấm vào chữ -> sửa
  await page.mouse.click(tb.x + tb.width / 2, tb.y + tb.height / 2);
  await expect(page.locator('.vw-tedit textarea')).toHaveValue('Lu et approuvé — Nguyễn Văn Ánh');
  await page.locator('.vw-tedit textarea').fill('Lu et approuvé — Nguyễn Văn Bình');
  await page.click('.vw-tbar [data-size=l]');
  await page.mouse.click(pb.x + pb.width * .5, pb.y + pb.height * .3);   // bấm ra ngoài = xong (bút chữ vẫn bật -> mở ô mới trống)
  await page.keyboard.press('Escape');
  await expect(page.locator('.viewer .vw-txt')).toHaveCount(1);
  await expect.poll(async () => (await page.locator('.viewer .vw-txt').boundingBox()).height).toBeGreaterThan(tb.height * 1.2); // cỡ lớn
  const tb2 = await page.locator('.viewer .vw-txt').boundingBox();
  // kéo sang chỗ khác
  await page.mouse.move(tb2.x + 10, tb2.y + tb2.height / 2); await page.mouse.down();
  await page.mouse.move(tb2.x + 10, tb2.y + tb2.height / 2 + 100, { steps: 6 }); await page.mouse.up();
  const ov = (await ovs(page))[0].filter(o => o.type === 'sig' && o.vt);
  expect(ov).toHaveLength(1);
  expect(ov[0].cy).toBeGreaterThan(.1);
  const out = await download(page, () => page.keyboard.press('Control+s'));
  expect(await pageText(out.bytes, 0)).toContain('Lu et approuvé — Nguyễn Văn Bình');
});
