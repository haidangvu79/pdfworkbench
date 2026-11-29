import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { PDFDocument, PDFName, PDFDict } from 'pdf-lib';

export const fx = name => new URL(`./fixtures/${name}`, import.meta.url).pathname;

/** Mở app (tiếng Anh, bàn trống) */
export async function openApp(page) {
  await page.goto('./');
  await expect(page.locator('#empty')).toBeVisible();
  await page.selectOption('#lang', 'en');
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
  if (!open) await page.locator(`#${id} summary`).click();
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
