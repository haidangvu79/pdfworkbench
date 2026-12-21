import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PDFDocument, PDFName, PDFDict } from 'pdf-lib';

export const fx = name => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

/** Mở app (tiếng Anh, bàn trống). Mặc định mở file vào bàn trang (đa số test thao tác trên bàn);
 *  { viewer: true } = như người dùng thật: mở 1 file thì vào trình xem */
export async function openApp(page, { viewer = false, guide = false } = {}) {
  await page.addInitScript(([viewer, guide]) => {
    const k = 'pdf-blv.settings', s = JSON.parse(localStorage.getItem(k) || '{}');
    if (!viewer && !('openIn' in s)) s.openIn = 'desk';
    if (!guide && !('guide.auto' in s)) s['guide.auto'] = false; // tour hướng dẫn lần đầu: tắt trong test (trừ test hướng dẫn)
    localStorage.setItem(k, JSON.stringify(s));
  }, [viewer, guide]);
  if (process.env.REPORT_ERRORS) {
    page.on('pageerror', e => console.log('PAGEERROR', e.message));
    page.on('console', m => { if (m.type() === 'error') console.log('CONSOLEERROR', m.text().slice(0, 300)); });
  }
  await page.goto('./');
  await expect(page.locator('#empty')).toBeVisible();
  await setLang(page, 'en');
}

/** Đổi ngôn ngữ (ô chọn nằm trong menu "⋯") */
export async function setLang(page, code) {
  await page.click('#bMore');
  await page.selectOption('#lang', code);
  await page.keyboard.press('Escape');
}

export async function addFiles(page, ...names) {
  const before = await page.locator('.pg').count();
  await page.setInputFiles('#fileIn', names.map(fx));
  await expect.poll(() => page.locator('.pg').count()).toBeGreaterThan(before);
}

/** Bấm nút rồi lấy file tải về: { name, bytes } */
export async function download(page, click) {
  const [d] = await Promise.all([page.waitForEvent('download'), click()]);
  return { name: d.suggestedFilename(), bytes: await readFile(await d.path()) };
}

export async function openTool(page, id) {
  const open = await page.locator(`#${id}`).evaluate(d => d.open);
  if (!open) await page.locator(`[data-tile=${id}]`).click();
}

export const waitIdle = page => expect(page.locator('#busy')).not.toHaveClass(/on/, { timeout: 120_000 });

/** Số ảnh nhúng trên một trang PDF (để kiểm chữ ký đã vào file) */
export async function imagesOnPage(bytes, index) {
  const doc = await PDFDocument.load(bytes), page = doc.getPage(index);
  const res = page.node.Resources(), xo = res?.lookup(PDFName.of('XObject'), PDFDict);
  return xo ? xo.keys().length : 0;
}

export const pageCount = async bytes => (await PDFDocument.load(bytes)).getPageCount();
export const pageSize = async (bytes, i = 0) => (await PDFDocument.load(bytes)).getPage(i).getSize();

/** Chữ trích được từ một trang PDF (dùng pdf.js bản Node) */
export async function pageText(bytes, index) {
  const m = await import('pdfjs-dist/legacy/build/pdf.mjs'), pdfjs = m.getDocument ? m : m.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, verbosity: 0 }).promise;
  const tc = await (await doc.getPage(index + 1)).getTextContent();
  return tc.items.map(i => i.str).join(' ');
}

/** Kéo chuột trên "tờ giấy" của trình chỉnh sửa, toạ độ 0..1 */
export async function dragOnPaper(page, x0, y0, x1, y1) {
  const b = await page.locator('.sheet .paper.active').boundingBox();
  await page.mouse.move(b.x + b.width * x0, b.y + b.height * y0);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(b.x + b.width * (x0 + (x1 - x0) * i / 8), b.y + b.height * (y0 + (y1 - y0) * i / 8));
  await page.mouse.up();
}
export async function clickOnPaper(page, x, y) {
  const b = await page.locator('.sheet .paper.active').boundingBox();
  await page.mouse.click(b.x + b.width * x, b.y + b.height * y);
}

/** Chế độ chữ: bấm vào trang tại (fx, fy) rồi gõ chữ ngay trên trang, Enter để xong */
export async function typeOnPaper(page, fx, fy, text) {
  await clickOnPaper(page, fx, fy);
  const ta = page.locator('.sheet .ed-inline');
  await ta.waitFor();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await ta.waitFor({ state: 'detached' });
}
