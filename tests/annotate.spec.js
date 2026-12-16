import { test, expect } from '@playwright/test';
import { openApp, addFiles, download, pageText, imagesOnPage, dragOnPaper, typeOnPaper } from './helpers.js';

test.beforeEach(async ({ page }) => { await openApp(page); });

test('annotate: highlight, text, stamp, drawing', async ({ page }) => {
  await addFiles(page, 'bail.pdf');
  await page.locator('.pg').nth(1).click();
  await page.click('[data-act=edit]');
  await expect(page.locator('.sheet .paper.active')).toBeVisible();
  const ov = page.locator('.sheet .paper.active .ov');

  await page.click('[data-m=highlight]');
  await dragOnPaper(page, .1, .47, .55, .5);
  await expect(ov).toHaveCount(1);

  await page.click('[data-m=text]');
  await typeOnPaper(page, .1, .2, 'Bonjour — Tiếng Việt');
  await expect(ov).toHaveCount(2);

  await page.click('[data-m=stamp]');
  await page.locator('.stamps button').first().click();
  await expect(ov).toHaveCount(3);

  await page.click('[data-m=draw]');
  await dragOnPaper(page, .6, .7, .8, .75);
  await expect(ov).toHaveCount(4);

  await page.click('[data-ok]');
  await expect(page.locator('.pg').nth(1).locator('.th[data-comp]')).toBeVisible();
  const out = await download(page, () => page.click('[data-act=save]'));
  expect(await imagesOnPage(out.bytes, 1)).toBe(2);                 // con dấu, nét vẽ (tô sáng là hình vẽ vector, chữ là chữ thật)
  expect(await pageText(out.bytes, 1)).toContain('Bonjour — Tiếng Việt');
  expect(await pageText(out.bytes, 1)).toContain('Fait');           // trang vẫn giữ chữ gốc
});

test('redaction really removes the hidden text', async ({ page }) => {
  await addFiles(page, 'bail.pdf');
  await page.locator('.pg').nth(1).click();
  await page.click('[data-act=edit]');
  await page.click('[data-m=redact]');
  await dragOnPaper(page, .08, .47, .7, .5);                         // dòng "Fait à … le …"
  await page.click('[data-ok]');
  await expect(page.locator('#toast')).toContainText('truly removed');
  const out = await download(page, () => page.click('[data-act=save]'));
  const t1 = await pageText(out.bytes, 1);
  expect(t1).not.toContain('Fait');                                  // chữ dưới ô che bị xoá thật
  expect(t1).not.toContain('....');
  expect(t1).toContain('Clause 12');                                 // phần còn lại của trang vẫn là chữ
  expect(t1).toContain('Lu et approuvé');
  expect(await imagesOnPage(out.bytes, 1)).toBe(0);                  // không bị chuyển thành ảnh
  expect(await page.evaluate(() => window.__pdfwRedaction())).toMatchObject({ vector: 1, raster: 0 });
  expect(await pageText(out.bytes, 0)).toContain('CONTRAT');         // trang khác giữ nguyên
});

test('detects and blacks out sensitive data', async ({ page }) => {
  await addFiles(page, 'sensitive.pdf');
  await page.locator('[data-tile=redact]').click();
  await page.fill('#redact [data-opt=terms]', 'Dupont');
  await page.click('#redact [data-action=scan]');
  const rows = page.locator('#redact [data-list] .chk');
  await expect(rows).toHaveCount(8);   // 2 IBAN (cả số gõ nhầm), NIR, thẻ, email, 2 SĐT, "Dupont"
  const kinds = await rows.locator('em').allTextContents();
  expect(kinds.sort()).toEqual(['Card numbers', 'Custom', 'E-mails', 'IBAN', 'IBAN', 'Phone numbers', 'Phone numbers', 'Social security no. (FR)'].sort());
  await page.click('#redact [data-apply]');
  const out = await download(page, () => page.click('[data-act=save]'));
  const txt = (await pageText(out.bytes, 0)).replace(/\s+/g, ' ');
  for (const secret of ['Dupont', '7890', '006 084', '4970', '7893', 'example', '06 12', '912', '345 678'])
    expect(txt).not.toContain(secret);
  for (const kept of ['BULLETIN DE PAIE', 'Salarie : Jean', 'Date d embauche : 01/03/2020', 'salaire de base 2 450,00 EUR'])
    expect(txt).toContain(kept);                                     // phần không bị che vẫn là chữ thật
  expect(await page.evaluate(() => window.__pdfwRedaction())).toMatchObject({ vector: 1, raster: 0 });
  if (process.env.SAVE_OUT) (await import('node:fs')).writeFileSync(process.env.SAVE_OUT, out.bytes);
});

test('page numbers and watermark', async ({ page }) => {
  await addFiles(page, 'a.pdf');
  await page.locator('[data-tile=pagenum]').click();
  await page.click('#pagenum [data-action=numbers]');
  await expect(page.locator('.pg .badge.edited')).toHaveCount(3);
  await page.fill('#pagenum [data-opt=wmtext]', 'CONFIDENTIEL');
  await page.click('#pagenum [data-action=watermark]');
  let out = await download(page, () => page.click('[data-act=save]'));
  // số trang + watermark giờ là chữ thật (font chuẩn PDF), không còn là ảnh
  for (const i of [0, 1, 2]) {
    expect(await imagesOnPage(out.bytes, i)).toBe(0);
    const t = await pageText(out.bytes, i);
    expect(t).toContain('CONFIDENTIEL'); expect(t).toContain(String(i + 1));
  }
  await page.click('#pagenum [data-action=clearNum]');
  out = await download(page, () => page.click('[data-act=save]'));
  expect(await pageText(out.bytes, 0)).toContain('CONFIDENTIEL');
  expect(await pageText(out.bytes, 0)).not.toMatch(/\b1\s*\/\s*3\b/);
});

test('annotations survive a reload via session history', async ({ page }) => {
  await addFiles(page, 'a.pdf');
  await page.locator('.pg').first().click();
  await page.click('[data-act=edit]');
  await page.click('[data-m=highlight]');
  await dragOnPaper(page, .1, .1, .5, .14);
  await page.click('[data-m=text]');
  await typeOnPaper(page, .2, .3, 'Note');
  await page.click('[data-ok]');
  await page.waitForTimeout(3500);                                        // tự lưu ~1,2 s sau thay đổi; máy bận (cả bộ test chạy song song) thì lâu hơn
  await page.reload();
  await page.click('#recent .recent');
  await page.locator('.pg').first().click();
  await page.click('[data-act=edit]');
  await expect(page.locator('.sheet .paper.active .ov')).toHaveCount(2);
  await page.locator('.sheet .paper.active .ov').nth(1).dblclick();
  await expect(page.locator('.sheet .ed-inline')).toHaveValue('Note');  // chữ vẫn sửa được sau khi mở lại
});

test('undo / redo inside the page editor and on the desk', async ({ page }) => {
  await addFiles(page, 'bail.pdf');
  await page.locator('.pg').nth(1).click();
  await page.click('[data-act=edit]');
  const ov = page.locator('.sheet .paper.active .ov'), undoB = page.locator('[data-undo]'), redoB = page.locator('[data-redo]');
  await expect(undoB).toBeDisabled();

  await page.click('[data-m=highlight]');
  await dragOnPaper(page, .1, .47, .55, .5);
  await page.click('[data-m=draw]');
  await dragOnPaper(page, .6, .7, .8, .75);
  await expect(ov).toHaveCount(2);

  await page.click('[data-m=select]');                              // di chuyển nét vẽ = 1 bước
  const box = await ov.nth(1).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 80, box.y + box.height / 2 - 60, { steps: 5 }); await page.mouse.up();
  const moved = await ov.nth(1).boundingBox();
  expect(moved.x).toBeLessThan(box.x - 40);

  await undoB.click();                                              // về chỗ cũ
  expect(Math.abs((await ov.nth(1).boundingBox()).x - box.x)).toBeLessThan(2);
  await undoB.click(); await expect(ov).toHaveCount(1);             // bỏ nét vẽ
  await page.keyboard.press('Control+z'); await expect(ov).toHaveCount(0);
  await expect(undoB).toBeDisabled();
  await page.keyboard.press('Control+y'); await expect(ov).toHaveCount(1);
  await redoB.click(); await expect(ov).toHaveCount(2);

  await page.locator('.ov').nth(0).click();                         // xoá rồi hoàn tác
  await page.click('.sheet [data-del]'); await expect(ov).toHaveCount(1);
  await undoB.click(); await expect(ov).toHaveCount(2);

  await page.click('[data-ok]');
  await expect(page.locator('.pg').nth(1).locator('.badge.edited')).toBeVisible();
  await page.click('[data-act=undo]');                              // hoàn tác cả lần sửa trên bàn làm việc
  await expect(page.locator('.pg').nth(1).locator('.badge.edited')).toHaveCount(0);
  await page.click('[data-act=redo]');
  await expect(page.locator('.pg').nth(1).locator('.badge.edited')).toBeVisible();
});

test('redact by hand: drag boxes on several pages', async ({ page }) => {
  await addFiles(page, 'bail.pdf');
  await page.locator('[data-tile=redact]').click();
  await page.click('#redact [data-action=manual]');
  await expect(page.locator('.sheet .ed-pages')).toHaveAttribute('data-mode', 'redact');
  await expect(page.locator('[data-pgnum]')).toHaveText('1 / 2');
  await dragOnPaper(page, .1, .1, .7, .2);
  await expect(page.locator('.sheet .ov.redact')).toHaveCount(1);
  await page.click('[data-pgnext]');                                    // trang 2, vẫn ở chế độ che đen
  await expect(page.locator('[data-pgnum]')).toHaveText('2 / 2');
  await expect(page.locator('.sheet')).toHaveCount(1);
  await expect(page.locator('[data-pgprev]')).toHaveCount(1);
  await expect(page.locator('.sheet .ed-pages')).toHaveAttribute('data-mode', 'redact');
  await dragOnPaper(page, .08, .47, .7, .5);
  await expect(page.locator('.sheet .ov.redact')).toHaveCount(2);      // cả 2 trang trong cùng một màn hình
  await page.click('[data-pgprev]');
  await expect(page.locator('[data-pgnum]')).toHaveText('1 / 2');
  await page.click('[data-ok]');
  await expect(page.locator('.pg .badge.edited')).toHaveCount(2);
  const out = await download(page, () => page.click('[data-act=save]'));
  const [t0, t1] = [await pageText(out.bytes, 0), await pageText(out.bytes, 1)];
  for (const k of ['Article 1 :', 'Article 2 :', 'Article 3 :']) expect(t0).not.toContain(k); // vùng che trang 1
  expect(t0).toContain('CONTRAT');
  expect(t0).toContain('Article 7');
  expect(t1).not.toContain('Fait');
  expect(t1).toContain('Clause 12');
  expect(await page.evaluate(() => window.__pdfwRedaction())).toMatchObject({ vector: 2, raster: 0 });
});

test('zoom in the page editor keeps drawing positions right', async ({ page }) => {
  await addFiles(page, 'bail.pdf');
  await page.locator('.pg').first().click();
  await page.click('[data-act=edit]');
  const paper = page.locator('.sheet .paper.active'), lvl = page.locator('[data-zlvl]');
  await expect(lvl).toHaveText('100%');
  await expect(page.locator('[data-zout]')).toBeDisabled();
  const w1 = (await paper.boundingBox()).width;
  for (let i = 0; i < 3; i++) await page.click('[data-zin]');
  await expect(lvl).toHaveText('200%');
  const w2 = (await paper.boundingBox()).width;
  expect(w2 / w1).toBeGreaterThan(1.9); expect(w2 / w1).toBeLessThan(2.1);
  await page.locator('.sheet .ed-pages').evaluate(s => { s.scrollLeft = 0; s.scrollTop = 0; });
  await page.click('[data-m=redact]');
  const b = await paper.boundingBox();
  await page.mouse.move(b.x + 60, b.y + 60); await page.mouse.down();
  await page.mouse.move(b.x + 160, b.y + 110, { steps: 6 }); await page.mouse.up();
  const ov = page.locator('.sheet .ov.redact');
  await expect(ov).toHaveCount(1);
  const left = await ov.evaluate(e => parseFloat(e.style.left));      // tâm ô, % bề rộng trang
  expect(Math.abs(left - 110 / b.width * 100)).toBeLessThan(.5);
  await page.keyboard.press('Control+0');
  await expect(lvl).toHaveText('100%');
  expect(Math.abs((await paper.boundingBox()).width - w1)).toBeLessThan(2);
});

test('moving the watermark in the editor moves it on every page', async ({ page }) => {
  await addFiles(page, 'bail.pdf');
  await page.locator('[data-tile=pagenum]').click();
  await page.fill('#pagenum [data-opt=wmtext]', 'CONFIDENTIEL');
  await page.selectOption('#pagenum [data-opt=wmpos]', 'top');
  await page.click('#pagenum [data-action=watermark]');
  await expect(page.locator('.pg .badge')).toHaveCount(2);
  await page.locator('.pg').first().click();
  await page.click('[data-act=edit]');
  const ov = page.locator('.sheet .paper.active .ov').first();
  expect(await ov.evaluate(e => parseFloat(e.style.top))).toBeCloseTo(20, 0);     // tuỳ chọn "Trên"
  const b = await ov.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 60, b.y + b.height / 2 + 200, { steps: 8 }); await page.mouse.up();
  await expect(page.locator('[data-decoall]')).toBeChecked();
  const top = await ov.evaluate(e => parseFloat(e.style.top)), left = await ov.evaluate(e => parseFloat(e.style.left));
  await page.click('[data-ok]');
  await expect(page.locator('#toast')).toContainText('2');
  // trang 2 cũng đã dời
  await page.locator('.pg').nth(1).click();
  await page.click('[data-act=edit]');
  const ov2 = page.locator('.sheet .paper.active .ov').first();
  expect(await ov2.evaluate(e => parseFloat(e.style.top))).toBeCloseTo(top, 1);
  expect(await ov2.evaluate(e => parseFloat(e.style.left))).toBeCloseTo(left, 1);
});
